export interface DropdownItem {
  id: number;
  parentId: number | null;
  levelNo: number;
  code: string;
  name: string;
  description?: string | null;
  sortOrder: number;
  isActive: boolean;
  defaultUnitCost?: number | null;
  currencyCode: string;
  spareStr1?: string | null;
  spareStr2?: string | null;
  spareStr3?: string | null;
  spareNum1?: number | null;
  spareNum2?: number | null;
  spareNum3?: number | null;
  spareFlag1?: boolean | null;
  spareFlag2?: boolean | null;
  extraJson?: string | null;
}

export type ThemeMode = 'SYSTEM' | 'LIGHT' | 'DARK';

export const THEME_MODES: { value: ThemeMode; labelTr: string }[] = [
  { value: 'SYSTEM', labelTr: 'Sistem' },
  { value: 'LIGHT', labelTr: 'Açık' },
  { value: 'DARK', labelTr: 'Koyu' },
];

export type AppColorScheme = 'OCEAN' | 'EMERALD' | 'AMBER' | 'CRIMSON' | 'VIOLET';

export const APP_COLOR_SCHEMES: {
  value: AppColorScheme;
  labelTr: string;
  previewHex: string;
}[] = [
  { value: 'OCEAN', labelTr: 'Okyanus', previewHex: '#0284C7' },
  { value: 'EMERALD', labelTr: 'Zümrüt', previewHex: '#059669' },
  { value: 'AMBER', labelTr: 'Kehribar', previewHex: '#D97706' },
  { value: 'CRIMSON', labelTr: 'Yakut', previewHex: '#DC2626' },
  { value: 'VIOLET', labelTr: 'Mor', previewHex: '#7C3AED' },
];

export type PhotoQualityLevelName = 'MAXIMUM' | 'HIGH' | 'BALANCED' | 'COMPACT';

export interface PhotoQualityPreset {
  name: PhotoQualityLevelName;
  labelTr: string;
  jpegQuality: number; // 0..1 for expo-image-manipulator
  jpegPercent: number;
  maxDimensionPx: number;
  summaryTr: string;
}

export const PHOTO_QUALITY_PRESETS: Record<PhotoQualityLevelName, PhotoQualityPreset> = {
  MAXIMUM: {
    name: 'MAXIMUM',
    labelTr: 'Maksimum',
    jpegQuality: 1.0,
    jpegPercent: 100,
    maxDimensionPx: Number.MAX_SAFE_INTEGER,
    summaryTr: 'Tam Çöz. • %100',
  },
  HIGH: {
    name: 'HIGH',
    labelTr: 'Yüksek',
    jpegQuality: 0.9,
    jpegPercent: 90,
    maxDimensionPx: 2560,
    summaryTr: '%90 • 2560px',
  },
  BALANCED: {
    name: 'BALANCED',
    labelTr: 'Dengeli',
    jpegQuality: 0.82,
    jpegPercent: 82,
    maxDimensionPx: 1920,
    summaryTr: '%82 • 1920px',
  },
  COMPACT: {
    name: 'COMPACT',
    labelTr: 'Ekonomik',
    jpegQuality: 0.72,
    jpegPercent: 72,
    maxDimensionPx: 1280,
    summaryTr: '%72 • 1280px',
  },
};

export function getPhotoQualityPreset(name?: string | null): PhotoQualityPreset {
  const key = (name ?? 'BALANCED').toUpperCase() as PhotoQualityLevelName;
  return PHOTO_QUALITY_PRESETS[key] ?? PHOTO_QUALITY_PRESETS.BALANCED;
}

