import NetInfo, { NetInfoState, NetInfoSubscription } from '@react-native-community/netinfo';
import {
  ConnectionTransport,
  INITIAL_NETWORK_STATE,
  NetworkUiState,
  SpeedSample,
} from '../types/network';

type Listener = (state: NetworkUiState) => void;

const MAX_HISTORY = 24;

function mapCellularGeneration(gen?: string | null): string {
  switch ((gen || '').toLowerCase()) {
    case '5g':
      return '5G NR';
    case '4g':
      return '4G LTE';
    case '3g':
      return '3G';
    case '2g':
      return '2G';
    default:
      return 'Unknown';
  }
}

function rssiToLevel(rssi: number | null): number | null {
  if (rssi == null) return null;
  if (rssi >= -55) return 4;
  if (rssi >= -67) return 3;
  if (rssi >= -78) return 2;
  if (rssi >= -88) return 1;
  return 0;
}

function qualityLabelForTransport(
  transport: ConnectionTransport,
  cellularGen: string,
  level: number | null,
): string {
  if (transport === 'OFFLINE') return 'Çevrimdışı';
  if (transport === 'WIFI' || transport === 'ETHERNET') {
    if (level == null) return 'İyi';
    if (level >= 4) return 'Mükemmel';
    if (level === 3) return 'İyi';
    if (level === 2) return 'Orta';
    return 'Zayıf';
  }
  if (cellularGen.includes('5G')) return 'Mükemmel (5G)';
  if (cellularGen.includes('4G')) return 'İyi (4G LTE)';
  if (cellularGen.includes('3G')) return 'Orta (3G)';
  if (cellularGen.includes('2G')) return 'Zayıf (2G)';
  return 'Bilinmiyor';
}

class NetworkTelemetryService {
  private state: NetworkUiState = { ...INITIAL_NETWORK_STATE };
  private listeners = new Set<Listener>();
  private sub: NetInfoSubscription | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  getState(): NetworkUiState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: NetworkUiState): void {
    this.state = next;
    this.listeners.forEach((fn) => fn(this.state));
  }

  startMonitoring(): void {
    if (this.sub) return;
    this.sub = NetInfo.addEventListener((netState) => {
      this.handleNetInfo(netState);
    });
    void NetInfo.fetch().then((s) => this.handleNetInfo(s));

    // Periodic sample tick for the live chart
    this.pollTimer = setInterval(() => {
      void NetInfo.fetch().then((s) => this.handleNetInfo(s));
    }, 3000);
  }

  stopMonitoring(): void {
    if (this.sub) {
      this.sub();
      this.sub = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private handleNetInfo(info: NetInfoState): void {
    const isConnected = Boolean(info.isConnected);
    const isValidated =
      info.isInternetReachable == null ? isConnected : Boolean(info.isInternetReachable);

    let transport: ConnectionTransport = 'OFFLINE';
    if (isConnected) {
      switch (info.type) {
        case 'wifi':
          transport = 'WIFI';
          break;
        case 'cellular':
          transport = 'CELLULAR';
          break;
        case 'ethernet':
          transport = 'ETHERNET';
          break;
        case 'none':
          transport = 'OFFLINE';
          break;
        default:
          transport = 'OTHER';
          break;
      }
    }

    const details: any = info.details ?? {};
    const isMetered =
      typeof details.isConnectionExpensive === 'boolean'
        ? details.isConnectionExpensive
        : transport === 'CELLULAR';

    let wifiRssiDbm: number | null = null;
    let wifiSignalLevel: number | null = null;
    let wifiLinkSpeedMbps: number | null = null;
    let wifiFrequencyMhz: number | null = null;
    let carrierName = 'Bilinmiyor';
    let cellularNetworkType = 'Unknown';
    let cellularLevel: number | null = null;
    let downstreamBandwidthKbps = 0;
    let upstreamBandwidthKbps = 0;

    if (transport === 'WIFI') {
      if (typeof details.strength === 'number') {
        wifiSignalLevel = Math.max(0, Math.min(4, Math.round((details.strength / 100) * 4)));
        wifiRssiDbm = Math.round(-100 + (details.strength / 100) * 55);
      } else if (typeof details.rssi === 'number') {
        wifiRssiDbm = details.rssi;
        wifiSignalLevel = rssiToLevel(details.rssi);
      } else {
        wifiSignalLevel = 4;
      }
      wifiLinkSpeedMbps =
        typeof details.linkSpeed === 'number' && details.linkSpeed > 0
          ? details.linkSpeed
          : null;
      wifiFrequencyMhz = typeof details.frequency === 'number' ? details.frequency : null;
      downstreamBandwidthKbps = wifiLinkSpeedMbps ? wifiLinkSpeedMbps * 1000 : 25000;
      upstreamBandwidthKbps = wifiLinkSpeedMbps ? Math.round(wifiLinkSpeedMbps * 400) : 10000;
    } else if (transport === 'CELLULAR') {
      carrierName = details.carrier || 'Hücresel';
      cellularNetworkType = mapCellularGeneration(details.cellularGeneration);
      cellularLevel = 3;
      if (cellularNetworkType.includes('5G')) {
        downstreamBandwidthKbps = 50000;
        upstreamBandwidthKbps = 15000;
      } else if (cellularNetworkType.includes('4G')) {
        downstreamBandwidthKbps = 15000;
        upstreamBandwidthKbps = 5000;
      } else if (cellularNetworkType.includes('3G')) {
        downstreamBandwidthKbps = 2000;
        upstreamBandwidthKbps = 500;
      } else if (cellularNetworkType.includes('2G')) {
        downstreamBandwidthKbps = 200;
        upstreamBandwidthKbps = 100;
      } else {
        // Unknown generation on Android 10+ (without READ_PHONE_STATE): do not assume 2G speeds
        downstreamBandwidthKbps = 0;
        upstreamBandwidthKbps = 0;
      }
    } else if (transport === 'ETHERNET') {
      downstreamBandwidthKbps = 100000;
      upstreamBandwidthKbps = 50000;
    }

    const level = transport === 'WIFI' ? wifiSignalLevel : cellularLevel;
    const cellularQualityLabel = qualityLabelForTransport(transport, cellularNetworkType, level);

    const transportDetails = !isConnected
      ? 'Aktif ağ yok'
      : transport === 'WIFI'
        ? `Wi-Fi${details.ssid ? ` (${details.ssid})` : ''}`
        : transport === 'CELLULAR'
          ? `${carrierName} • ${cellularNetworkType}`
          : transport;

    const sample: SpeedSample = {
      rxKbps: isConnected ? downstreamBandwidthKbps : 0,
      txKbps: isConnected ? upstreamBandwidthKbps : 0,
    };
    const nextHistory = [...this.state.speedHistory, sample].slice(-MAX_HISTORY);

    this.emit({
      ...this.state,
      isConnected,
      isValidated,
      isMetered,
      transport,
      transportDetails,
      instantRxKbps: sample.rxKbps,
      instantTxKbps: sample.txKbps,
      peakRxKbps: Math.max(this.state.peakRxKbps, sample.rxKbps),
      speedHistory: nextHistory,
      downstreamBandwidthKbps,
      upstreamBandwidthKbps,
      wifiRssiDbm,
      wifiSignalLevel,
      wifiLinkSpeedMbps,
      wifiFrequencyMhz,
      carrierName,
      cellularNetworkType,
      cellularLevel,
      cellularQualityLabel,
      isDataEnabled: transport === 'CELLULAR' ? true : null,
    });
  }
}

export const networkService = new NetworkTelemetryService();
