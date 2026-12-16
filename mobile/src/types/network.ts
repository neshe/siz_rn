export type ConnectionTransport = 'WIFI' | 'CELLULAR' | 'ETHERNET' | 'OTHER' | 'OFFLINE';

export const CONNECTION_TRANSPORT_LABELS: Record<ConnectionTransport, string> = {
  WIFI: 'Wi-Fi',
  CELLULAR: 'Cellular',
  ETHERNET: 'Ethernet',
  OTHER: 'Other',
  OFFLINE: 'Offline',
};

export interface SpeedSample {
  rxKbps: number;
  txKbps: number;
}

export interface NetworkUiState {
  isConnected: boolean;
  isValidated: boolean;
  isMetered: boolean;
  transport: ConnectionTransport;
  transportDetails: string;
  instantRxKbps: number;
  instantTxKbps: number;
  peakRxKbps: number;
  speedHistory: SpeedSample[];
  downstreamBandwidthKbps: number;
  upstreamBandwidthKbps: number;
  wifiRssiDbm: number | null;
  wifiSignalLevel: number | null; // 0..4
  wifiLinkSpeedMbps: number | null;
  wifiFrequencyMhz: number | null;
  carrierName: string;
  cellularNetworkType: string;
  cellularDbm: number | null;
  cellularAsu: number | null;
  cellularLevel: number | null; // 0..4
  cellularQualityLabel: string;
  isDataEnabled: boolean | null;
}

export const INITIAL_NETWORK_STATE: NetworkUiState = {
  isConnected: false,
  isValidated: false,
  isMetered: true,
  transport: 'OFFLINE',
  transportDetails: 'Aktif ağ yok',
  instantRxKbps: 0,
  instantTxKbps: 0,
  peakRxKbps: 0,
  speedHistory: [],
  downstreamBandwidthKbps: 0,
  upstreamBandwidthKbps: 0,
  wifiRssiDbm: null,
  wifiSignalLevel: null,
  wifiLinkSpeedMbps: null,
  wifiFrequencyMhz: null,
  carrierName: 'Bilinmiyor',
  cellularNetworkType: 'Unknown',
  cellularDbm: null,
  cellularAsu: null,
  cellularLevel: null,
  cellularQualityLabel: 'Unknown',
  isDataEnabled: null,
};
