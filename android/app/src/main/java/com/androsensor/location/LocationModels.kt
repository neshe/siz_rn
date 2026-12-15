package com.androsensor.location

import android.location.GnssStatus
import android.location.Location

enum class ConstellationType(val label: String, val shortCode: String) {
    GPS("GPS", "GP"),
    GLONASS("GLONASS", "GL"),
    GALILEO("Galileo", "GA"),
    BEIDOU("BeiDou", "BD"),
    QZSS("QZSS", "QZ"),
    SBAS("SBAS", "SB"),
    IRNSS("NavIC", "IR"),
    UNKNOWN("Other", "??");

    companion object {
        fun fromGnssType(type: Int): ConstellationType = when (type) {
            GnssStatus.CONSTELLATION_GPS -> GPS
            GnssStatus.CONSTELLATION_GLONASS -> GLONASS
            GnssStatus.CONSTELLATION_GALILEO -> GALILEO
            GnssStatus.CONSTELLATION_BEIDOU -> BEIDOU
            GnssStatus.CONSTELLATION_QZSS -> QZSS
            GnssStatus.CONSTELLATION_SBAS -> SBAS
            GnssStatus.CONSTELLATION_IRNSS -> IRNSS
            else -> UNKNOWN
        }
    }
}

data class SatelliteInfo(
    val svid: Int,
    val constellation: ConstellationType,
    val cn0DbHz: Float,
    val elevationDeg: Float,
    val azimuthDeg: Float,
    val usedInFix: Boolean,
    val hasEphemeris: Boolean,
    val hasAlmanac: Boolean
)

data class LocationUiState(
    val isTracking: Boolean = false,
    val gnssActive: Boolean = false,
    val gpsProviderEnabled: Boolean = false,
    val networkProviderEnabled: Boolean = false,
    val currentLocation: Location? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val altitudeMeters: Double? = null,
    val speedMps: Float? = null,
    val bearingDeg: Float? = null,
    val provider: String? = null,
    val lastFixTimeMillis: Long? = null,
    val horizontalAccuracyMeters: Float? = null,
    val verticalAccuracyMeters: Float? = null,
    val speedAccuracyMps: Float? = null,
    val bearingAccuracyDeg: Float? = null,
    val satellites: List<SatelliteInfo> = emptyList(),
    val usedSatelliteCount: Int = 0,
    val totalSatelliteCount: Int = 0,
    val constellationCounts: Map<ConstellationType, Int> = emptyMap(),
    val statusMessage: String = "Tap Start to acquire GNSS fix"
)
