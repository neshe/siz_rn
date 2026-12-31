import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import {
  DEFAULT_FIBER_COLOR_STANDARDS,
  DEFAULT_OFDC_CAPACITY_OPTIONS,
  DEFAULT_OFDC_HEIGHT_OPTIONS,
  DEFAULT_OFDC_SHELF_TYPES,
  FiberColorStandard,
  FiberEnclosureBundle,
  OfdcCapacityOption,
  OfdcHeightOption,
  OfdcShelfType,
} from '../types/fiber';
import {
  AppConfig,
  BatchSyncResult,
  buildPointGeoJson,
  DEFAULT_APP_CONFIG,
  DEFAULT_RECORD_STATUSES,
  DropdownItem,
  FieldRecordEntity,
  GeometryType,
  LdapLoginResult,
  PhotoQualityLevelName,
  RecordStatusDef,
  RemoteFieldRecord,
  TaskDefinition,
  TaskType,
  TelemetryLogEntity,
  UserAccessProfile,
  VerifySmsResult,
} from '../types/field';

export interface RemotePhotoMeta {
  photoGuid: string;
  recordGuid: string;
  sequenceNo: number;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  uploadStatus: string;
  remoteFileUrl: string | null;
  fileSha256: string | null;
  capturedAtMillis: number;
}

export interface BootstrapPayload {
  config: AppConfig;
  dropdownItems: DropdownItem[];
  taskTypes: TaskType[];
  tasks: TaskDefinition[];
  recordStatuses: RecordStatusDef[];
  fiberColorStandards: FiberColorStandard[];
  ofdcHeightOptions: OfdcHeightOption[];
  ofdcShelfTypes: OfdcShelfType[];
  ofdcCapacityOptions: OfdcCapacityOption[];
  userAccess: UserAccessProfile | null;
}

export function getDeviceIdLabel(): string {
  const brand = Device.manufacturer || Device.brand || Platform.OS;
  const model = Device.modelName || Device.designName || 'Device';
  return `${brand}-${model}`;
}

export function getAppVersionLabel(): string {
  const ver = Application.nativeApplicationVersion || '1.0.0';
  const build = Application.nativeBuildVersion || '1';
  return `v${ver} (${build})`;
}

export function getOsVersionLabel(): string {
  const osName = Platform.OS === 'ios' ? 'iOS' : 'Android';
  const ver = Device.osVersion || String(Platform.Version);
  return `${osName} ${ver}`;
}

