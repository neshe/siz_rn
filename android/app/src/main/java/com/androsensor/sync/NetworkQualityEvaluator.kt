package com.androsensor.sync

import com.androsensor.data.AppConfig
import com.androsensor.network.ConnectionTransport
import com.androsensor.network.NetworkUiState

data class SyncEligibility(
    val isEligible: Boolean,
    val reason: String
)

object NetworkQualityEvaluator {

    fun evaluate(network: NetworkUiState, config: AppConfig): SyncEligibility {
        if (!network.isConnected || network.transport == ConnectionTransport.OFFLINE) {
            return SyncEligibility(false, "Cihaz çevrimdışı")
        }
        if (config.syncRequireValidatedInternet && !network.isValidated) {
            return SyncEligibility(false, "İnternet bağlantısı doğrulanmadı")
        }

        when (config.syncMinNetworkType.uppercase()) {
            "WIFI_ONLY" -> {
                if (network.transport != ConnectionTransport.WIFI && network.transport != ConnectionTransport.ETHERNET) {
                    return SyncEligibility(false, "Ayarlar yalnızca Wi-Fi gerektiriyor (mevcut: ${network.transport.label})")
                }
            }
            "CELLULAR_4G" -> {
                if (network.transport == ConnectionTransport.CELLULAR) {
                    val net = network.cellularNetworkType.uppercase()
                    val is4gOrBetter = net.contains("4G") || net.contains("LTE") || net.contains("5G") || net.contains("NR")
                    if (!is4gOrBetter && net != "UNKNOWN") {
                        return SyncEligibility(false, "4G/5G veya Wi-Fi gerekli (mevcut: ${network.cellularNetworkType})")
                    }
                }
            }
            "CELLULAR_3G" -> {
                if (network.transport == ConnectionTransport.CELLULAR) {
                    val net = network.cellularNetworkType.uppercase()
                    if (net.contains("2G") || net.contains("EDGE") || net.contains("GPRS")) {
                        return SyncEligibility(false, "3G+ veya Wi-Fi gerekli (mevcut: ${network.cellularNetworkType})")
                    }
                }
            }
        }

        val signalBars = when (network.transport) {
            ConnectionTransport.WIFI -> network.wifiSignalLevel
            ConnectionTransport.CELLULAR -> network.cellularLevel
            else -> 4
        }
        if (signalBars != null && signalBars < config.syncMinSignalLevel) {
            return SyncEligibility(
                false,
                "Sinyal gücü $signalBars/4, en az ${config.syncMinSignalLevel}/4 olmalı"
            )
        }

        if (network.downstreamBandwidthKbps in 1 until config.syncMinDownstreamKbps) {
            return SyncEligibility(
                false,
                "İndirme kapasitesi ${network.downstreamBandwidthKbps} Kbps, en az ${config.syncMinDownstreamKbps} Kbps olmalı"
            )
        }

        if (network.upstreamBandwidthKbps in 1 until config.syncMinUpstreamKbps) {
            return SyncEligibility(
                false,
                "Yükleme kapasitesi ${network.upstreamBandwidthKbps} Kbps, en az ${config.syncMinUpstreamKbps} Kbps olmalı"
            )
        }

        return SyncEligibility(true, "Ağ kalitesi aktarım için uygun (${network.transport.label})")
    }
}
