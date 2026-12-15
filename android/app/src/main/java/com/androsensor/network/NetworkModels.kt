package com.androsensor.network

enum class ConnectionTransport(val label: String) {
    WIFI("Wi-Fi"),
    CELLULAR("Cellular"),
    ETHERNET("Ethernet"),
    OTHER("Other"),
    OFFLINE("Offline")
}

data class SpeedSample(
    val rxKbps: Double,
    val txKbps: Double
)

data class NetworkUiState(
    val isConnected: Boolean = false,
    val isValidated: Boolean = false,
    val isMetered: Boolean = true,
    val transport: ConnectionTransport = ConnectionTransport.OFFLINE,
    val transportDetails: String = "No active network",

    // Instantaneous throughput (TrafficStats 1s delta)
    val instantRxKbps: Double = 0.0,
    val instantTxKbps: Double = 0.0,
    val peakRxKbps: Double = 0.0,
    val speedHistory: List<SpeedSample> = emptyList(),

    // Link bandwidth reported by NetworkCapabilities
    val downstreamBandwidthKbps: Int = 0,
    val upstreamBandwidthKbps: Int = 0,

    // Wi-Fi details
    val wifiRssiDbm: Int? = null,
    val wifiSignalLevel: Int? = null, // 0..4
    val wifiLinkSpeedMbps: Int? = null,
    val wifiFrequencyMhz: Int? = null,

    // Cellular details
    val carrierName: String = "Unavailable",
    val cellularNetworkType: String = "Unknown",
    val cellularDbm: Int? = null,
    val cellularAsu: Int? = null,
    val cellularLevel: Int? = null, // 0..4
    val cellularQualityLabel: String = "Unknown",
    val isDataEnabled: Boolean? = null
)
