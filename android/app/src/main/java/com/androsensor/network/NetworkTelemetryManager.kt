package com.androsensor.network

import android.annotation.SuppressLint
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.TrafficStats
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.telephony.CellInfoGsm
import android.telephony.CellInfoLte
import android.telephony.CellInfoNr
import android.telephony.CellInfoWcdma
import android.telephony.CellSignalStrength
import android.telephony.TelephonyManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class NetworkTelemetryManager(context: Context) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val wifiManager =
        appContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val telephonyManager =
        appContext.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var samplerJob: Job? = null
    private var callbackRegistered = false

    private val _state = MutableStateFlow(NetworkUiState())
    val state: StateFlow<NetworkUiState> = _state.asStateFlow()

    private val networkCallback: ConnectivityManager.NetworkCallback =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) {
                override fun onAvailable(network: Network) {
                    refreshNetworkCapabilities()
                }

                override fun onLost(network: Network) {
                    refreshNetworkCapabilities()
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    updateFromCapabilities(networkCapabilities)
                }
            }
        } else {
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    refreshNetworkCapabilities()
                }

                override fun onLost(network: Network) {
                    refreshNetworkCapabilities()
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    updateFromCapabilities(networkCapabilities)
                }
            }
        }

    fun startMonitoring() {
        if (!callbackRegistered) {
            try {
                connectivityManager.registerDefaultNetworkCallback(networkCallback)
                callbackRegistered = true
            } catch (_: Exception) {
            }
        }
        refreshNetworkCapabilities()
        refreshCellularAndWifi()

        if (samplerJob?.isActive != true) {
            samplerJob = scope.launch {
                var lastRx = TrafficStats.getTotalRxBytes()
                var lastTx = TrafficStats.getTotalTxBytes()
                var lastTime = System.currentTimeMillis()

                while (isActive) {
                    delay(1000L)
                    val now = System.currentTimeMillis()
                    val rx = TrafficStats.getTotalRxBytes()
                    val tx = TrafficStats.getTotalTxBytes()
                    val dtSec = ((now - lastTime).coerceAtLeast(100L)) / 1000.0

                    val rxKbps = if (rx != TrafficStats.UNSUPPORTED.toLong() && lastRx != TrafficStats.UNSUPPORTED.toLong() && rx >= lastRx) {
                        ((rx - lastRx) * 8.0) / 1000.0 / dtSec
                    } else 0.0

                    val txKbps = if (tx != TrafficStats.UNSUPPORTED.toLong() && lastTx != TrafficStats.UNSUPPORTED.toLong() && tx >= lastTx) {
                        ((tx - lastTx) * 8.0) / 1000.0 / dtSec
                    } else 0.0

                    lastRx = rx
                    lastTx = tx
                    lastTime = now

                    _state.update { current ->
                        val updatedHistory = (current.speedHistory + SpeedSample(rxKbps, txKbps)).takeLast(24)
                        current.copy(
                            instantRxKbps = rxKbps,
                            instantTxKbps = txKbps,
                            peakRxKbps = maxOf(current.peakRxKbps, rxKbps),
                            speedHistory = updatedHistory
                        )
                    }

                    refreshNetworkCapabilities()
                    refreshCellularAndWifi()
                }
            }
        }
    }

    fun stopMonitoring() {
        samplerJob?.cancel()
        samplerJob = null
        if (callbackRegistered) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback)
            } catch (_: Exception) {
            }
            callbackRegistered = false
        }
    }

    private fun refreshNetworkCapabilities() {
        val activeNetwork = connectivityManager.activeNetwork
        val caps = activeNetwork?.let { connectivityManager.getNetworkCapabilities(it) }
        updateFromCapabilities(caps)
    }

    private fun updateFromCapabilities(caps: NetworkCapabilities?) {
        if (caps == null) {
            _state.update {
                it.copy(
                    isConnected = false,
                    isValidated = false,
                    isMetered = true,
                    transport = ConnectionTransport.OFFLINE,
                    transportDetails = "No active internet connection",
                    downstreamBandwidthKbps = 0,
                    upstreamBandwidthKbps = 0
                )
            }
            return
        }

        val transport = when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> ConnectionTransport.WIFI
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> ConnectionTransport.CELLULAR
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> ConnectionTransport.ETHERNET
            else -> ConnectionTransport.OTHER
        }

        val hasVpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        val details = buildString {
            append(transport.label)
            if (hasVpn) append(" + VPN")
        }

        _state.update {
            it.copy(
                isConnected = true,
                isValidated = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
                isMetered = !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED),
                transport = transport,
                transportDetails = details,
                downstreamBandwidthKbps = caps.linkDownstreamBandwidthKbps.coerceAtLeast(0),
                upstreamBandwidthKbps = caps.linkUpstreamBandwidthKbps.coerceAtLeast(0)
            )
        }
    }

    @SuppressLint("MissingPermission")
    private fun refreshCellularAndWifi() {
        // Wi-Fi info
        var wifiRssi: Int? = null
        var wifiLevel: Int? = null
        var wifiLinkMbps: Int? = null
        var wifiFreqMhz: Int? = null

        runCatching {
            val activeNetwork = connectivityManager.activeNetwork
            val caps = activeNetwork?.let { connectivityManager.getNetworkCapabilities(it) }
            val isWifiTransport = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            val transportWifiInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                caps?.transportInfo as? WifiInfo
            } else null

            @Suppress("DEPRECATION")
            val info = transportWifiInfo ?: if (isWifiTransport) wifiManager.connectionInfo else null

            // Note: On Android 10+ (API 29+), WifiInfo.networkId is redacted to -1 for normal apps.
            // Validate using RSSI / linkSpeed / frequency instead of networkId != -1.
            if (info != null) {
                val rssi = info.rssi
                val validRssi = rssi in -126..0
                if (validRssi) {
                    wifiRssi = rssi
                    wifiLevel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        wifiManager.calculateSignalLevel(rssi).coerceIn(0, 4)
                    } else {
                        @Suppress("DEPRECATION")
                        WifiManager.calculateSignalLevel(rssi, 5)
                    }
                }
                if (info.linkSpeed > 0) {
                    wifiLinkMbps = info.linkSpeed
                }
                if (info.frequency > 0) {
                    wifiFreqMhz = info.frequency
                }
            }

            // Fallback to NetworkCapabilities.signalStrength on Android 10+ if WifiInfo RSSI was redacted
            if (wifiRssi == null && isWifiTransport && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val capSig = caps?.signalStrength ?: NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED
                if (capSig != NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED && capSig in -126..0) {
                    wifiRssi = capSig
                    wifiLevel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        wifiManager.calculateSignalLevel(capSig).coerceIn(0, 4)
                    } else {
                        @Suppress("DEPRECATION")
                        WifiManager.calculateSignalLevel(capSig, 5)
                    }
                }
            }
        }

        // Cellular info
        val carrier = runCatching {
            telephonyManager.networkOperatorName?.takeIf { it.isNotBlank() } ?: "No SIM / Unknown"
        }.getOrDefault("Unavailable")

        val dataTypeLabel = runCatching {
            mapNetworkType(telephonyManager.dataNetworkType)
        }.getOrDefault("Permission needed")

        val dataEnabled = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                telephonyManager.isDataEnabled
            } else null
        }.getOrNull()

        var cellDbm: Int? = null
        var cellAsu: Int? = null
        var cellLevel: Int? = null

        // 1. Try TelephonyManager.signalStrength (API 28+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            runCatching {
                val ss = telephonyManager.signalStrength
                if (ss != null) {
                    cellLevel = ss.level
                    val primary = ss.cellSignalStrengths.firstOrNull()
                    if (primary != null) {
                        if (primary.dbm != CellInfo.UNAVAILABLE_VALUE) cellDbm = primary.dbm
                        if (primary.asuLevel != CellInfo.UNAVAILABLE_VALUE) cellAsu = primary.asuLevel
                    }
                }
            }
        }

        // 2. Fallback / supplement via allCellInfo (works on API 24+ when fine location is granted)
        if (cellDbm == null) {
            runCatching {
                val registered = telephonyManager.allCellInfo?.firstOrNull { it.isRegistered }
                val strength: CellSignalStrength? = when (registered) {
                    is CellInfoLte -> registered.cellSignalStrength
                    is CellInfoWcdma -> registered.cellSignalStrength
                    is CellInfoGsm -> registered.cellSignalStrength
                    else -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && registered is CellInfoNr) {
                        registered.cellSignalStrength
                    } else null
                }
                if (strength != null) {
                    cellDbm = strength.dbm
                    cellAsu = strength.asuLevel
                    cellLevel = strength.level
                }
            }
        }

        val qualityLabel = when (cellLevel) {
            4 -> "Excellent"
            3 -> "Good"
            2 -> "Moderate"
            1 -> "Poor"
            0 -> "No Signal"
            else -> if (cellDbm != null) {
                when {
                    cellDbm!! >= -85 -> "Excellent"
                    cellDbm!! >= -100 -> "Good"
                    cellDbm!! >= -112 -> "Fair"
                    else -> "Poor"
                }
            } else "Unknown"
        }

        _state.update {
            it.copy(
                wifiRssiDbm = wifiRssi,
                wifiSignalLevel = wifiLevel,
                wifiLinkSpeedMbps = wifiLinkMbps,
                wifiFrequencyMhz = wifiFreqMhz,
                carrierName = carrier,
                cellularNetworkType = dataTypeLabel,
                cellularDbm = cellDbm,
                cellularAsu = cellAsu,
                cellularLevel = cellLevel,
                cellularQualityLabel = qualityLabel,
                isDataEnabled = dataEnabled
            )
        }
    }

    private fun mapNetworkType(type: Int): String = when (type) {
        TelephonyManager.NETWORK_TYPE_NR -> "5G NR"
        TelephonyManager.NETWORK_TYPE_LTE -> "4G LTE"
        TelephonyManager.NETWORK_TYPE_IWLAN -> "IWLAN"
        TelephonyManager.NETWORK_TYPE_HSPAP -> "3G HSPA+"
        TelephonyManager.NETWORK_TYPE_HSPA -> "3G HSPA"
        TelephonyManager.NETWORK_TYPE_HSDPA -> "3G HSDPA"
        TelephonyManager.NETWORK_TYPE_HSUPA -> "3G HSUPA"
        TelephonyManager.NETWORK_TYPE_UMTS -> "3G UMTS"
        TelephonyManager.NETWORK_TYPE_EVDO_0,
        TelephonyManager.NETWORK_TYPE_EVDO_A,
        TelephonyManager.NETWORK_TYPE_EVDO_B -> "3G EVDO"
        TelephonyManager.NETWORK_TYPE_EDGE -> "2G EDGE"
        TelephonyManager.NETWORK_TYPE_GPRS -> "2G GPRS"
        TelephonyManager.NETWORK_TYPE_CDMA -> "2G CDMA"
        TelephonyManager.NETWORK_TYPE_UNKNOWN -> "Unknown"
        else -> "Cellular ($type)"
    }

    private object CellInfo {
        const val UNAVAILABLE_VALUE = Int.MAX_VALUE
    }
}
