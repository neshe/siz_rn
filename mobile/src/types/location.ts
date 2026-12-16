export type ConstellationType =
  | 'GPS'
  | 'GLONASS'
  | 'GALILEO'
  | 'BEIDOU'
  | 'QZSS'
  | 'SBAS'
  | 'IRNSS'
  | 'UNKNOWN';

export const CONSTELLATION_LABELS: Record<
  ConstellationType,
  { label: string; shortCode: string }
> = {
  GPS: { label: 'GPS', shortCode: 'GP' },
  GLONASS: { label: 'GLONASS', shortCode: 'GL' },
  GALILEO: { label: 'Galileo', shortCode: 'GA' },
  BEIDOU: { label: 'BeiDou', shortCode: 'BD' },
  QZSS: { label: 'QZSS', shortCode: 'QZ' },
  SBAS: { label: 'SBAS', shortCode: 'SB' },
  IRNSS: { label: 'NavIC', shortCode: 'IR' },
  UNKNOWN: { label: 'Other', shortCode: '??' },
};

export interface SatelliteInfo {
  svid: number;
  constellation: ConstellationType;
  cn0DbHz: number;
  elevationDeg: number;
  azimuthDeg: number;
  usedInFix: boolean;
  hasEphemeris: boolean;
  hasAlmanac: boolean;
}

export interface LocationUiState {
  isTracking: boolean;
  gnssActive: boolean;
  gpsProviderEnabled: boolean;
  networkProviderEnabled: boolean;
  latitude: number | null;
  longitude: number | null;
  altitudeMeters: number | null;
  speedMps: number | null;
  bearingDeg: number | null;
  provider: string | null;
  lastFixTimeMillis: number | null;
  horizontalAccuracyMeters: number | null;
  verticalAccuracyMeters: number | null;
  speedAccuracyMps: number | null;
  bearingAccuracyDeg: number | null;
  satellites: SatelliteInfo[];
  usedSatelliteCount: number;
  totalSatelliteCount: number;
  constellationCounts: Partial<Record<ConstellationType, number>>;
  statusMessage: string;
  supportsRawSatellites: boolean;
}

export const INITIAL_LOCATION_STATE: LocationUiState = {
  isTracking: false,
  gnssActive: false,
  gpsProviderEnabled: false,
  networkProviderEnabled: false,
  latitude: null,
  longitude: null,
  altitudeMeters: null,
  speedMps: null,
  bearingDeg: null,
  provider: null,
  lastFixTimeMillis: null,
  horizontalAccuracyMeters: null,
  verticalAccuracyMeters: null,
  speedAccuracyMps: null,
  bearingAccuracyDeg: null,
  satellites: [],
  usedSatelliteCount: 0,
  totalSatelliteCount: 0,
  constellationCounts: {},
  statusMessage: 'GNSS sabitlemesi için Başlat dokunun',
  supportsRawSatellites: false,
};