export interface AppConfig {
  apiBaseUrl: string;
  authBaseUrl: string;
  authEnabled: boolean;
  authSessionValidityHours: number;
  authSmsOtpExpiryMinutes: number;
  authMaxOtpAttempts: number;
  photoRetentionDays: number;
  photoQualityLevel: PhotoQualityLevelName;
  cameraAfTimeoutMs: number;
  gpsRequiredAccuracyMeters: number;
  gpsBlockOnPoorAccuracy: boolean;
  gpsBreadcrumbIntervalSeconds: number;
  gpsLiveFreshnessSeconds: number;
  gpsBreadcrumbRetentionMinutes: number;
  gpsCacheFallbackEnabled: boolean;
  gpsCacheMaxAgeMinutes: number;
  gpsCacheMaxDistanceMeters: number;
  gpsRecoveryEnabled: boolean;
  gpsRecoveryWindowMinutes: number;
  syncMinNetworkType: string; // ANY, CELLULAR_3G, CELLULAR_4G, WIFI_ONLY
  syncRequireValidatedInternet: boolean;
  syncMinSignalLevel: number;
  syncMinDownstreamKbps: number;
  syncMinUpstreamKbps: number;
  syncIntervalMinutes: number;
  syncMinPeriodicIntervalMinutes: number;
  syncRetryCooldownMinutes: number;
  httpConnectTimeoutMs: number;
  httpReadTimeoutMs: number;
  mapTileUrlTemplate: string;
  mapDefaultCenterLat: number;
  mapDefaultCenterLon: number;
  mapNearbyRadiusMeters: number;
  mapNearbyMaxRecords: number;
  mapNearbyDaysWindow: number;
  maxManualLocationDistanceMeters: number;
  fiberMinPhotoCount: number;
  fiberAllowPhotoAnnotation: boolean;
  fiberAllowGeomPoint: boolean;
  fiberAllowGeomLineString: boolean;
  fiberAllowGeomPolygon: boolean;
  appMinRequiredVersion: string;
  appForceUpdate: boolean;
  appUpdateMessage: string;
  appUpdateUrl: string;
  fileUploadEnabled: boolean;
  fileUploadApiUrl: string;
  showDebugTabs: boolean;
  telemetryEnabled: boolean;
  telemetryMinLogLevel: string;
  telemetryAnalyticsEnabled: boolean;
  telemetryBatchSize: number;
  telemetryLocalMaxRows: number;
  apiLogEnabled: boolean;
  themeMode: ThemeMode;
  colorScheme: AppColorScheme;
  testUsername: string;
  rememberMe: boolean;
  lastBootstrapSyncMillis: number | null;
}

export const BUILD_ENFORCES_AUTH = process.env.EXPO_PUBLIC_AUTH_ENABLED === 'true';

export const DEFAULT_APP_CONFIG: AppConfig = {
  apiBaseUrl: (process.env.EXPO_PUBLIC_API_URL || 'https://cbstest.turktelekom.com.tr:30500').trim(),
  authBaseUrl: (process.env.EXPO_PUBLIC_AUTH_URL || 'https://cbstest.turktelekom.com.tr:30501').trim(),
  authEnabled: BUILD_ENFORCES_AUTH,
  authSessionValidityHours: 16,
  authSmsOtpExpiryMinutes: 5,
  authMaxOtpAttempts: 5,
  photoRetentionDays: 30,
  photoQualityLevel: 'BALANCED',
  cameraAfTimeoutMs: 900,
  gpsRequiredAccuracyMeters: 15.0,
  gpsBlockOnPoorAccuracy: false,
  gpsBreadcrumbIntervalSeconds: 10,
  gpsLiveFreshnessSeconds: 30,
  gpsBreadcrumbRetentionMinutes: 60,
  gpsCacheFallbackEnabled: true,
  gpsCacheMaxAgeMinutes: 15,
  gpsCacheMaxDistanceMeters: 150,
  gpsRecoveryEnabled: true,
  gpsRecoveryWindowMinutes: 10,
  syncMinNetworkType: 'CELLULAR_4G',
  syncRequireValidatedInternet: true,
  syncMinSignalLevel: 2,
  syncMinDownstreamKbps: 500,
  syncMinUpstreamKbps: 250,
  syncIntervalMinutes: 15,
  syncMinPeriodicIntervalMinutes: 15,
  syncRetryCooldownMinutes: 5,
  httpConnectTimeoutMs: 8000,
  httpReadTimeoutMs: 15000,
  mapTileUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  mapDefaultCenterLat: 39.9208,
  mapDefaultCenterLon: 32.8541,
  mapNearbyRadiusMeters: 5000,
  mapNearbyMaxRecords: 200,
  mapNearbyDaysWindow: 30,
  maxManualLocationDistanceMeters: 250,
  fiberMinPhotoCount: 0,
  fiberAllowPhotoAnnotation: false,
  fiberAllowGeomPoint: true,
  fiberAllowGeomLineString: false,
  fiberAllowGeomPolygon: false,
  appMinRequiredVersion: '1.0.0',
  appForceUpdate: false,
  appUpdateMessage: 'Yeni ROTA sürümü yayınlandı. Lütfen uygulamayı güncelleyin.',
  appUpdateUrl: '',
  fileUploadEnabled: false,
  fileUploadApiUrl: 'https://files.example.local/api/v1/fileupload',
  showDebugTabs: __DEV__,
  telemetryEnabled: true,
  telemetryMinLogLevel: 'INFO',
  telemetryAnalyticsEnabled: true,
  telemetryBatchSize: 100,
  telemetryLocalMaxRows: 2000,
  apiLogEnabled: true,
  themeMode: 'SYSTEM',
  colorScheme: 'OCEAN',
  testUsername: 'TEST_USER',
  rememberMe: false,
  lastBootstrapSyncMillis: null,
};

