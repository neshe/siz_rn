import { AppConfig } from '../types/field';
import { CONNECTION_TRANSPORT_LABELS, NetworkUiState } from '../types/network';

export interface SyncEligibility {
  isEligible: boolean;
  reason: string;
}

export function evaluateNetworkQuality(
  network: NetworkUiState,
  config: AppConfig,
): SyncEligibility {
  if (!network.isConnected || network.transport === 'OFFLINE') {
    return { isEligible: false, reason: 'Cihaz çevrimdışı' };
  }
  if (config.syncRequireValidatedInternet && !network.isValidated) {
    return { isEligible: false, reason: 'İnternet bağlantısı doğrulanmadı' };
  }

  const transportLabel = CONNECTION_TRANSPORT_LABELS[network.transport];
  const minType = (config.syncMinNetworkType || 'CELLULAR_4G').toUpperCase();

  if (minType === 'WIFI_ONLY') {
    if (network.transport !== 'WIFI' && network.transport !== 'ETHERNET') {
      return {
        isEligible: false,
        reason: `Ayarlar yalnızca Wi-Fi gerektiriyor (mevcut: ${transportLabel})`,
      };
    }
  } else if (minType === 'CELLULAR_4G') {
    if (network.transport === 'CELLULAR') {
      const net = network.cellularNetworkType.toUpperCase();
      const is4gOrBetter =
        net.includes('4G') || net.includes('LTE') || net.includes('5G') || net.includes('NR');
      if (!is4gOrBetter && net !== 'UNKNOWN') {
        return {
          isEligible: false,
          reason: `4G/5G veya Wi-Fi gerekli (mevcut: ${network.cellularNetworkType})`,
        };
      }
    }
  } else if (minType === 'CELLULAR_3G') {
    if (network.transport === 'CELLULAR') {
      const net = network.cellularNetworkType.toUpperCase();
      if (net.includes('2G') || net.includes('EDGE') || net.includes('GPRS')) {
        return {
          isEligible: false,
          reason: `3G+ veya Wi-Fi gerekli (mevcut: ${network.cellularNetworkType})`,
        };
      }
    }
  }

  const signalBars =
    network.transport === 'WIFI'
      ? network.wifiSignalLevel
      : network.transport === 'CELLULAR'
        ? network.cellularLevel
        : 4;

  if (signalBars != null && signalBars < config.syncMinSignalLevel) {
    return {
      isEligible: false,
      reason: `Sinyal gücü ${signalBars}/4, en az ${config.syncMinSignalLevel}/4 olmalı`,
    };
  }

  // On Wi-Fi / Ethernet, never block on Android's estimated linkSpeed metadata;
  // real upload throughput is measured during sync with automatic cooldown suspend/resume.
  if (network.transport !== 'WIFI' && network.transport !== 'ETHERNET') {
    if (
      network.downstreamBandwidthKbps > 0 &&
      network.downstreamBandwidthKbps < config.syncMinDownstreamKbps
    ) {
      return {
        isEligible: false,
        reason: `İndirme kapasitesi ${network.downstreamBandwidthKbps} Kbps, en az ${config.syncMinDownstreamKbps} Kbps olmalı`,
      };
    }

    if (
      network.upstreamBandwidthKbps > 0 &&
      network.upstreamBandwidthKbps < config.syncMinUpstreamKbps
    ) {
      return {
        isEligible: false,
        reason: `Yükleme kapasitesi ${network.upstreamBandwidthKbps} Kbps, en az ${config.syncMinUpstreamKbps} Kbps olmalı`,
      };
    }
  }

  return {
    isEligible: true,
    reason: `Ağ kalitesi aktarım için uygun (${transportLabel})`,
  };
}
