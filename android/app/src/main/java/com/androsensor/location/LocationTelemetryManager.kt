package com.androsensor.location

import android.annotation.SuppressLint
import android.content.Context
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

class LocationTelemetryManager(context: Context) {

    private val locationManager =
        context.applicationContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val mainExecutor = ContextCompat.getMainExecutor(context.applicationContext)

    private val _state = MutableStateFlow(LocationUiState())
    val state: StateFlow<LocationUiState> = _state.asStateFlow()

    private var gnssRegistered = false

    private val locationListener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            updateLocation(location)
        }

        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {
            // Kept for compatibility with API 24-28 devices
        }

        override fun onProviderEnabled(provider: String) {
            refreshProviderStatus()
            if (_state.value.isTracking) {
                restartTracking()
            }
        }

        override fun onProviderDisabled(provider: String) {
            refreshProviderStatus()
        }
    }

    private val gnssCallback = object : GnssStatus.Callback() {
        override fun onStarted() {
            _state.update { it.copy(gnssActive = true) }
        }

        override fun onStopped() {
            _state.update { it.copy(gnssActive = false) }
        }

        override fun onSatelliteStatusChanged(status: GnssStatus) {
            val count = status.satelliteCount
            val list = ArrayList<SatelliteInfo>(count)
            var used = 0
            val counts = mutableMapOf<ConstellationType, Int>()

            for (i in 0 until count) {
                val constellation = ConstellationType.fromGnssType(status.getConstellationType(i))
                val usedInFix = status.usedInFix(i)
                if (usedInFix) used++
                counts[constellation] = (counts[constellation] ?: 0) + 1

                list.add(
                    SatelliteInfo(
                        svid = status.getSvid(i),
                        constellation = constellation,
                        cn0DbHz = status.getCn0DbHz(i),
                        elevationDeg = status.getElevationDegrees(i),
                        azimuthDeg = status.getAzimuthDegrees(i),
                        usedInFix = usedInFix,
                        hasEphemeris = status.hasEphemerisData(i),
                        hasAlmanac = status.hasAlmanacData(i)
                    )
                )
            }

            // Sort used-in-fix first, then strongest signal (C/N0)
            val sorted = list.sortedWith(
                compareByDescending<SatelliteInfo> { it.usedInFix }
                    .thenByDescending { it.cn0DbHz }
            )

            _state.update {
                it.copy(
                    satellites = sorted,
                    usedSatelliteCount = used,
                    totalSatelliteCount = count,
                    constellationCounts = counts
                )
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun restartTracking() {
        // Force-clean any Doze-throttled / overnight zombie listeners and re-register fresh ones.
        try {
            locationManager.removeUpdates(locationListener)
        } catch (_: Exception) {
        }
        if (gnssRegistered) {
            try {
                locationManager.unregisterGnssStatusCallback(gnssCallback)
            } catch (_: Exception) {
            }
            gnssRegistered = false
        }
        _state.update { it.copy(isTracking = false, gnssActive = false) }
        startTracking()
    }

    @SuppressLint("MissingPermission")
    fun startTracking() {
        if (_state.value.isTracking) return

        refreshProviderStatus()

        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    1000L,
                    0f,
                    locationListener,
                    Looper.getMainLooper()
                )
            }
        } catch (_: Exception) {
        }

        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    2000L,
                    0f,
                    locationListener,
                    Looper.getMainLooper()
                )
            }
        } catch (_: Exception) {
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                if (locationManager.allProviders.contains(LocationManager.FUSED_PROVIDER)) {
                    locationManager.requestLocationUpdates(
                        LocationManager.FUSED_PROVIDER,
                        2000L,
                        0f,
                        locationListener,
                        Looper.getMainLooper()
                    )
                }
            } catch (_: Exception) {
            }
        }

        // Seed with last known location if available so UI shows immediate context
        val lastGps = runCatching {
            locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER)
        }.getOrNull()
        val lastNet = runCatching {
            locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
        }.getOrNull()

        val bestLast = when {
            lastGps != null && lastNet != null ->
                if (lastGps.time >= lastNet.time) lastGps else lastNet
            else -> lastGps ?: lastNet
        }
        if (bestLast != null) {
            updateLocation(bestLast)
        }

        if (!gnssRegistered) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    locationManager.registerGnssStatusCallback(mainExecutor, gnssCallback)
                } else {
                    @Suppress("DEPRECATION")
                    locationManager.registerGnssStatusCallback(gnssCallback, mainHandler)
                }
                gnssRegistered = true
            } catch (_: Exception) {
            }
        }

        _state.update {
            it.copy(
                isTracking = true,
                statusMessage = "Acquiring GNSS & network fix..."
            )
        }
    }

    fun stopTracking() {
        if (!_state.value.isTracking) return

        try {
            locationManager.removeUpdates(locationListener)
        } catch (_: Exception) {
        }

        if (gnssRegistered) {
            try {
                locationManager.unregisterGnssStatusCallback(gnssCallback)
            } catch (_: Exception) {
            }
            gnssRegistered = false
        }

        _state.update {
            it.copy(
                isTracking = false,
                gnssActive = false,
                statusMessage = "Tracking paused"
            )
        }
    }

    fun refreshProviderStatus() {
        val gps = runCatching {
            locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)
        }.getOrDefault(false)
        val net = runCatching {
            locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        }.getOrDefault(false)

        _state.update {
            it.copy(
                gpsProviderEnabled = gps,
                networkProviderEnabled = net
            )
        }
    }

    private fun updateLocation(location: Location) {
        // Prevent a coarse NETWORK fix from overwriting a fresh, accurate GPS fix (within 10s)
        val existing = _state.value.currentLocation
        if (existing != null &&
            existing.provider == LocationManager.GPS_PROVIDER &&
            location.provider == LocationManager.NETWORK_PROVIDER &&
            (location.time - existing.time) < 10_000L &&
            existing.hasAccuracy() && location.hasAccuracy() &&
            location.accuracy > existing.accuracy
        ) {
            return
        }

        val verticalAcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && location.hasVerticalAccuracy()) {
            location.verticalAccuracyMeters
        } else null

        val speedAcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && location.hasSpeedAccuracy()) {
            location.speedAccuracyMetersPerSecond
        } else null

        val bearingAcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && location.hasBearingAccuracy()) {
            location.bearingAccuracyDegrees
        } else null

        _state.update {
            it.copy(
                currentLocation = location,
                latitude = location.latitude,
                longitude = location.longitude,
                altitudeMeters = if (location.hasAltitude()) location.altitude else null,
                speedMps = if (location.hasSpeed()) location.speed else null,
                bearingDeg = if (location.hasBearing()) location.bearing else null,
                provider = location.provider?.uppercase(),
                lastFixTimeMillis = location.time,
                horizontalAccuracyMeters = if (location.hasAccuracy()) location.accuracy else null,
                verticalAccuracyMeters = verticalAcc,
                speedAccuracyMps = speedAcc,
                bearingAccuracyDeg = bearingAcc,
                statusMessage = "Live fix via ${location.provider?.uppercase() ?: "GNSS"}"
            )
        }
    }
}