export type GeometryType =
  | 'POINT'
  | 'LINESTRING'
  | 'POLYGON'
  | 'MULTIPOINT'
  | 'MULTILINESTRING'
  | 'MULTIPOLYGON'
  | 'GEOMETRYCOLLECTION';

/**
 * Builds an RFC 7946 GeoJSON Point Geometry string stored in geometryWkt (GEOMETRY_WKT CLOB):
 * {"type":"Point","coordinates":[lon,lat]}
 */
export function buildPointGeoJson(
  longitude: number | null | undefined,
  latitude: number | null | undefined,
): string | null {
  if (longitude == null || latitude == null) return null;
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  return JSON.stringify({
    type: 'Point',
    coordinates: [Number(longitude.toFixed(7)), Number(latitude.toFixed(7))],
  });
}

/** Backwards-compatible alias — returns pure GeoJSON Geometry */
export const buildPointWkt = buildPointGeoJson;

/** SemVer comparison: returns -1 if a < b, 0 if equal, 1 if a > b */
export function compareSemVer(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export interface RecordStatusDef {
  code: string;
  name: string;
  colorHex: string;
  includeInMobileSync: boolean;
  sortOrder: number;
}

export const DEFAULT_RECORD_STATUSES: RecordStatusDef[] = [
  { code: 'ACIK', name: 'Açık', colorHex: '#0284C7', includeInMobileSync: true, sortOrder: 10 },
  { code: 'ISLEMDE', name: 'İşlemde', colorHex: '#F59E0B', includeInMobileSync: true, sortOrder: 20 },
  { code: 'TAMAMLANDI', name: 'Tamamlandı', colorHex: '#10B981', includeInMobileSync: false, sortOrder: 30 },
  { code: 'IPTAL', name: 'İptal', colorHex: '#EF4444', includeInMobileSync: false, sortOrder: 40 },
];

export type LocationSource = 'LIVE_GPS' | 'CACHED_LAST_GOOD' | 'MANUAL_ADJUSTED' | 'NONE';

export interface GpsBreadcrumb {
  id?: number;
  latitude: number;
  longitude: number;
  altitudeMeters: number | null;
  accuracyMeters: number;
  provider: string | null;
  capturedAtMillis: number;
}

export type SyncStatus = 'PENDING' | 'SYNCED' | 'FAILED';

export interface GeoPhotoRecord {
  photoGuid: string;
  recordGuid: string;
  sequenceNo: number;
  uri: string;
  displayName: string;
  fileSizeBytes: number;
  timestampMillis: number;
  latitude: number | null;
  longitude: number | null;
  altitudeMeters: number | null;
  accuracyMeters: number | null;
  provider: string | null;
  locationSource: LocationSource;
  locationFixAgeSeconds: number | null;
}

export interface FieldPhotoEntity {
  photoGuid: string;
  recordGuid: string;
  sequenceNo: number;
  fileName: string;
  localUri: string;
  fileSizeBytes: number;
  latitude: number | null;
  longitude: number | null;
  altitudeMeters: number | null;
  accuracyMeters: number | null;
  locationProvider: string | null;
  locationSource: string;
  locationFixAgeSeconds: number | null;
  isPrimaryLocation: boolean;
  uploadStatus: string;
  capturedAtMillis: number;
}

export type TaskFieldType =
  | 'TEXT'
  | 'TEXTAREA'
  | 'NUMBER'
  | 'DATE'
  | 'DROPDOWN'
  | 'CASCADING_DROPDOWN'
  | 'RADIO'
  | 'CHECKBOX';

export interface TaskType {
  id: number;
  code: string;
  name: string;
  colorHex: string;
  iconCode?: string;
  sortOrder: number;
}

export interface TaskField {
  id: number;
  taskId: number;
  code: string;
  label: string;
  fieldType: TaskFieldType;
  sortOrder: number;
  isRequired: boolean;
  placeholder?: string | null;
  defaultValue?: string | null;
  unitLabel?: string | null;
  dropdownRootId?: number | null;
  optionsJson?: string | null;
  parentFieldId?: number | null;
  visibleWhenValue?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
}

export interface TaskDefinition {
  id: number;
  taskTypeId: number;
  taskTypeCode: string;
  taskTypeName: string;
  taskTypeColorHex: string;
  taskTypeIconCode?: string;
  code: string;
  name: string;
  description?: string | null;
  minPhotoCount: number;
  showAmountCost: boolean;
  sortOrder: number;
  canCreate: boolean;
  canView: boolean;
  canEditLocation?: boolean;
  canDrawOnPhoto?: boolean;
  allowGeomPoint?: boolean;
  allowGeomLineString?: boolean;
  allowGeomPolygon?: boolean;
  allowMultiGeometry?: boolean;
  fields: TaskField[];
}

export interface UserAccessProfile {
  username: string;
  roleCode: string;
  roleName: string;
  orgUnitId: number;
  orgUnitScopeType: 'GENEL' | 'BOLGE' | 'IL' | 'MUDURLUK' | string;
  orgUnitName: string;
  canViewAllInScope: boolean;
  canDeleteAnyInScope: boolean;
  canChangeRecordStatus?: boolean;
  canAccessFiber?: boolean;
  canEditLocation?: boolean;
  canEditFiberLocation?: boolean;
  canEditSavedLocation?: boolean;
  canEditSavedFiberLocation?: boolean;
  allowedOrgUnitIds: number[];
  allowedViewTaskIds: number[];
}

export interface DynamicFieldValueItem {
  fieldId?: number | null;
  fieldCode: string;
  fieldLabel: string;
  fieldType: TaskFieldType | string;
  valueText?: string | null;
  valueNum?: number | null;
  valueDate?: string | null;
  selectedItemId?: number | null;
  valueJson?: string | null;
}

export interface FieldRecordEntity {
  recordGuid: string;
  createdBy: string | null;
  taskId: number | null;
  taskTypeCode: string | null;
  taskName: string | null;
  orgUnitId: number | null;
  dynamicValuesJson: string | null;
  level1ItemId: number | null;
  level2ItemId: number | null;
  level3ItemId: number | null;
  selectedItemId: number | null;
  dropdownPathLabel: string;
  dropdownPathJson: string;
  notes: string;
  amount: number;
  estimatedCost: number | null;
  currencyCode: string;
  geometryType: GeometryType;
  geometryWkt: string | null;
  latitude: number | null;
  longitude: number | null;
  altitudeMeters: number | null;
  accuracyMeters: number | null;
  locationProvider: string | null;
  locationSource: string;
  locationFixAgeSeconds: number | null;
  origLatitude: number | null;
  origLongitude: number | null;
  origAccuracyMeters: number | null;
  origLocationProvider: string | null;
  origLocationSource: string | null;
  usedSatellites: number | null;
  totalSatellites: number | null;
  recoveryLatitude: number | null;
  recoveryLongitude: number | null;
  recoveryAccuracyMeters: number | null;
  recoveryCapturedAtMillis: number | null;
  networkTransport: string | null;
  networkQualityLabel: string | null;
  cellularType: string | null;
  signalDbm: number | null;
  signalLevel: number | null;
  downstreamKbps: number | null;
  upstreamKbps: number | null;
  capturedAtMillis: number;
  syncStatus: SyncStatus;
  recordStatus: string;
  syncError: string | null;
  photos: FieldPhotoEntity[];
}

export interface AuthSessionState {
  isAuthenticated: boolean;
  username: string | null;
  accessToken: string | null;
  refreshToken?: string | null;
  sessionGuid: string | null;
  expiresAtMillis: number | null;
}

export function isAuthSessionValid(
  session: AuthSessionState,
  nowMillis: number = Date.now(),
): boolean {
  return (
    session.isAuthenticated &&
    Boolean(session.accessToken && session.accessToken.trim().length > 0) &&
    (session.expiresAtMillis ?? 0) > nowMillis
  );
}

export type TelemetryLayer = 'CRASH' | 'OPERATIONAL' | 'ANALYTICS';
export type TelemetryLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export const TELEMETRY_LEVEL_RANK: Record<TelemetryLevel, number> = {
  DEBUG: 1,
  INFO: 2,
  WARN: 3,
  ERROR: 4,
  FATAL: 5,
};

export function parseTelemetryLevel(name?: string | null): TelemetryLevel {
  const key = (name ?? 'INFO').toUpperCase() as TelemetryLevel;
  return key in TELEMETRY_LEVEL_RANK ? key : 'INFO';
}

export interface TelemetryLogEntity {
  logGuid: string;
  layer: TelemetryLayer;
  logLevel: TelemetryLevel;
  category: string | null;
  eventName: string | null;
  message: string | null;
  stackTrace: string | null;
  payloadJson: string | null;
  username: string | null;
  deviceId: string | null;
  appVersion: string | null;
  osVersion: string | null;
  screenName: string | null;
  httpMethod: string | null;
  httpPath: string | null;
  httpStatusCode: number | null;
  durationMs: number | null;
  occurredAtMillis: number;
}

export interface FieldCaptureDraftState {
  recordGuid: string;
  startedAtMillis: number;
  nextPhotoSequence: number;
  selectedTaskId: number | null;
  photos: GeoPhotoRecord[];
  selectedChain: DropdownItem[];
  dynamicValues: Record<string, string>;
  notes: string;
  amount: number;
  amountText: string;
  unitCostFromDropdown: number | null;
  estimatedCostText: string;
  costAutoFilledFrom: string | null;
  manualLatitude: number | null;
  manualLongitude: number | null;
  manualGeometryType?: GeometryType;
  manualGeometryWkt?: string | null;
}

export interface LdapLoginResult {
  otpId: string;
  maskedPhone: string;
  expiresInSeconds: number;
  debugOtpCode: string | null;
}

export interface VerifySmsResult {
  accessToken: string;
  sessionGuid: string;
  username: string;
  expiresAtMillis: number;
}

export interface BatchSyncResult {
  acceptedCount: number;
  syncedGuids: string[];
  errors: string[];
}

export interface RemoteFieldRecord {
  recordGuid: string;
  username: string;
  taskId: number | null;
  taskTypeCode: string | null;
  taskName: string | null;
  orgUnitId: number | null;
  level1ItemId: number | null;
  level2ItemId: number | null;
  level3ItemId: number | null;
  selectedItemId: number | null;
  dropdownPathLabel: string;
  dropdownPathJson: string | null;
  dynamicValuesJson: string | null;
  notes: string;
  amount: number;
  estimatedCost: number | null;
  currencyCode: string;
  geometryType: GeometryType;
  geometryWkt: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  locationSource: string;
  recoveryLatitude: number | null;
  recoveryLongitude: number | null;
  recoveryAccuracyMeters: number | null;
  capturedAtMillis: number;
  syncedAtMillis: number | null;
  status: string;
  recordStatus?: string;
  photoCount: number;
  distanceMeters: number | null;
}

export interface UnifiedMapRecord {
  recordGuid: string;
  /** 'DB_OTHER' = another user's DB record, 'DB_OWN' = own DB/synced record, 'LOCAL_PENDING' = unsynced local record */
  origin: 'DB_OTHER' | 'DB_OWN' | 'LOCAL_PENDING' | 'LOCAL_FAILED';
  createdBy: string;
  canDelete: boolean;
  taskId: number | null;
  taskTypeCode: string | null;
  taskName: string | null;
  dynamicValuesJson: string | null;
  dropdownPathLabel: string;
  notes: string;
  amount: number;
  estimatedCost: number | null;
  currencyCode: string;
  geometryType: GeometryType;
  geometryWkt: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  locationSource: string;
  origLatitude: number | null;
  origLongitude: number | null;
  origAccuracyMeters: number | null;
  recoveryLatitude: number | null;
  recoveryLongitude: number | null;
  recoveryAccuracyMeters: number | null;
  capturedAtMillis: number;
  syncStatus: SyncStatus;
  recordStatus: string;
  syncError: string | null;
  photoCount: number;
  photos: FieldPhotoEntity[];
  distanceMeters: number | null;
  localRecord?: FieldRecordEntity;
}