function getClientHeaders(
  bearerToken?: string | null,
  testUsername?: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-App-Version': getAppVersionLabel(),
    'X-Device-Id': getDeviceIdLabel(),
    'X-Os-Version': getOsVersionLabel(),
  };
  if (bearerToken && bearerToken.trim().length > 0) {
    headers.Authorization = `Bearer ${bearerToken}`;
  } else if (testUsername && testUsername.trim().length > 0) {
    headers['X-Test-Username'] = testUsername.trim();
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const clamped = Math.min(120000, Math.max(1000, timeoutMs));
  const timer = setTimeout(() => controller.abort(), clamped);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function toIsoUtc(millis: number): string {
  return new Date(millis).toISOString();
}

export class InfoTrackApiClient {
  async fetchBootstrap(
    baseUrl: string,
    bearerToken: string | null,
    username?: string | null,
    timeoutMs: number = 15000,
  ): Promise<BootstrapPayload> {
    const query =
      username && username.trim().length > 0
        ? `?username=${encodeURIComponent(username.trim())}`
        : '';
    const url = `${trimBaseUrl(baseUrl)}/api/v1/bootstrap${query}`;
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: getClientHeaders(bearerToken, username) },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const json = JSON.parse(text);
    const cfg = json.config ?? {};

    const config: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      apiBaseUrl: trimBaseUrl(baseUrl),
      authEnabled: Boolean(cfg.authEnabled ?? false),
      authSessionValidityHours: Number(cfg.authSessionValidityHours ?? 16),
      authSmsOtpExpiryMinutes: Number(cfg.authSmsOtpExpiryMinutes ?? 5),
      authMaxOtpAttempts: Number(cfg.authMaxOtpAttempts ?? 5),
      photoRetentionDays: Number(cfg.photoRetentionDays ?? 30),
      photoQualityLevel: (cfg.photoQualityLevel ?? 'BALANCED') as PhotoQualityLevelName,
      cameraAfTimeoutMs: Number(cfg.cameraAfTimeoutMs ?? 900),
      gpsRequiredAccuracyMeters: Number(cfg.gpsRequiredAccuracyMeters ?? 15.0),
      gpsBlockOnPoorAccuracy: Boolean(cfg.gpsBlockOnPoorAccuracy ?? false),
      gpsBreadcrumbIntervalSeconds: Number(cfg.gpsBreadcrumbIntervalSeconds ?? 10),
      gpsLiveFreshnessSeconds: Number(cfg.gpsLiveFreshnessSeconds ?? 30),
      gpsBreadcrumbRetentionMinutes: Number(cfg.gpsBreadcrumbRetentionMinutes ?? 60),
      gpsCacheFallbackEnabled: Boolean(cfg.gpsCacheFallbackEnabled ?? true),
      gpsCacheMaxAgeMinutes: Number(cfg.gpsCacheMaxAgeMinutes ?? 15),
      gpsCacheMaxDistanceMeters: Number(cfg.gpsCacheMaxDistanceMeters ?? 150),
      gpsRecoveryEnabled: Boolean(cfg.gpsRecoveryEnabled ?? true),
      gpsRecoveryWindowMinutes: Number(cfg.gpsRecoveryWindowMinutes ?? 10),
      syncMinNetworkType: String(cfg.syncMinNetworkType ?? 'CELLULAR_4G'),
      syncRequireValidatedInternet: Boolean(cfg.syncRequireValidatedInternet ?? true),
      syncMinSignalLevel: Number(cfg.syncMinSignalLevel ?? 2),
      syncMinDownstreamKbps: Number(cfg.syncMinDownstreamKbps ?? 500),
      syncMinUpstreamKbps: Number(cfg.syncMinUpstreamKbps ?? 250),
      syncIntervalMinutes: Number(cfg.syncIntervalMinutes ?? 15),
      syncMinPeriodicIntervalMinutes: Number(cfg.syncMinPeriodicIntervalMinutes ?? 15),
      syncRetryCooldownMinutes: Number(cfg.syncRetryCooldownMinutes ?? 5),
      httpConnectTimeoutMs: Number(cfg.httpConnectTimeoutMs ?? 8000),
      httpReadTimeoutMs: Number(cfg.httpReadTimeoutMs ?? 15000),
      mapTileUrlTemplate: String(
        cfg.mapTileUrlTemplate ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      ),
      mapDefaultCenterLat: Number(cfg.mapDefaultCenterLat ?? 39.9208),
      mapDefaultCenterLon: Number(cfg.mapDefaultCenterLon ?? 32.8541),
      mapNearbyRadiusMeters: Number(cfg.mapNearbyRadiusMeters ?? 5000),
      mapNearbyMaxRecords: Number(cfg.mapNearbyMaxRecords ?? 200),
      mapNearbyDaysWindow: Number(cfg.mapNearbyDaysWindow ?? 30),
      maxManualLocationDistanceMeters: Number(cfg.maxManualLocationDistanceMeters ?? 250),
      fiberMinPhotoCount: Number(cfg.fiberMinPhotoCount ?? 0),
      fiberAllowPhotoAnnotation: Boolean(cfg.fiberAllowPhotoAnnotation ?? false),
      fiberAllowGeomPoint: Boolean(cfg.fiberAllowGeomPoint ?? true),
      fiberAllowGeomLineString: Boolean(cfg.fiberAllowGeomLineString ?? false),
      fiberAllowGeomPolygon: Boolean(cfg.fiberAllowGeomPolygon ?? false),
      appMinRequiredVersion: String(cfg.appMinRequiredVersion ?? '1.0.0'),
      appForceUpdate: Boolean(cfg.appForceUpdate ?? false),
      appUpdateMessage: String(
        cfg.appUpdateMessage ?? 'Yeni ROTA sürümü yayınlandı. Lütfen uygulamayı güncelleyin.',
      ),
      appUpdateUrl: /^https?:\/\//i.test(String(cfg.appUpdateUrl ?? '').trim())
        ? String(cfg.appUpdateUrl).trim()
        : '',
      fileUploadEnabled: Boolean(cfg.fileUploadEnabled ?? false),
      fileUploadApiUrl: String(
        cfg.fileUploadApiUrl ?? 'https://files.example.local/api/v1/fileupload',
      ),
      showDebugTabs: Boolean(cfg.showDebugTabs ?? false),
      telemetryEnabled: Boolean(cfg.telemetryEnabled ?? true),
      telemetryMinLogLevel: String(cfg.telemetryMinLogLevel ?? 'INFO'),
      telemetryAnalyticsEnabled: Boolean(cfg.telemetryAnalyticsEnabled ?? true),
      telemetryBatchSize: Number(cfg.telemetryBatchSize ?? 100),
      telemetryLocalMaxRows: Number(cfg.telemetryLocalMaxRows ?? 2000),
      apiLogEnabled: Boolean(cfg.apiLogEnabled ?? true),
      lastBootstrapSyncMillis: Date.now(),
    };

    const itemsArr: any[] = Array.isArray(json.dropdownItems) ? json.dropdownItems : [];
    const dropdownItems: DropdownItem[] = itemsArr.map((o) => ({
      id: Number(o.id),
      parentId: o.parentId == null ? null : Number(o.parentId),
      levelNo: Number(o.levelNo),
      code: String(o.code),
      name: String(o.name),
      description: o.description || null,
      sortOrder: Number(o.sortOrder ?? 0),
      isActive: Boolean(o.isActive ?? true),
      defaultUnitCost: o.defaultUnitCost == null ? null : Number(o.defaultUnitCost),
      currencyCode: String(o.currencyCode ?? 'USD'),
      spareStr1: o.spareStr1 || null,
      spareStr2: o.spareStr2 || null,
      spareStr3: o.spareStr3 || null,
      spareNum1: o.spareNum1 == null ? null : Number(o.spareNum1),
      spareNum2: o.spareNum2 == null ? null : Number(o.spareNum2),
      spareNum3: o.spareNum3 == null ? null : Number(o.spareNum3),
      spareFlag1: o.spareFlag1 == null ? null : Boolean(o.spareFlag1),
      spareFlag2: o.spareFlag2 == null ? null : Boolean(o.spareFlag2),
      extraJson: o.extraJson || null,
    }));

    const taskTypes: TaskType[] = Array.isArray(json.taskTypes)
      ? json.taskTypes.map((t: any) => ({
          id: Number(t.id),
          code: String(t.code),
          name: String(t.name),
          colorHex: String(t.colorHex || '#0284C7'),
          iconCode: t.iconCode ? String(t.iconCode) : undefined,
          sortOrder: Number(t.sortOrder ?? 0),
        }))
      : [];

    const tasks: TaskDefinition[] = Array.isArray(json.tasks)
      ? json.tasks.map((t: any) => ({
          id: Number(t.id),
          taskTypeId: Number(t.taskTypeId),
          taskTypeCode: String(t.taskTypeCode || ''),
          taskTypeName: String(t.taskTypeName || ''),
          taskTypeColorHex: String(t.taskTypeColorHex || '#0284C7'),
          taskTypeIconCode: t.taskTypeIconCode ? String(t.taskTypeIconCode) : undefined,
          code: String(t.code),
          name: String(t.name),
          description: t.description ?? null,
          minPhotoCount: Number(t.minPhotoCount ?? 1),
          showAmountCost: Boolean(t.showAmountCost ?? true),
          sortOrder: Number(t.sortOrder ?? 0),
          canCreate: Boolean(t.canCreate ?? true),
          canView: Boolean(t.canView ?? true),
          canEditLocation: Boolean(t.canEditLocation ?? false),
          canDrawOnPhoto: Boolean(t.canDrawOnPhoto ?? false),
          allowGeomPoint: Boolean(t.allowGeomPoint ?? true),
          allowGeomLineString: Boolean(t.allowGeomLineString ?? false),
          allowGeomPolygon: Boolean(t.allowGeomPolygon ?? false),
          allowMultiGeometry: Boolean(t.allowMultiGeometry ?? false),
          fields: Array.isArray(t.fields)
            ? t.fields.map((f: any) => ({
                id: Number(f.id),
                taskId: Number(f.taskId),
                code: String(f.code),
                label: String(f.label),
                fieldType: f.fieldType || 'TEXT',
                sortOrder: Number(f.sortOrder ?? 0),
                isRequired: Boolean(f.isRequired ?? false),
                placeholder: f.placeholder ?? null,
                defaultValue: f.defaultValue ?? null,
                unitLabel: f.unitLabel ?? null,
                dropdownRootId: f.dropdownRootId == null ? null : Number(f.dropdownRootId),
                optionsJson: f.optionsJson ?? null,
                parentFieldId: f.parentFieldId == null ? null : Number(f.parentFieldId),
                visibleWhenValue: f.visibleWhenValue ?? null,
                minValue: f.minValue == null ? null : Number(f.minValue),
                maxValue: f.maxValue == null ? null : Number(f.maxValue),
              }))
            : [],
        }))
      : [];

    const recordStatuses: RecordStatusDef[] = Array.isArray(json.recordStatuses) && json.recordStatuses.length > 0
      ? json.recordStatuses.map((s: any) => ({
          code: String(s.code || 'ACIK'),
          name: String(s.name || s.code || 'Açık'),
          colorHex: String(s.colorHex || '#0284C7'),
          includeInMobileSync: Boolean(s.includeInMobileSync ?? true),
          sortOrder: Number(s.sortOrder ?? 0),
        }))
      : DEFAULT_RECORD_STATUSES;

    const fiberColorStandards: FiberColorStandard[] =
      Array.isArray(json.fiberColorStandards) && json.fiberColorStandards.length > 0
        ? json.fiberColorStandards.map((s: any) => ({
            id: Number(s.id ?? 1),
            code: String(s.code || 'TIA_598_D'),
            name: String(s.name || s.code || 'TIA-598-D'),
            description: s.description ?? null,
            isDefault: Boolean(s.isDefault ?? false),
            sortOrder: Number(s.sortOrder ?? 0),
            colors: Array.isArray(s.colors)
              ? s.colors.map((c: any) => ({
                  seqNo: Number(c.seqNo ?? 1),
                  colorNameTr: String(c.colorNameTr ?? ''),
                  colorNameEn: String(c.colorNameEn ?? ''),
                  shortCode: String(c.shortCode ?? ''),
                  hexColor: String(c.hexColor || '#2563EB'),
                  textColor: String(c.textColor || '#FFFFFF'),
                  borderColor: c.borderColor ?? null,
                  hasStripe: Boolean(c.hasStripe ?? false),
                  stripeColor: c.stripeColor ?? null,
                }))
              : [],
          }))
        : DEFAULT_FIBER_COLOR_STANDARDS;

    const ofdcHeightOptions: OfdcHeightOption[] =
      Array.isArray(json.ofdcHeightOptions) && json.ofdcHeightOptions.length > 0
        ? json.ofdcHeightOptions.map((h: any) => ({
            id: Number(h.id ?? 0),
            heightU: Number(h.heightU ?? 42),
            label: String(h.label || `${h.heightU}U`),
            sortOrder: Number(h.sortOrder ?? 0),
            isActive: Boolean(h.isActive ?? true),
          }))
        : DEFAULT_OFDC_HEIGHT_OPTIONS;

    const ofdcShelfTypes: OfdcShelfType[] =
      Array.isArray(json.ofdcShelfTypes) && json.ofdcShelfTypes.length > 0
        ? json.ofdcShelfTypes.map((t: any) => ({
            code: String(t.code || 'OFSB').toUpperCase() as any,
            name: String(t.name || t.code || 'OFSB'),
            description: t.description ?? null,
            hasCassettes: Boolean(t.hasCassettes ?? true),
            hasPorts: Boolean(t.hasPorts ?? true),
            sortOrder: Number(t.sortOrder ?? 0),
            isActive: Boolean(t.isActive ?? true),
          }))
        : DEFAULT_OFDC_SHELF_TYPES;

    const ofdcCapacityOptions: OfdcCapacityOption[] =
      Array.isArray(json.ofdcCapacityOptions) && json.ofdcCapacityOptions.length > 0
        ? json.ofdcCapacityOptions.map((c: any) => ({
            id: Number(c.id ?? 0),
            optionGroup: String(c.optionGroup || 'PORT_COUNT').toUpperCase() === 'CASSETTE_CAP'
              ? 'CASSETTE_CAP'
              : 'PORT_COUNT',
            capacityVal: Number(c.capacityVal ?? 24),
            label: String(c.label || `${c.capacityVal}`),
            sortOrder: Number(c.sortOrder ?? 0),
            isActive: Boolean(c.isActive ?? true),
          }))
        : DEFAULT_OFDC_CAPACITY_OPTIONS;

    const userAccess: UserAccessProfile | null = json.userAccess
      ? {
          username: String(json.userAccess.username || 'TEST_USER'),
          roleCode: String(json.userAccess.roleCode || 'NORMAL_USER'),
          roleName: String(json.userAccess.roleName || 'Saha Kullanıcısı'),
          orgUnitId: Number(json.userAccess.orgUnitId ?? 1),
          orgUnitScopeType: String(json.userAccess.orgUnitScopeType || 'GENEL'),
          orgUnitName: String(json.userAccess.orgUnitName || 'Genel Merkez'),
          canViewAllInScope: Boolean(json.userAccess.canViewAllInScope ?? true),
          canDeleteAnyInScope: Boolean(json.userAccess.canDeleteAnyInScope ?? false),
          canChangeRecordStatus: Boolean(json.userAccess.canChangeRecordStatus ?? false),
          canAccessFiber: Boolean(json.userAccess.canAccessFiber ?? false),
          canEditLocation: Boolean(json.userAccess.canEditLocation ?? false),
          canEditFiberLocation: Boolean(json.userAccess.canEditFiberLocation ?? false),
          canEditSavedLocation: Boolean(json.userAccess.canEditSavedLocation ?? false),
          canEditSavedFiberLocation: Boolean(json.userAccess.canEditSavedFiberLocation ?? false),
          allowedOrgUnitIds: Array.isArray(json.userAccess.allowedOrgUnitIds)
            ? json.userAccess.allowedOrgUnitIds.map(Number)
            : [],
          allowedViewTaskIds: Array.isArray(json.userAccess.allowedViewTaskIds)
            ? json.userAccess.allowedViewTaskIds.map(Number)
            : [],
        }
      : null;

    return {
      config,
      dropdownItems,
      taskTypes,
      tasks,
      recordStatuses,
      fiberColorStandards,
      ofdcHeightOptions,
      ofdcShelfTypes,
      ofdcCapacityOptions,
      userAccess,
    };
  }

  async uploadRecordsBatch(
    baseUrl: string,
    bearerToken: string | null,
    records: FieldRecordEntity[],
    timeoutMs: number = 15000,
    testUsername?: string | null,
  ): Promise<BatchSyncResult> {
    const deviceId = getDeviceIdLabel();
    const payload = {
      records: records.map((rec) => ({
        recordGuid: rec.recordGuid,
        deviceId,
        taskId: rec.taskId,
        taskTypeCode: rec.taskTypeCode,
        taskName: rec.taskName,
        orgUnitId: rec.orgUnitId,
        dynamicValuesJson: rec.dynamicValuesJson,
        dynamicValues: (() => {
          if (!rec.dynamicValuesJson) return [];
          try {
            const parsed = JSON.parse(rec.dynamicValuesJson);
            if (!Array.isArray(parsed)) return [];
            return parsed.map((v: any) => ({
              ...v,
              valueDate:
                typeof v.valueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.valueDate)
                  ? v.valueDate
                  : null,
            }));
          } catch {
            return [];
          }
        })(),
        level1ItemId: rec.level1ItemId,
        level2ItemId: rec.level2ItemId,
        level3ItemId: rec.level3ItemId,
        selectedItemId: rec.selectedItemId,
        dropdownPathJson: rec.dropdownPathJson,
        notes: rec.notes,
        recordStatus: rec.recordStatus || 'ACIK',
        amount: rec.amount,
        estimatedCost: rec.estimatedCost,
        currencyCode: rec.currencyCode,
        geometryType: rec.geometryType || 'POINT',
        geometryWkt: rec.geometryWkt ?? buildPointGeoJson(rec.longitude, rec.latitude),
        latitude: rec.latitude,
        longitude: rec.longitude,
        altitudeMeters: rec.altitudeMeters,
        accuracyMeters: rec.accuracyMeters,
        locationProvider: rec.locationProvider,
        locationSource: rec.locationSource,
        locationFixAgeSeconds: rec.locationFixAgeSeconds,
        origLatitude: rec.origLatitude,
        origLongitude: rec.origLongitude,
        origAccuracyMeters: rec.origAccuracyMeters,
        origLocationProvider: rec.origLocationProvider,
        origLocationSource: rec.origLocationSource,
        usedSatellites: rec.usedSatellites,
        totalSatellites: rec.totalSatellites,
        recoveryLatitude: rec.recoveryLatitude,
        recoveryLongitude: rec.recoveryLongitude,
        recoveryAccuracyMeters: rec.recoveryAccuracyMeters,
        recoveryCapturedAt: rec.recoveryCapturedAtMillis
          ? toIsoUtc(rec.recoveryCapturedAtMillis)
          : null,
        networkTransport: rec.networkTransport,
        networkQualityLabel: rec.networkQualityLabel,
        cellularType: rec.cellularType,
        signalDbm: rec.signalDbm,
        signalLevel: rec.signalLevel,
        downstreamKbps: rec.downstreamKbps,
        upstreamKbps: rec.upstreamKbps,
        capturedAt: toIsoUtc(rec.capturedAtMillis),
        photos: rec.photos.map((p) => ({
          photoGuid: p.photoGuid,
          sequenceNo: p.sequenceNo,
          fileName: p.fileName,
          localDevicePath: p.localUri,
          fileSizeBytes: p.fileSizeBytes,
          mimeType: 'image/jpeg',
          latitude: p.latitude,
          longitude: p.longitude,
          altitudeMeters: p.altitudeMeters,
          accuracyMeters: p.accuracyMeters,
          locationProvider: p.locationProvider,
          locationSource: p.locationSource,
          locationFixAgeSeconds: p.locationFixAgeSeconds,
          isPrimaryLocation: p.isPrimaryLocation,
          uploadStatus: 'LOCAL_ONLY',
          capturedAt: toIsoUtc(p.capturedAtMillis),
        })),
      })),
    };

    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/records/batch`,
      {
        method: 'POST',
        headers: {
          ...getClientHeaders(bearerToken, testUsername),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const resp = JSON.parse(text);
    const syncedGuids: string[] = Array.isArray(resp.syncedRecordGuids)
      ? resp.syncedRecordGuids
      : [];
    const errors: string[] = Array.isArray(resp.errors) ? resp.errors : [];
    return {
      acceptedCount: Number(resp.acceptedCount ?? syncedGuids.length),
      syncedGuids,
      errors,
    };
  }

  async uploadTelemetryBatch(
    baseUrl: string,
    bearerToken: string | null,
    logs: TelemetryLogEntity[],
    timeoutMs: number = 15000,
  ): Promise<string[]> {
    const source = Platform.OS === 'ios' ? 'IOS' : 'ANDROID';
    const bodyJson = JSON.stringify({
      logs: logs.map((log) => ({
        logGuid: log.logGuid,
        source,
        layer: log.layer,
        logLevel: log.logLevel,
        category: log.category,
        eventName: log.eventName,
        message: log.message,
        stackTrace: log.stackTrace,
        payloadJson: log.payloadJson,
        username: log.username,
        deviceId: log.deviceId,
        appVersion: log.appVersion,
        osVersion: log.osVersion,
        screenName: log.screenName,
        httpMethod: log.httpMethod,
        httpPath: log.httpPath,
        httpStatusCode: log.httpStatusCode,
        durationMs: log.durationMs,
        occurredAt: toIsoUtc(log.occurredAtMillis),
      })),
    });

    const url = `${trimBaseUrl(baseUrl)}/api/v1/telemetry/batch`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          ...getClientHeaders(bearerToken),
          'Content-Type': 'application/json',
        },
        body: bodyJson,
      },
      timeoutMs,
    );

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const resp = JSON.parse(text);
    return Array.isArray(resp.acceptedGuids) ? resp.acceptedGuids : [];
  }

  async fetchNearbyRecords(
    baseUrl: string,
    bearerToken: string | null,
    latitude: number | null,
    longitude: number | null,
    radiusMeters: number,
    limit: number = 200,
    timeoutMs: number = 15000,
    testUsername?: string | null,
  ): Promise<{ radiusMeters: number; records: RemoteFieldRecord[] }> {
    const params: string[] = [
      `radiusMeters=${encodeURIComponent(String(radiusMeters))}`,
      `limit=${encodeURIComponent(String(limit))}`,
    ];
    if (latitude != null && longitude != null) {
      params.push(`lat=${encodeURIComponent(String(latitude))}`);
      params.push(`lon=${encodeURIComponent(String(longitude))}`);
    }
    const url = `${trimBaseUrl(baseUrl)}/api/v1/records/nearby?${params.join('&')}`;
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: getClientHeaders(bearerToken, testUsername) },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const json = JSON.parse(text);
    const arr: any[] = Array.isArray(json.records) ? json.records : [];
    const records: RemoteFieldRecord[] = arr.map((r) => ({
      recordGuid: String(r.recordGuid),
      username: String(r.username || 'Bilinmiyor'),
      taskId: r.taskId == null ? null : Number(r.taskId),
      taskTypeCode: r.taskTypeCode ?? null,
      taskName: r.taskName ?? null,
      orgUnitId: r.orgUnitId == null ? null : Number(r.orgUnitId),
      level1ItemId: r.level1ItemId == null ? null : Number(r.level1ItemId),
      level2ItemId: r.level2ItemId == null ? null : Number(r.level2ItemId),
      level3ItemId: r.level3ItemId == null ? null : Number(r.level3ItemId),
      selectedItemId: r.selectedItemId == null ? null : Number(r.selectedItemId),
      dropdownPathLabel: String(r.dropdownPathLabel || r.taskName || 'Kayıt'),
      dropdownPathJson: r.dropdownPathJson ?? null,
      dynamicValuesJson: r.dynamicValuesJson ?? null,
      notes: String(r.notes ?? ''),
      amount: Number(r.amount ?? 1),
      estimatedCost: r.estimatedCost == null ? null : Number(r.estimatedCost),
      currencyCode: String(r.currencyCode || 'USD'),
      geometryType: (r.geometryType as GeometryType) || 'POINT',
      geometryWkt:
        r.geometryWkt ??
        buildPointGeoJson(
          r.longitude == null ? null : Number(r.longitude),
          r.latitude == null ? null : Number(r.latitude),
        ),
      latitude: r.latitude == null ? null : Number(r.latitude),
      longitude: r.longitude == null ? null : Number(r.longitude),
      accuracyMeters: r.accuracyMeters == null ? null : Number(r.accuracyMeters),
      locationSource: String(r.locationSource || 'LIVE_GPS'),
      recoveryLatitude: r.recoveryLatitude == null ? null : Number(r.recoveryLatitude),
      recoveryLongitude: r.recoveryLongitude == null ? null : Number(r.recoveryLongitude),
      recoveryAccuracyMeters:
        r.recoveryAccuracyMeters == null ? null : Number(r.recoveryAccuracyMeters),
      capturedAtMillis: r.capturedAt ? Date.parse(r.capturedAt) || Date.now() : Date.now(),
      syncedAtMillis: r.syncedAtUtc ? Date.parse(r.syncedAtUtc) || null : null,
      status: String(r.status || 'SUBMITTED'),
      recordStatus: String(r.recordStatus || 'ACIK'),
      photoCount: Number(r.photoCount ?? 0),
      distanceMeters: r.distanceMeters == null ? null : Number(r.distanceMeters),
    }));
    return {
      radiusMeters: Number(json.radiusMeters ?? radiusMeters),
      records,
    };
  }

  async updateRecordStatus(
    baseUrl: string,
    bearerToken: string | null,
    recordGuid: string,
    recordStatus: string,
    timeoutMs: number = 15000,
    testUsername?: string | null,
  ): Promise<{ ok: boolean; forbidden?: boolean; error?: string }> {
    try {
      const res = await fetchWithTimeout(
        `${trimBaseUrl(baseUrl)}/api/v1/records/${encodeURIComponent(recordGuid)}/status`,
        {
          method: 'PATCH',
          headers: {
            ...getClientHeaders(bearerToken, testUsername),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ recordStatus }),
        },
        timeoutMs,
      );
      if (res.status === 403) {
        return { ok: false, forbidden: true, error: 'Kayıt durumunu değiştirme yetkiniz yok.' };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { ok: false, error: text || `HTTP ${res.status}` };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  }

  async deleteRecord(
    baseUrl: string,
    bearerToken: string | null,
    recordGuid: string,
    timeoutMs: number = 15000,
    testUsername?: string | null,
  ): Promise<{ ok: boolean; forbidden?: boolean; error?: string }> {
    try {
      const res = await fetchWithTimeout(
        `${trimBaseUrl(baseUrl)}/api/v1/records/${encodeURIComponent(recordGuid)}`,
        {
          method: 'DELETE',
          headers: getClientHeaders(bearerToken, testUsername),
        },
        timeoutMs,
      );
      if (res.status === 403) {
        const text = await res.text().catch(() => '');
        let msg = 'Bu kaydı yalnızca oluşturan kullanıcı silebilir.';
        try {
          const parsed = JSON.parse(text);
          if (parsed?.error) msg = parsed.error;
        } catch {}
        return { ok: false, forbidden: true, error: msg };
      }
      return { ok: res.ok };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  }

  async startLdapLogin(
    baseUrl: string,
    username: string,
    password: string,
    timeoutMs: number = 15000,
  ): Promise<LdapLoginResult> {
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/auth/login`,
      {
        method: 'POST',
        headers: {
          ...getClientHeaders(null),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username,
          password,
          deviceId: getDeviceIdLabel(),
        }),
      },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const resp = JSON.parse(text);
    return {
      otpId: String(resp.otpId),
      maskedPhone: String(resp.maskedPhone ?? '****'),
      expiresInSeconds: Number(resp.expiresInSeconds ?? 300),
      debugOtpCode: resp.debugOtpCode || null,
    };
  }

  async verifySmsOtp(
    baseUrl: string,
    otpId: string,
    username: string,
    code: string,
    timeoutMs: number = 15000,
  ): Promise<VerifySmsResult> {
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/auth/verify-sms`,
      {
        method: 'POST',
        headers: {
          ...getClientHeaders(null),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          otpId,
          username,
          code,
          deviceId: getDeviceIdLabel(),
        }),
      },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const resp = JSON.parse(text);
    const parsedExpires = resp.expiresAtUtc ? Date.parse(resp.expiresAtUtc) : NaN;
    const expiresAtMillis = Number.isFinite(parsedExpires)
      ? parsedExpires
      : Date.now() + 16 * 3600_000;

    return {
      accessToken: String(resp.accessToken),
      sessionGuid: String(resp.sessionGuid),
      username: String(resp.username),
      expiresAtMillis,
    };
  }

  /**
   * Uploads a captured photo through SİZ API's verified upload proxy (`POST /api/v1/photos/upload`).
   * The API verifies JPEG/PNG magic bytes, max size, and SHA-256 before forwarding to the external FileUpload API.
   */
  async uploadVerifiedPhoto(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    photoGuid: string,
    localUri: string,
    fileName: string,
    _timeoutMs: number = 30000,
  ): Promise<{ photoGuid: string; sha256: string; remoteUrl: string }> {
    // Use native FileSystem.uploadAsync (MULTIPART) instead of RN fetch+FormData
    // to avoid Expo SDK 58 / RN 0.88 "Unsupported FormDataPart implementation" on Android.
    const mimeType =
      fileName && fileName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';

    const uploadRes = await FileSystem.uploadAsync(
      `${trimBaseUrl(baseUrl)}/api/v1/photos/upload`,
      localUri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: 'file',
        mimeType,
        parameters: {
          photoGuid,
        },
        headers: getClientHeaders(bearerToken, testUsername),
      },
    );

    if (uploadRes.status < 200 || uploadRes.status >= 300) {
      throw new Error(`Fotoğraf yükleme hatası (HTTP ${uploadRes.status}): ${uploadRes.body}`);
    }
    const resp = JSON.parse(uploadRes.body);
    return {
      photoGuid: String(resp.photoGuid ?? photoGuid),
      sha256: String(resp.sha256 ?? ''),
      remoteUrl: String(resp.remoteUrl ?? ''),
    };
  }

  /**
   * Fetches photo metadata for a SINGLE record on-demand (never called in bulk for nearby radius).
   */
  async fetchRecordPhotosMeta(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    recordGuid: string,
    timeoutMs: number = 15000,
  ): Promise<RemotePhotoMeta[]> {
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/records/${encodeURIComponent(recordGuid)}/photos`,
      {
        method: 'GET',
        headers: getClientHeaders(bearerToken, testUsername),
      },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) return [];
    return arr.map((p: any) => ({
      photoGuid: String(p.photoGuid),
      recordGuid: String(p.recordGuid ?? recordGuid),
      sequenceNo: Number(p.sequenceNo ?? 1),
      fileName: String(p.fileName ?? `${p.photoGuid}.jpg`),
      fileSizeBytes: Number(p.fileSizeBytes ?? 0),
      mimeType: String(p.mimeType ?? 'image/jpeg'),
      uploadStatus: String(p.uploadStatus ?? 'LOCAL_ONLY'),
      remoteFileUrl: p.remoteFileUrl ?? null,
      fileSha256: p.fileSha256 ?? null,
      capturedAtMillis: p.capturedAt ? Date.parse(p.capturedAt) || Date.now() : Date.now(),
    }));
  }

  /**
   * Lazily downloads a single photo's binary image from SİZ API (`GET /api/v1/photos/{photoGuid}/content`)
   * straight to the device's disk cache (reusing cached file if already downloaded).
   */
  async downloadPhotoToCache(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    photoGuid: string,
    fileName?: string,
  ): Promise<string> {
    const cacheDir = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? ''}rota_remote_photos/`;
    const dirInfo = await FileSystem.getInfoAsync(cacheDir);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(cacheDir, { intermediates: true });
    }

    const ext = fileName && fileName.toLowerCase().endsWith('.png') ? '.png' : '.jpg';
    const destUri = `${cacheDir}${photoGuid}${ext}`;
    const existing = await FileSystem.getInfoAsync(destUri);
    if (existing.exists && (existing.size ?? 0) > 0) {
      return destUri;
    }

    const url = `${trimBaseUrl(baseUrl)}/api/v1/photos/${encodeURIComponent(photoGuid)}/content`;
    const result = await FileSystem.downloadAsync(url, destUri, {
      headers: getClientHeaders(bearerToken, testUsername),
    });

    if (result.status !== 200) {
      await FileSystem.deleteAsync(destUri, { idempotent: true });
      throw new Error(`Fotoğraf indirilemedi (HTTP ${result.status}).`);
    }

    return result.uri;
  }

  // --- Fiber Splice & ODF Sync API ---
  async fetchFiberEnclosures(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    timeoutMs: number = 15000,
    lat?: number | null,
    lon?: number | null,
    radiusMeters?: number | null,
  ): Promise<
    Array<{
      enclosureGuid: string;
      code: string;
      name: string;
      enclosureType: 'CLOSURE' | 'ODF';
      latitude: number | null;
      longitude: number | null;
      username: string;
      photoCount: number;
      updatedAtMillis: number;
    }>
  > {
    const params: string[] = [];
    if (lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon)) {
      params.push(`lat=${encodeURIComponent(String(lat))}`);
      params.push(`lon=${encodeURIComponent(String(lon))}`);
      if (radiusMeters != null && radiusMeters > 0) {
        params.push(`radiusMeters=${encodeURIComponent(String(radiusMeters))}`);
      }
    }
    const qs = params.length > 0 ? `?${params.join('&')}` : '';
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/fiber/enclosures${qs}`,
      {
        method: 'GET',
        headers: getClientHeaders(bearerToken, testUsername),
      },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Fiber listesi alınamadı (HTTP ${res.status}): ${text}`);
    }
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) return [];
    return arr.map((e: any) => ({
      enclosureGuid: String(e.enclosureGuid),
      code: String(e.code ?? ''),
      name: String(e.name ?? ''),
      enclosureType: String(e.enclosureType || 'CLOSURE').toUpperCase() === 'ODF' ? 'ODF' : 'CLOSURE',
      latitude: e.latitude == null ? null : Number(e.latitude),
      longitude: e.longitude == null ? null : Number(e.longitude),
      username: String(e.username ?? ''),
      photoCount: Number(e.photoCount ?? 0),
      updatedAtMillis: e.updatedAt ? Date.parse(e.updatedAt) || Date.now() : Date.now(),
    }));
  }

  async fetchFiberEnclosureBundle(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    enclosureGuid: string,
    timeoutMs: number = 15000,
  ): Promise<FiberEnclosureBundle | null> {
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/fiber/enclosures/${encodeURIComponent(enclosureGuid)}`,
      {
        method: 'GET',
        headers: getClientHeaders(bearerToken, testUsername),
      },
      timeoutMs,
    );
    if (res.status === 404) return null;
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Fiber detayı alınamadı (HTTP ${res.status}): ${text}`);
    }
    const b = JSON.parse(text);
    return {
      enclosureGuid: String(b.enclosureGuid),
      code: String(b.code ?? ''),
      name: String(b.name ?? ''),
      enclosureType: String(b.enclosureType || 'CLOSURE').toUpperCase() === 'ODF' ? 'ODF' : 'CLOSURE',
      rackHeightU: b.rackHeightU == null ? null : Number(b.rackHeightU),
      floorName: b.floorName ?? null,
      roomName: b.roomName ?? null,
      glandLayoutJson: b.glandLayoutJson ?? null,
      latitude: b.latitude == null ? null : Number(b.latitude),
      longitude: b.longitude == null ? null : Number(b.longitude),
      geometryType: (String(b.geometryType || 'POINT').toUpperCase() as 'POINT' | 'LINESTRING' | 'POLYGON'),
      geometryWkt: b.geometryWkt ?? null,
      orgUnitId: b.orgUnitId == null ? null : Number(b.orgUnitId),
      username: String(b.username ?? ''),
      notes: b.notes ?? null,
      recordStatus: b.recordStatus ? String(b.recordStatus) : 'ACIK',
      recordStatusName: b.recordStatusName ?? null,
      recordStatusColor: b.recordStatusColor ?? null,
      capturedAtMillis: b.capturedAt ? Date.parse(b.capturedAt) || Date.now() : Date.now(),
      updatedAtMillis: b.updatedAt ? Date.parse(b.updatedAt) || Date.now() : Date.now(),
      syncStatus: 'SYNCED',
      cassettes: Array.isArray(b.cassettes) ? b.cassettes : [],
      cables: Array.isArray(b.cables) ? b.cables : [],
      midspanBreakouts: Array.isArray(b.midspanBreakouts) ? b.midspanBreakouts : [],
      splitters: Array.isArray(b.splitters) ? b.splitters : [],
      odfBlocks: Array.isArray(b.odfBlocks) ? b.odfBlocks : [],
      connections: Array.isArray(b.connections)
        ? b.connections.map((c: any) => ({
            ...c,
            createdAtMillis: c.createdAt ? Date.parse(c.createdAt) || Date.now() : Date.now(),
          }))
        : [],
      plannedConnections: Array.isArray(b.plannedConnections) ? b.plannedConnections : [],
      photos: Array.isArray(b.photos)
        ? b.photos.map((p: any) => ({
            photoGuid: String(p.photoGuid),
            recordGuid: String(b.enclosureGuid),
            sequenceNo: Number(p.sequenceNo ?? 1),
            fileName: String(p.fileName ?? `${p.photoGuid}.jpg`),
            localUri: String(p.localDevicePath ?? ''),
            fileSizeBytes: Number(p.fileSizeBytes ?? 0),
            latitude: p.latitude == null ? null : Number(p.latitude),
            longitude: p.longitude == null ? null : Number(p.longitude),
            altitudeMeters: p.altitudeMeters == null ? null : Number(p.altitudeMeters),
            accuracyMeters: p.accuracyMeters == null ? null : Number(p.accuracyMeters),
            locationProvider: p.locationProvider ?? null,
            locationSource: (p.locationSource || 'LIVE_GPS') as any,
            locationFixAgeSeconds: p.locationFixAgeSeconds == null ? null : Number(p.locationFixAgeSeconds),
            isPrimaryLocation: Boolean(p.isPrimaryLocation ?? false),
            uploadStatus: String(p.uploadStatus ?? 'LOCAL_ONLY'),
            capturedAtMillis: p.capturedAt ? Date.parse(p.capturedAt) || Date.now() : Date.now(),
          }))
        : [],
    };
  }

  async syncFiberEnclosureBundle(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    bundle: FiberEnclosureBundle,
    timeoutMs: number = 20000,
  ): Promise<void> {
    const payload = {
      enclosureGuid: bundle.enclosureGuid,
      code: bundle.code,
      name: bundle.name,
      enclosureType: bundle.enclosureType,
      rackHeightU: bundle.rackHeightU ?? null,
      floorName: bundle.floorName ?? null,
      roomName: bundle.roomName ?? null,
      glandLayoutJson: bundle.glandLayoutJson ?? null,
      latitude: bundle.latitude,
      longitude: bundle.longitude,
      geometryType: bundle.geometryType || 'POINT',
      geometryWkt: bundle.geometryWkt,
      orgUnitId: bundle.orgUnitId,
      username: bundle.username,
      notes: bundle.notes ?? null,
      recordStatus: bundle.recordStatus || 'ACIK',
      capturedAt: new Date(bundle.capturedAtMillis).toISOString(),
      updatedAt: new Date(bundle.updatedAtMillis).toISOString(),
      cassettes: bundle.cassettes,
      cables: bundle.cables,
      midspanBreakouts: bundle.midspanBreakouts,
      splitters: bundle.splitters,
      odfBlocks: bundle.odfBlocks,
      connections: bundle.connections.map((c) => ({
        ...c,
        createdAt: new Date(c.createdAtMillis).toISOString(),
      })),
      plannedConnections: bundle.plannedConnections,
      photos: (bundle.photos ?? []).map((p, idx) => ({
        photoGuid: p.photoGuid,
        sequenceNo: p.sequenceNo || idx + 1,
        fileName: p.fileName,
        localDevicePath: p.localUri || null,
        fileSizeBytes: p.fileSizeBytes || 0,
        mimeType: 'image/jpeg',
        latitude: p.latitude,
        longitude: p.longitude,
        altitudeMeters: p.altitudeMeters,
        accuracyMeters: p.accuracyMeters,
        locationProvider: p.locationProvider,
        locationSource: p.locationSource === 'MANUAL_ADJUSTED' ? 'LIVE_GPS' : (p.locationSource || 'LIVE_GPS'),
        locationFixAgeSeconds: p.locationFixAgeSeconds,
        isPrimaryLocation: Boolean(p.isPrimaryLocation),
        uploadStatus: p.uploadStatus || 'LOCAL_ONLY',
        capturedAt: new Date(p.capturedAtMillis || Date.now()).toISOString(),
      })),
    };

    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/fiber/enclosures/sync`,
      {
        method: 'POST',
        headers: {
          ...getClientHeaders(bearerToken, testUsername),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      timeoutMs,
    );
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Fiber senkronizasyon hatası (HTTP ${res.status}): ${text}`);
    }
  }

  async deleteFiberEnclosure(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    enclosureGuid: string,
    timeoutMs: number = 15000,
  ): Promise<void> {
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/fiber/enclosures/${encodeURIComponent(enclosureGuid)}`,
      {
        method: 'DELETE',
        headers: getClientHeaders(bearerToken, testUsername),
      },
      timeoutMs,
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Silme hatası (HTTP ${res.status}): ${text}`);
    }
  }

  async updateFiberStatus(
    baseUrl: string,
    bearerToken: string | null,
    testUsername: string | null,
    enclosureGuid: string,
    recordStatus: string,
    timeoutMs: number = 15000,
  ): Promise<void> {
    const res = await fetchWithTimeout(
      `${trimBaseUrl(baseUrl)}/api/v1/fiber/enclosures/${encodeURIComponent(enclosureGuid)}/status`,
      {
        method: 'PATCH',
        headers: {
          ...getClientHeaders(bearerToken, testUsername),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ recordStatus }),
      },
      timeoutMs,
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Fiber durum güncelleme hatası (HTTP ${res.status}): ${text}`);
    }
  }
}

export const apiClient = new InfoTrackApiClient();
