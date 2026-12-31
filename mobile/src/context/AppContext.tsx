import AsyncStorage from '@react-native-async-storage/async-storage';
import { Camera } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, AppState, AppStateStatus, Linking, Platform } from 'react-native';
import { apiClient, getAppVersionLabel, getDeviceIdLabel } from '../api/infoTrackApiClient';
import { isFieldVisible } from '../components/DynamicTaskForm';
import { DEFAULT_TASK_TYPES, DEFAULT_TASKS, DEFAULT_USER_ACCESS } from '../data/seedTasks';
import { fiberStore } from '../data/fiberStore';
import { localStore } from '../data/sqliteStore';
import { deleteLocalPhoto } from '../services/geoPhotoService';
import { locationService } from '../services/locationService';
import { networkService } from '../services/networkService';
import { oauthPkceService } from '../services/oauthPkceService';
import { evaluateNetworkQuality } from '../sync/networkQualityEvaluator';
import { telemetryManager } from '../telemetry/telemetryManager';
import { formatFriendlyError } from '../utils/friendlyError';
import {
  DEFAULT_FIBER_COLOR_STANDARDS,
  DEFAULT_OFDC_CAPACITY_OPTIONS,
  DEFAULT_OFDC_HEIGHT_OPTIONS,
  DEFAULT_OFDC_SHELF_TYPES,
  FiberColorStandard,
  OfdcCapacityOption,
  OfdcHeightOption,
  OfdcShelfType,
} from '../types/fiber';
import {
  AppConfig,
  AuthSessionState,
  BUILD_ENFORCES_AUTH,
  buildPointGeoJson,
  compareSemVer,
  DEFAULT_APP_CONFIG,
  DEFAULT_RECORD_STATUSES,
  DropdownItem,
  DynamicFieldValueItem,
  FieldCaptureDraftState,
  FieldPhotoEntity,
  FieldRecordEntity,
  GeoPhotoRecord,
  GpsBreadcrumb,
  isAuthSessionValid,
  LdapLoginResult,
  RecordStatusDef,
  RemoteFieldRecord,
  TaskDefinition,
  TaskType,
  UnifiedMapRecord,
  UserAccessProfile,
} from '../types/field';
import { INITIAL_LOCATION_STATE, LocationUiState } from '../types/location';
import {
  CONNECTION_TRANSPORT_LABELS,
  INITIAL_NETWORK_STATE,
  NetworkUiState,
} from '../types/network';

function buildDefaultDynamicValues(task: TaskDefinition | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (!task) return map;
  for (const f of task.fields) {
    if (f.defaultValue != null && f.defaultValue !== '') {
      map[f.code] = f.defaultValue;
    }
  }
  return map;
}

function createEmptyDraft(task: TaskDefinition | null = null): FieldCaptureDraftState {
  return {
    recordGuid: Crypto.randomUUID(),
    startedAtMillis: Date.now(),
    nextPhotoSequence: 1,
    selectedTaskId: task?.id ?? null,
    photos: [],
    selectedChain: [],
    dynamicValues: buildDefaultDynamicValues(task),
    notes: '',
    amount: 1,
    amountText: '1',
    unitCostFromDropdown: null,
    estimatedCostText: '',
    costAutoFilledFrom: null,
    manualLatitude: null,
    manualLongitude: null,
  };
}

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'error';

export interface NotificationItem {
  id: string;
  message: string;
  severity: NotificationSeverity;
  timestampMillis: number;
}

const NOTIFICATION_TTL_MS = 10 * 60 * 1000; // 10-minute rolling history

interface AppContextValue {
  locationState: LocationUiState;
  networkState: NetworkUiState;
  dropdownItems: DropdownItem[];
  taskTypes: TaskType[];
  tasks: TaskDefinition[];
  recordStatuses: RecordStatusDef[];
  fiberColorStandards: FiberColorStandard[];
  ofdcHeightOptions: OfdcHeightOption[];
  ofdcShelfTypes: OfdcShelfType[];
  ofdcCapacityOptions: OfdcCapacityOption[];
  fiberSyncTick: number;
  activeTask: TaskDefinition | null;
  userAccess: UserAccessProfile;
  appConfig: AppConfig;
  isUpdateRequired: boolean;
  installedAppVersion: string;
  draft: FieldCaptureDraftState;
  savedRecords: FieldRecordEntity[];
  remoteRecords: RemoteFieldRecord[];
  unifiedRecords: UnifiedMapRecord[];
  currentUsername: string;
  isLoadingNearby: boolean;
  capturedPhotos: GeoPhotoRecord[];
  authSession: AuthSessionState;
  pendingOtp: LdapLoginResult | null;
  isBusy: boolean;
  activeProgressText: string | null;
  statusBanner: string | null;
  notifications: NotificationItem[];
  lastGoodBreadcrumb: GpsBreadcrumb | null;
  hasLocationPermission: boolean;

  clearStatusBanner: () => void;
  clearNotifications: () => void;
  showStatusMessage: (msg: string, severity?: NotificationSeverity) => void;
  requestLocationPermissionAndStart: () => Promise<boolean>;
  toggleLocationTracking: () => void;

  // Draft actions
  selectTask: (taskId: number) => void;
  updateDynamicField: (fieldCode: string, value: string) => void;
  addCapturedPhoto: (photo: GeoPhotoRecord) => void;
  updateDraftPhoto: (photoGuid: string, newUri: string, fileSizeBytes: number) => void;
  removeDraftPhoto: (photoGuid: string) => void;
  childrenForParent: (parentId: number | null) => DropdownItem[];
  selectDropdownAtLevel: (levelIndex: number, item: DropdownItem) => void;
  clearDropdownFromLevel: (levelIndex: number) => void;
  updateNotes: (notes: string) => void;
  updateAmountText: (text: string) => void;
  incrementAmount: () => void;
  decrementAmount: () => void;
  updateEstimatedCost: (text: string) => void;
  setManualLocation: (lat: number, lon: number) => void;
  setManualGeometry: (
    geometryType: 'POINT' | 'LINESTRING' | 'POLYGON' | 'GEOMETRYCOLLECTION',
    geometryWkt: string | null,
    anchorLat: number,
    anchorLon: number,
  ) => void;
  clearManualLocation: () => void;
  clearDraft: () => void;
  saveCurrentFieldRecord: () => Promise<void>;

  // Records & Sync actions
  deleteSavedRecord: (record: FieldRecordEntity) => Promise<void>;
  deleteUnifiedRecord: (record: UnifiedMapRecord) => Promise<void>;
  updateUnifiedRecordStatus: (record: UnifiedMapRecord, nextStatus: string) => Promise<void>;
  loadRemotePhotosForRecord: (recordGuid: string) => Promise<FieldPhotoEntity[]>;
  loadingPhotosRecordGuid: string | null;
  refreshNearbyRecords: (silent?: boolean) => Promise<void>;
  refreshFromOracleApi: (silent?: boolean) => Promise<void>;
  syncPendingRecords: (force?: boolean) => Promise<void>;
  runPhotoRetentionCleanupNow: () => Promise<void>;

  // Settings & Auth actions
  isLoggedIn: boolean;
  isHydrated: boolean;
  ensureFreshAccessToken: (forceRefresh?: boolean) => Promise<{ token: string | null; expired: boolean; offline: boolean }>;
  updateConfig: (transform: (prev: AppConfig) => AppConfig) => void;
  loginAsTestUser: (username: string, rememberMe: boolean, apiBaseUrl?: string) => Promise<void>;
  loginWithOAuthPkce: (rememberMe: boolean, apiBaseUrl?: string) => Promise<void>;
  startLdapLogin: (username: string, password: string) => Promise<void>;
  verifySmsOtp: (username: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locationState, setLocationState] = useState<LocationUiState>(INITIAL_LOCATION_STATE);
  const [networkState, setNetworkState] = useState<NetworkUiState>(INITIAL_NETWORK_STATE);
  const [dropdownItems, setDropdownItems] = useState<DropdownItem[]>([]);
  const [taskTypes, setTaskTypes] = useState<TaskType[]>(DEFAULT_TASK_TYPES);
  const [tasks, setTasks] = useState<TaskDefinition[]>(DEFAULT_TASKS);
  const [recordStatuses, setRecordStatuses] = useState<RecordStatusDef[]>(DEFAULT_RECORD_STATUSES);
  const [fiberColorStandards, setFiberColorStandards] = useState<FiberColorStandard[]>(
    DEFAULT_FIBER_COLOR_STANDARDS,
  );
  const [ofdcHeightOptions, setOfdcHeightOptions] = useState<OfdcHeightOption[]>(
    DEFAULT_OFDC_HEIGHT_OPTIONS,
  );
  const [ofdcShelfTypes, setOfdcShelfTypes] = useState<OfdcShelfType[]>(
    DEFAULT_OFDC_SHELF_TYPES,
  );
  const [ofdcCapacityOptions, setOfdcCapacityOptions] = useState<OfdcCapacityOption[]>(
    DEFAULT_OFDC_CAPACITY_OPTIONS,
  );
  const [fiberSyncTick, setFiberSyncTick] = useState(0);
  const [userAccess, setUserAccess] = useState<UserAccessProfile>(DEFAULT_USER_ACCESS);
  const [appConfig, setAppConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const installedAppVersion = getAppVersionLabel();
  const lastVersionAlertRef = useRef<string | null>(null);
  const [draft, setDraft] = useState<FieldCaptureDraftState>(() =>
    createEmptyDraft(DEFAULT_TASKS[0] ?? null),
  );
  const [savedRecords, setSavedRecords] = useState<FieldRecordEntity[]>([]);
  const [remoteRecords, setRemoteRecords] = useState<RemoteFieldRecord[]>([]);
  const [downloadedRemotePhotos, setDownloadedRemotePhotos] = useState<
    Record<string, FieldPhotoEntity[]>
  >({});
  const [loadingPhotosRecordGuid, setLoadingPhotosRecordGuid] = useState<string | null>(null);
  const [isLoadingNearby, setIsLoadingNearby] = useState(false);
  const [capturedPhotos, setCapturedPhotos] = useState<GeoPhotoRecord[]>([]);
  const lastNearbyFetchRef = useRef<{ lat: number | null; lon: number | null; at: number }>({
    lat: null,
    lon: null,
    at: 0,
  });
  const [authSession, setAuthSession] = useState<AuthSessionState>({
    isAuthenticated: false,
    username: null,
    accessToken: null,
    sessionGuid: null,
    expiresAtMillis: null,
  });
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const isLoggedInRef = useRef(false);
  useEffect(() => {
    isLoggedInRef.current = isLoggedIn;
  }, [isLoggedIn]);
  const [pendingOtp, setPendingOtp] = useState<LdapLoginResult | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [activeProgressText, setActiveProgressText] = useState<string | null>(null);
  const [statusBanner, setRawStatusBanner] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [lastGoodBreadcrumb, setLastGoodBreadcrumb] = useState<GpsBreadcrumb | null>(null);
  const [hasLocationPermission, setHasLocationPermission] = useState(false);

  const configRef = useRef(appConfig);
  const sessionRef = useRef(authSession);
  const networkRef = useRef(networkState);
  const locationRef = useRef(locationState);
  const lastBreadcrumbSavedRef = useRef(0);
  const userPausedTrackingRef = useRef(false);
  const hasLocPermRef = useRef(false);
  const syncSuspendedUntilRef = useRef(0);
  const syncResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  configRef.current = appConfig;
  sessionRef.current = authSession;
  networkRef.current = networkState;
  locationRef.current = locationState;
  hasLocPermRef.current = hasLocationPermission;

  const clearStatusBanner = useCallback(() => setRawStatusBanner(null), []);
  const clearNotifications = useCallback(() => {
    setNotifications([]);
    setRawStatusBanner(null);
  }, []);

  const pushNotification = useCallback(
    (msg: string | null, severity?: NotificationSeverity) => {
      setRawStatusBanner(msg);
      if (!msg || !msg.trim()) return;
      const lower = msg.toLowerCase();
      const resolvedSeverity: NotificationSeverity =
        severity ??
        (lower.includes('hata') ||
        lower.includes('başarısız') ||
        lower.includes('ulaşılamadı') ||
        lower.includes('bağlanılamadı') ||
        lower.includes('yanıt vermedi') ||
        lower.includes('kaydedilemedi')
          ? 'error'
          : lower.includes('ertelendi') ||
              lower.includes('duraklatıldı') ||
              lower.includes('gerekli') ||
              lower.includes('yalnızca')
            ? 'warning'
            : lower.includes('aktarıldı') ||
                lower.includes('yüklendi') ||
                lower.includes('silindi') ||
                lower.includes('tamamlandı') ||
                lower.includes('giriş yapıldı') ||
                lower.includes('çekildi') ||
                lower.includes('kaydedildi')
              ? 'success'
              : 'info');

      const now = Date.now();
      const cutoff = now - NOTIFICATION_TTL_MS;
      setNotifications((prev) => {
        const fresh = prev.filter((n) => n.timestampMillis >= cutoff);
        return [
          {
            id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
            message: msg,
            severity: resolvedSeverity,
            timestampMillis: now,
          },
          ...fresh,
        ].slice(0, 40);
      });
    },
    [],
  );

  const setStatusBanner = pushNotification;

  const showStatusMessage = useCallback(
    (msg: string, severity?: NotificationSeverity) => pushNotification(msg, severity),
    [pushNotification],
  );

  // Periodically prune notifications older than 10 minutes
  useEffect(() => {
    const timer = setInterval(() => {
      const cutoff = Date.now() - NOTIFICATION_TTL_MS;
      setNotifications((prev) => prev.filter((n) => n.timestampMillis >= cutoff));
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const currentUsername =
    authSession.username || appConfig.testUsername?.trim() || 'TEST_USER';

  const refreshNearbyRecords = useCallback(async (silent: boolean = false) => {
    const cfg = configRef.current;
    const loc = locationRef.current;
    const lat = loc.latitude ?? cfg.mapDefaultCenterLat;
    const lon = loc.longitude ?? cfg.mapDefaultCenterLon;
    const activeUser = sessionRef.current.username || cfg.testUsername?.trim() || 'TEST_USER';
    setIsLoadingNearby(true);
    setActiveProgressText('Çevredeki kayıtlar getiriliyor...');
    try {
      const resp = await apiClient.fetchNearbyRecords(
        cfg.apiBaseUrl,
        sessionRef.current.accessToken,
        lat,
        lon,
        cfg.mapNearbyRadiusMeters,
        cfg.mapNearbyMaxRecords,
        cfg.httpReadTimeoutMs,
        activeUser,
      );
      setRemoteRecords(resp.records);
      lastNearbyFetchRef.current = { lat, lon, at: Date.now() };
      if (!silent) {
        pushNotification(
          `Çevredeki ${resp.records.length} veritabanı kaydı yüklendi (yarıçap: ${resp.radiusMeters}m).`,
          'success',
        );
      }
    } catch (err: any) {
      void telemetryManager.logOperational({
        level: 'ERROR',
        category: 'NEARBY_SYNC',
        eventName: 'nearby_records_fetch_failed',
        message: err?.message || 'Nearby records fetch failed',
      });
      if (!silent) {
        pushNotification(
          formatFriendlyError(err, 'Yakın kayıtlar sunucudan alınamadı.'),
          'error',
        );
      }
    } finally {
      setIsLoadingNearby(false);
      setActiveProgressText(null);
    }
  }, []);

  const syncPendingRecordsInternal = useCallback(async (force: boolean) => {
    const cfg = configRef.current;
    const session = sessionRef.current;

    let activeSession = session;
    if (cfg.authEnabled && !isAuthSessionValid(activeSession)) {
      if (activeSession.refreshToken) {
        const refreshRes = await oauthPkceService.refreshAccessToken(
          cfg.authBaseUrl || cfg.apiBaseUrl,
          activeSession.refreshToken,
          activeSession.username,
        );
        if (refreshRes.status === 'OK' && refreshRes.session) {
          activeSession = refreshRes.session;
          sessionRef.current = refreshRes.session;
          setAuthSession(refreshRes.session);
          await localStore.saveAuthSession(refreshRes.session);
        } else if (refreshRes.status === 'OFFLINE_ERROR') {
          setStatusBanner(
            'Senkronizasyon ertelendi: sunucuya erişilemedi. Bağlantı geldiğinde oturum otomatik yenilenecek.',
          );
          return;
        }
      }
      if (!isAuthSessionValid(activeSession)) {
        setStatusBanner(
          'Senkronizasyon duraklatıldı: oturum süresi doldu veya başka cihazdan giriş yapıldı. Lütfen tekrar giriş yapın.',
        );
        return;
      }
    }

    const activeUser = activeSession.username || cfg.testUsername?.trim() || 'TEST_USER';
    const allPending = await localStore.getPendingFieldRecords();
    const pending = allPending.filter(
      (r) => (r.createdBy || activeUser).toUpperCase() === activeUser.toUpperCase(),
    );

    // Also collect valid PENDING Fiber enclosures belonging to activeUser
    const minFiberPhotos = Math.max(0, cfg.fiberMinPhotoCount ?? 0);
    const allFiberEnclosures = await fiberStore.getEnclosures();
    const pendingFiber = allFiberEnclosures.filter((enc) => {
      if (enc.syncStatus === 'SYNCED') return false;
      if ((enc.username || activeUser).toUpperCase() !== activeUser.toUpperCase()) return false;
      if (!enc.name?.trim() || !enc.code?.trim()) return false;
      if (enc.enclosureType === 'ODF') {
        if (!enc.odfBlocks || enc.odfBlocks.length === 0) return false;
        const hasValidShelf = enc.odfBlocks.some((b) => {
          const st = (b.shelfType || 'OFSB').toUpperCase();
          if (st === 'OFEB') return (b.cassetteCapacityTotal ?? 0) > 0;
          if (st === 'OFBB') return b.portEnd >= b.portStart && b.portStart > 0;
          return (b.portEnd >= b.portStart && b.portStart > 0) || (b.cassetteCapacityTotal ?? 0) > 0;
        });
        if (!hasValidShelf) return false;
      }
      if (minFiberPhotos > 0 && (enc.photos?.length ?? 0) < minFiberPhotos) return false;
      return true;
    });

    if (pending.length === 0 && pendingFiber.length === 0) {
      if (force) {
        setStatusBanner('Tüm kayıtlar zaten senkronize edilmiş.');
      }
      return;
    }

    if (!force) {
      if (Date.now() < syncSuspendedUntilRef.current) {
        return;
      }
      const eligibility = evaluateNetworkQuality(networkRef.current, cfg);
      if (!eligibility.isEligible) {
        setStatusBanner(`Senkronizasyon ertelendi: ${eligibility.reason}`);
        return;
      }
    } else {
      syncSuspendedUntilRef.current = 0;
      if (syncResumeTimerRef.current) {
        clearTimeout(syncResumeTimerRef.current);
        syncResumeTimerRef.current = null;
      }
    }

    const scheduleCooldownSuspend = (reason: string) => {
      const cooldownMin = Math.max(1, configRef.current.syncRetryCooldownMinutes || 5);
      syncSuspendedUntilRef.current = Date.now() + cooldownMin * 60_000;
      if (syncResumeTimerRef.current) clearTimeout(syncResumeTimerRef.current);
      syncResumeTimerRef.current = setTimeout(() => {
        syncSuspendedUntilRef.current = 0;
        syncResumeTimerRef.current = null;
        void syncPendingRecordsInternal(false);
      }, cooldownMin * 60_000);
      pushNotification(
        `${reason} Arka plan aktarımı ${cooldownMin} dk duraklatıldı, ardından otomatik devam edecek.`,
        'warning',
      );
    };

    const startMs = Date.now();
    let suspendedDueToSpeed = false;
    try {
      if (pending.length > 0) {
        setActiveProgressText(`${pending.length} kayıt sunucuya aktarılıyor...`);
        const resp = await apiClient.uploadRecordsBatch(
          cfg.apiBaseUrl,
          activeSession.accessToken,
          pending,
          cfg.httpReadTimeoutMs,
          activeUser,
        );
        const durationMs = Date.now() - startMs;
        const syncedSet = new Set(resp.syncedGuids);
        for (const guid of resp.syncedGuids) {
          await localStore.updateRecordSyncStatus(guid, 'SYNCED', null);
        }

        // If FileUpload is enabled, upload each synced record's photos & measure real upload throughput
        let uploadedPhotoCount = 0;
        let failedPhotoCount = 0;
        let lastPhotoError: string | null = null;
        if (cfg.fileUploadEnabled && resp.syncedGuids.length > 0) {
          outerPhotoLoop: for (const rec of pending) {
            if (!syncedSet.has(rec.recordGuid)) continue;
            for (const photo of rec.photos) {
              if (!photo.localUri) continue;
              try {
                setActiveProgressText(`Fotoğraf yükleniyor (${uploadedPhotoCount + 1})...`);
                const photoStartMs = Date.now();
                await apiClient.uploadVerifiedPhoto(
                  cfg.apiBaseUrl,
                  activeSession.accessToken,
                  activeUser,
                  photo.photoGuid,
                  photo.localUri,
                  photo.fileName,
                  Math.max(30_000, cfg.httpReadTimeoutMs),
                );
                uploadedPhotoCount++;

                // Measure real upload speed (Kbps) for meaningful payloads (> 50 KB)
                const photoElapsedMs = Math.max(50, Date.now() - photoStartMs);
                if (!force && photo.fileSizeBytes > 50_000 && cfg.syncMinUpstreamKbps > 0) {
                  const measuredKbps = Math.round((photo.fileSizeBytes * 8) / photoElapsedMs);
                  if (measuredKbps < cfg.syncMinUpstreamKbps) {
                    suspendedDueToSpeed = true;
                    scheduleCooldownSuspend(
                      `Ölçülen yükleme hızı düşük (${measuredKbps} Kbps < ${cfg.syncMinUpstreamKbps} Kbps).`,
                    );
                    break outerPhotoLoop;
                  }
                }
              } catch (photoErr: any) {
                failedPhotoCount++;
                lastPhotoError = photoErr?.message || 'Fotoğraf yüklenemedi.';
                if (!force) {
                  suspendedDueToSpeed = true;
                  scheduleCooldownSuspend('Fotoğraf aktarımı sırasında bağlantı sorunu oluştu.');
                  break outerPhotoLoop;
                }
              }
            }
          }
        }
        const refreshed = await localStore.getAllFieldRecords();
        setSavedRecords(refreshed);
        if (suspendedDueToSpeed) {
          // Notification already shown by scheduleCooldownSuspend
        } else if (failedPhotoCount > 0) {
          pushNotification(
            `${resp.acceptedCount} kayıt aktarıldı; ${uploadedPhotoCount} fotoğraf yüklendi, ${failedPhotoCount} fotoğraf başarısız: ${lastPhotoError}`,
            'warning',
          );
        } else if (cfg.fileUploadEnabled && uploadedPhotoCount > 0) {
          pushNotification(
            `${resp.acceptedCount} kayıt ve ${uploadedPhotoCount} fotoğraf sunucuya aktarıldı.`,
            'success',
          );
        } else {
          pushNotification(
            `${resp.acceptedCount} kayıt sunucuya aktarıldı (fotoğraflar cihazda saklandı).`,
            'success',
          );
        }
        void telemetryManager.logOperational({
          level: 'INFO',
          category: 'HTTP_SYNC',
          eventName: 'records_batch_synced',
          message: `Synced ${resp.acceptedCount} record(s)`,
          durationMs,
          httpMethod: 'POST',
          httpPath: '/api/v1/records/batch',
          httpStatusCode: 200,
          extras: { acceptedCount: resp.acceptedCount, forced: force },
        });
      }

      // Background sync for valid pending Fiber enclosures
      if (!suspendedDueToSpeed && pendingFiber.length > 0) {
        let syncedFiberCount = 0;
        let syncedFiberPhotos = 0;
        fiberLoop: for (const enc of pendingFiber) {
          setActiveProgressText(`Fiber kaydı aktarılıyor (${syncedFiberCount + 1}/${pendingFiber.length})...`);
          try {
            await apiClient.syncFiberEnclosureBundle(
              cfg.apiBaseUrl,
              activeSession.accessToken,
              activeUser,
              enc,
              Math.max(20_000, cfg.httpReadTimeoutMs),
            );
            const updatedPhotos = [...(enc.photos ?? [])];
            if (cfg.fileUploadEnabled && updatedPhotos.length > 0) {
              for (let i = 0; i < updatedPhotos.length; i++) {
                const ph = updatedPhotos[i];
                if (!ph.localUri || !ph.localUri.startsWith('file://') || ph.uploadStatus === 'UPLOADED') continue;
                try {
                  const pStart = Date.now();
                  await apiClient.uploadVerifiedPhoto(
                    cfg.apiBaseUrl,
                    activeSession.accessToken,
                    activeUser,
                    ph.photoGuid,
                    ph.localUri,
                    ph.fileName,
                    Math.max(30_000, cfg.httpReadTimeoutMs),
                  );
                  updatedPhotos[i] = { ...ph, uploadStatus: 'UPLOADED' };
                  syncedFiberPhotos++;
                  const pElapsed = Math.max(50, Date.now() - pStart);
                  if (!force && ph.fileSizeBytes > 50_000 && cfg.syncMinUpstreamKbps > 0) {
                    const kbps = Math.round((ph.fileSizeBytes * 8) / pElapsed);
                    if (kbps < cfg.syncMinUpstreamKbps) {
                      suspendedDueToSpeed = true;
                      scheduleCooldownSuspend(`Fiber fotoğraf yükleme hızı düşük (${kbps} Kbps).`);
                      break;
                    }
                  }
                } catch {
                  if (!force) {
                    suspendedDueToSpeed = true;
                    scheduleCooldownSuspend('Fiber fotoğraf aktarımı sırasında bağlantı sorunu oluştu.');
                    break;
                  }
                }
              }
            }
            await fiberStore.saveEnclosure({
              ...enc,
              photos: updatedPhotos,
              syncStatus: 'SYNCED',
              updatedAtMillis: Date.now(),
            });
            syncedFiberCount++;
            if (suspendedDueToSpeed) break fiberLoop;
          } catch (fiberErr: any) {
            if (!force) {
              scheduleCooldownSuspend(`Fiber aktarımı başarısız (${formatFriendlyError(fiberErr, 'Sunucu erişim hatası')}).`);
              break fiberLoop;
            }
          }
        }
        if (syncedFiberCount > 0) {
          setFiberSyncTick((t) => t + 1);
          pushNotification(
            syncedFiberPhotos > 0
              ? `${syncedFiberCount} fiber kaydı ve ${syncedFiberPhotos} fotoğraf otomatik aktarıldı.`
              : `${syncedFiberCount} fiber kaydı sunucuya otomatik aktarıldı.`,
            'success',
          );
        }
      }

      void telemetryManager.flushQueuedTelemetry(networkRef.current);
    } catch (err: any) {
      const durationMs = Date.now() - startMs;
      const friendly = formatFriendlyError(err, 'Kayıtlar sunucuya aktarılamadı.');
      for (const rec of pending) {
        await localStore.updateRecordSyncStatus(rec.recordGuid, 'FAILED', friendly);
      }
      const refreshed = await localStore.getAllFieldRecords();
      setSavedRecords(refreshed);
      if (!force) {
        scheduleCooldownSuspend(`Aktarım başarısız (${friendly}).`);
      } else {
        pushNotification(`Aktarım başarısız: ${friendly}`, 'error');
      }
      void telemetryManager.logOperational({
        level: 'ERROR',
        category: 'HTTP_SYNC',
        eventName: 'records_batch_failed',
        message: err?.message || 'Sync error',
        durationMs,
        httpMethod: 'POST',
        httpPath: '/api/v1/records/batch',
        extras: { pendingCount: pending.length },
      });
    } finally {
      setActiveProgressText(null);
    }
  }, []);

  const requestLocationPermissionAndStart = useCallback(async (): Promise<boolean> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      const granted = status === 'granted';
      setHasLocationPermission(granted);
      if (granted) {
        userPausedTrackingRef.current = false;
        await locationService.startTracking();
      } else {
        setStatusBanner('GPS konumu için konum izni gereklidir.');
      }
      return granted;
    } catch {
      return false;
    }
  }, []);

  // Boot local state, permissions, telemetry, and services
  useEffect(() => {
    telemetryManager.initialize();
    networkService.startMonitoring();

    const unsubLoc = locationService.subscribe((loc) => {
      setLocationState(loc);

      // Breadcrumb caching + recovery backfill
      if (
        loc.latitude != null &&
        loc.longitude != null &&
        loc.horizontalAccuracyMeters != null
      ) {
        const cfg = configRef.current;
        const acc = loc.horizontalAccuracyMeters;
        if (acc <= cfg.gpsRequiredAccuracyMeters) {
          const now = Date.now();
          const intervalMs = Math.max(3, cfg.gpsBreadcrumbIntervalSeconds) * 1000;
          if (now - lastBreadcrumbSavedRef.current >= intervalMs) {
            lastBreadcrumbSavedRef.current = now;
            const crumb: GpsBreadcrumb = {
              latitude: loc.latitude,
              longitude: loc.longitude,
              altitudeMeters: loc.altitudeMeters,
              accuracyMeters: acc,
              provider: loc.provider,
              capturedAtMillis: now,
            };
            const retentionMs = Math.max(5, cfg.gpsBreadcrumbRetentionMinutes) * 60_000;
            void localStore.saveGpsBreadcrumb(crumb, retentionMs);
            setLastGoodBreadcrumb(crumb);
          }

          if (cfg.gpsRecoveryEnabled) {
            const winMs = Math.max(1, cfg.gpsRecoveryWindowMinutes) * 60_000;
            void localStore
              .attachRecoveryLocationToRecentRecords(now, winMs, loc.latitude, loc.longitude, acc)
              .then(async (updatedCount) => {
                if (updatedCount > 0) {
                  const all = await localStore.getAllFieldRecords();
                  setSavedRecords(all);
                  setStatusBanner(
                    `GPS geri geldi: ${updatedCount} çevrimdışı kayda çıkış konumu (±${Math.round(acc)}m) eklendi.`,
                  );
                  void telemetryManager.logOperational({
                    level: 'INFO',
                    category: 'GPS',
                    eventName: 'gps_recovery_backfill',
                    message: `Attached recovery GPS to ${updatedCount} recent record(s)`,
                    extras: { updatedCount, accuracyMeters: acc },
                  });
                }
              });
          }
        }
      }
    });

    const unsubNet = networkService.subscribe((net) => {
      setNetworkState(net);
    });

    const unsubGpsService = locationService.subscribeServiceState((enabled) => {
      if (!enabled) {
        pushNotification(
          'GPS / Konum servisi kapalı. Konum alabilmek için cihaz ayarlarından GPS açın.',
          'warning',
        );
        Alert.alert(
          'Konum (GPS) Kapalı',
          'Cihazınızın konum servisi (GPS) kapalı görünüyor. Harita konumu ve fotoğraf koordinatları için lütfen GPS servisini açın.',
          [
            { text: 'Tamam', style: 'cancel' },
            {
              text: 'GPS Aç / Ayarlar',
              onPress: () => {
                if (Platform.OS === 'android') {
                  void Location.enableNetworkProviderAsync()
                    .then(() => locationService.checkServicesAndRecover())
                    .catch(() => Linking.openSettings());
                } else {
                  void Linking.openSettings();
                }
              },
            },
          ],
        );
      } else {
        pushNotification('GPS açıldı — Konum otomatik olarak alınıyor...', 'success');
      }
    });

    void (async () => {
      const [cfg, items, records, session, storedTasks, storedTypes, storedStatuses, storedAccess, lastTaskId, storedFiberStds, storedOfdcHeights, storedOfdcShelfTypes, storedOfdcCaps] =
        await Promise.all([
          localStore.getAppConfig(),
          localStore.getAllDropdownItems(),
          localStore.getAllFieldRecords(),
          localStore.getAuthSession(),
          localStore.getTaskDefinitions(),
          localStore.getTaskTypes(),
          localStore.getRecordStatuses(),
          localStore.getUserAccess(),
          localStore.getLastSelectedTaskId(),
          fiberStore.getColorStandards(),
          fiberStore.getOfdcHeightOptions(),
          fiberStore.getOfdcShelfTypes(),
          fiberStore.getOfdcCapacityOptions(),
        ]);
      const cachedCrumb = await localStore.getLatestGoodBreadcrumb(
        cfg.gpsCacheMaxAgeMinutes * 60_000,
      );
      setAppConfig(cfg);
      configRef.current = cfg;
      setDropdownItems(items);
      setSavedRecords(records);
      setAuthSession(session);
      sessionRef.current = session;
      setLastGoodBreadcrumb(cachedCrumb);
      setTasks(storedTasks);
      setTaskTypes(storedTypes);
      setRecordStatuses(storedStatuses);
      setFiberColorStandards(storedFiberStds);
      setOfdcHeightOptions(storedOfdcHeights);
      setOfdcShelfTypes(storedOfdcShelfTypes);
      setOfdcCapacityOptions(storedOfdcCaps);
      setUserAccess(storedAccess);

      let autoLoggedIn = false;
      if (cfg.authEnabled) {
        if (cfg.rememberMe && isAuthSessionValid(session)) {
          autoLoggedIn = true;
        } else if (cfg.rememberMe && session.refreshToken) {
          const refreshRes = await oauthPkceService.refreshAccessToken(
            cfg.authBaseUrl || cfg.apiBaseUrl,
            session.refreshToken,
            session.username,
          );
          if (refreshRes.status === 'OK' && refreshRes.session) {
            await localStore.saveAuthSession(refreshRes.session);
            setAuthSession(refreshRes.session);
            sessionRef.current = refreshRes.session;
            autoLoggedIn = true;
          } else if (refreshRes.status === 'OFFLINE_ERROR') {
            // Device is offline: preserve refresh token and allow offline field capture
            autoLoggedIn = true;
            pushNotification(
              'Çevrimdışı mod: kayıtlar cihazda güvenle saklanacak, bağlantı geldiğinde oturum otomatik yenilenecek.',
              'warning',
            );
          } else {
            // Server explicitly rejected refresh (expired > 16h or revoked by another device)
            await localStore.clearAuthSession();
          }
        }
      } else {
        autoLoggedIn = Boolean(cfg.rememberMe && cfg.testUsername?.trim());
      }
      setIsLoggedIn(autoLoggedIn);
      isLoggedInRef.current = autoLoggedIn;
      setIsHydrated(true);

      // Silent bootstrap refresh on startup when auto-logged in OR after an app update/reinstall
      const currentVer = getAppVersionLabel();
      const prevVer = await AsyncStorage.getItem('siz_last_app_version').catch(() => null);
      const versionChanged = prevVer !== currentVer;
      if (versionChanged) {
        void AsyncStorage.setItem('siz_last_app_version', currentVer).catch(() => {});
      }
      if (autoLoggedIn || versionChanged) {
        void refreshFromOracleApi(true);
      }

      const initialTask =
        storedTasks.find((t) => t.id === lastTaskId) ?? storedTasks[0] ?? null;
      if (initialTask) {
        setDraft((prev) => ({
          ...prev,
          selectedTaskId: initialTask.id,
          dynamicValues:
            Object.keys(prev.dynamicValues).length > 0
              ? prev.dynamicValues
              : buildDefaultDynamicValues(initialTask),
        }));
      }

      // Request missing Location, Camera, and Media Library permissions on first launch
      // (sequentially so Android/iOS system dialogs never collide)
      let locGranted = false;
      let camGranted = false;

      try {
        const locPerm = await Location.getForegroundPermissionsAsync();
        if (locPerm.granted) {
          locGranted = true;
          setHasLocationPermission(true);
          hasLocPermRef.current = true;
          userPausedTrackingRef.current = false;
          await locationService.restartTracking();
        } else {
          locGranted = await requestLocationPermissionAndStart();
        }
      } catch {
        locGranted = false;
      }

      // Cold-start safety net: if permission is granted but Android hasn't delivered a fix after 2.5s, re-kick GNSS
      if (locGranted) {
        setTimeout(() => {
          if (hasLocPermRef.current && !userPausedTrackingRef.current && locationRef.current.latitude == null) {
            void locationService.restartTracking();
          }
        }, 2500);
      }

      try {
        const camPerm = await Camera.getCameraPermissionsAsync();
        if (camPerm.granted) {
          camGranted = true;
        } else {
          const res = await Camera.requestCameraPermissionsAsync();
          camGranted = res.granted;
        }
      } catch {
        camGranted = false;
      }

      try {
        const mediaPerm = await MediaLibrary.getPermissionsAsync(true);
        if (!mediaPerm.granted && mediaPerm.canAskAgain) {
          await MediaLibrary.requestPermissionsAsync(true);
        }
      } catch {
        // Optional: app-local photo storage still works without gallery permission
      }

      if (!locGranted || !camGranted) {
        setStatusBanner(
          'Fotoğraf çekme ve konum takibi için Kamera ve Konum izinleri gereklidir.',
        );
      }

      void telemetryManager.flushCrashLogsImmediately();
    })();

    // Lifecycle-aware GNSS pause/resume + foreground auto-sync
    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        networkService.startMonitoring();
        if (hasLocPermRef.current && !userPausedTrackingRef.current) {
          void locationService.restartTracking();
        }
        void (async () => {
          const cfgNow = configRef.current;
          const staleMs = Math.max(5, cfgNow.syncIntervalMinutes || 15) * 60_000;
          const lastBoot = cfgNow.lastBootstrapSyncMillis ?? 0;
          if (
            isLoggedInRef.current &&
            networkRef.current.isConnected &&
            Date.now() - lastBoot >= staleMs
          ) {
            await refreshFromOracleApi(true);
          }

          const pending = await localStore.getPendingFieldRecords();
          if (pending.length > 0) {
            const elig = evaluateNetworkQuality(networkRef.current, configRef.current);
            if (elig.isEligible) {
              await syncPendingRecordsInternal(false);
            }
          }
          await telemetryManager.flushQueuedTelemetry(networkRef.current);
        })();
      } else if (nextState === 'background') {
        locationService.stopTracking();
      }
    });

    // Gentle periodic bootstrap check while app stays open in foreground (throttled by syncIntervalMinutes)
    const periodicBootstrapTimer = setInterval(() => {
      if (!isLoggedInRef.current || !networkRef.current.isConnected) return;
      const cfgNow = configRef.current;
      const staleMs = Math.max(5, cfgNow.syncIntervalMinutes || 15) * 60_000;
      const lastBoot = cfgNow.lastBootstrapSyncMillis ?? 0;
      if (Date.now() - lastBoot >= staleMs) {
        void refreshFromOracleApi(true);
      }
    }, 5 * 60_000);

    return () => {
      clearInterval(periodicBootstrapTimer);
      unsubLoc();
      unsubNet();
      unsubGpsService();
      appStateSub.remove();
      locationService.stopTracking();
      networkService.stopMonitoring();
    };
  }, [requestLocationPermissionAndStart, syncPendingRecordsInternal]);

  const toggleLocationTracking = useCallback(() => {
    if (locationRef.current.isTracking) {
      userPausedTrackingRef.current = true;
      locationService.stopTracking();
    } else {
      userPausedTrackingRef.current = false;
      void locationService.restartTracking();
    }
  }, []);

  const addCapturedPhoto = useCallback((photo: GeoPhotoRecord) => {
    setCapturedPhotos((prev) => [photo, ...prev]);
    setDraft((prev) => ({
      ...prev,
      photos: [...prev.photos, photo],
      nextPhotoSequence: prev.nextPhotoSequence + 1,
    }));
  }, []);

  const updateDraftPhoto = useCallback((photoGuid: string, newUri: string, fileSizeBytes: number) => {
    setDraft((prev) => {
      const target = prev.photos.find((p) => p.photoGuid === photoGuid);
      if (target && target.uri !== newUri) {
        void deleteLocalPhoto(target.uri);
      }
      return {
        ...prev,
        photos: prev.photos.map((p) =>
          p.photoGuid === photoGuid ? { ...p, uri: newUri, fileSizeBytes: fileSizeBytes || p.fileSizeBytes } : p,
        ),
      };
    });
    void telemetryManager.logAnalytics({
      eventName: 'photo_annotated',
      screenName: 'CAPTURE',
      extras: { photoGuid, fileSizeBytes },
    });
  }, []);

  const removeDraftPhoto = useCallback((photoGuid: string) => {
    setDraft((prev) => {
      const target = prev.photos.find((p) => p.photoGuid === photoGuid);
      const remaining = prev.photos.filter((p) => p.photoGuid !== photoGuid);
      if (target) {
        void telemetryManager.logAnalytics({
          eventName: 'photo_deleted',
          screenName: 'CAPTURE',
          extras: { sequenceNo: target.sequenceNo, remainingPhotos: remaining.length },
        });
        void deleteLocalPhoto(target.uri);
      }
      return { ...prev, photos: remaining };
    });
  }, []);

  const childrenForParent = useCallback(
    (parentId: number | null) =>
      dropdownItems
        .filter((item) => item.parentId === parentId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [dropdownItems],
  );

  const selectDropdownAtLevel = useCallback((levelIndex: number, item: DropdownItem) => {
    setDraft((prev) => {
      const prefix = prev.selectedChain.slice(0, levelIndex);
      const newChain = [...prefix, item];
      const suggestedCost = item.defaultUnitCost ?? null;
      const updatedCostText =
        suggestedCost != null ? (suggestedCost * prev.amount).toFixed(2) : prev.estimatedCostText;
      return {
        ...prev,
        selectedChain: newChain,
        unitCostFromDropdown: suggestedCost ?? prev.unitCostFromDropdown,
        estimatedCostText: updatedCostText,
        costAutoFilledFrom: suggestedCost != null ? item.name : prev.costAutoFilledFrom,
      };
    });
  }, []);

  const clearDropdownFromLevel = useCallback((levelIndex: number) => {
    void telemetryManager.logAnalytics({
      eventName: 'dropdown_cleared',
      screenName: 'CAPTURE',
      extras: { clearedLevel: levelIndex + 1 },
    });
    setDraft((prev) => {
      const kept = prev.selectedChain.slice(0, levelIndex);
      const fallbackItem = [...kept].reverse().find((x) => x.defaultUnitCost != null);
      const fallbackUnitCost = fallbackItem?.defaultUnitCost ?? null;
      const fallbackName = fallbackItem?.name ?? null;
      let updatedCostText = prev.estimatedCostText;
      if (prev.costAutoFilledFrom != null) {
        updatedCostText =
          fallbackUnitCost != null ? (fallbackUnitCost * prev.amount).toFixed(2) : '';
      }
      return {
        ...prev,
        selectedChain: kept,
        unitCostFromDropdown: fallbackUnitCost,
        estimatedCostText: updatedCostText,
        costAutoFilledFrom: prev.costAutoFilledFrom != null ? fallbackName : null,
      };
    });
  }, []);

  const updateNotes = useCallback((notes: string) => {
    setDraft((prev) => ({ ...prev, notes }));
  }, []);

  const updateAmountText = useCallback((value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 4);
    const parsed = Math.min(9999, Math.max(1, parseInt(digits || '1', 10) || 1));
    setDraft((prev) => {
      const newCost =
        prev.unitCostFromDropdown != null && prev.costAutoFilledFrom != null
          ? (prev.unitCostFromDropdown * parsed).toFixed(2)
          : prev.estimatedCostText;
      return { ...prev, amount: parsed, amountText: digits, estimatedCostText: newCost };
    });
  }, []);

  const incrementAmount = useCallback(() => {
    setDraft((prev) => {
      const next = Math.min(9999, prev.amount + 1);
      const newCost =
        prev.unitCostFromDropdown != null && prev.costAutoFilledFrom != null
          ? (prev.unitCostFromDropdown * next).toFixed(2)
          : prev.estimatedCostText;
      return { ...prev, amount: next, amountText: String(next), estimatedCostText: newCost };
    });
  }, []);

  const decrementAmount = useCallback(() => {
    setDraft((prev) => {
      const next = Math.max(1, prev.amount - 1);
      const newCost =
        prev.unitCostFromDropdown != null && prev.costAutoFilledFrom != null
          ? (prev.unitCostFromDropdown * next).toFixed(2)
          : prev.estimatedCostText;
      return { ...prev, amount: next, amountText: String(next), estimatedCostText: newCost };
    });
  }, []);

  const updateEstimatedCost = useCallback((value: string) => {
    const filtered = value.replace(/[^0-9.]/g, '');
    setDraft((prev) => ({ ...prev, estimatedCostText: filtered, costAutoFilledFrom: null }));
  }, []);

  const setManualLocation = useCallback((lat: number, lon: number) => {
    setDraft((prev) => {
      const orig = prev.photos[0];
      const dragMeters =
        orig?.latitude != null && orig.longitude != null
          ? telemetryManager.haversineMeters(orig.latitude, orig.longitude, lat, lon)
          : -1;
      void telemetryManager.logAnalytics({
        eventName: 'gps_pin_adjusted',
        screenName: 'CAPTURE',
        extras: { dragDistanceMeters: Math.round(dragMeters * 10) / 10 },
      });
      return {
        ...prev,
        manualLatitude: lat,
        manualLongitude: lon,
        manualGeometryType: 'POINT',
        manualGeometryWkt: buildPointGeoJson(lon, lat),
      };
    });
  }, []);

  const setManualGeometry = useCallback(
    (
      geometryType: 'POINT' | 'LINESTRING' | 'POLYGON' | 'GEOMETRYCOLLECTION',
      geometryWkt: string | null,
      anchorLat: number,
      anchorLon: number,
    ) => {
      void telemetryManager.logAnalytics({
        eventName: 'geometry_drawn',
        screenName: 'CAPTURE',
        extras: { geometryType },
      });
      setDraft((prev) => ({
        ...prev,
        manualLatitude: anchorLat,
        manualLongitude: anchorLon,
        manualGeometryType: geometryType,
        manualGeometryWkt: geometryWkt ?? buildPointGeoJson(anchorLon, anchorLat),
      }));
    },
    [],
  );

  const clearManualLocation = useCallback(() => {
    setDraft((prev) => ({
      ...prev,
      manualLatitude: null,
      manualLongitude: null,
      manualGeometryType: 'POINT',
      manualGeometryWkt: null,
    }));
  }, []);

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === draft.selectedTaskId) ?? tasks[0] ?? null,
    [tasks, draft.selectedTaskId],
  );

  const selectTask = useCallback(
    (taskId: number) => {
      const chosen = tasks.find((t) => t.id === taskId) ?? null;
      if (!chosen) return;
      void localStore.saveLastSelectedTaskId(chosen.id);
      setDraft((prev) => ({
        ...prev,
        selectedTaskId: chosen.id,
        selectedChain: [],
        dynamicValues: buildDefaultDynamicValues(chosen),
        unitCostFromDropdown: null,
        estimatedCostText: '',
        costAutoFilledFrom: null,
      }));
    },
    [tasks],
  );

  const updateDynamicField = useCallback((fieldCode: string, value: string) => {
    setDraft((prev) => ({
      ...prev,
      dynamicValues: { ...prev.dynamicValues, [fieldCode]: value },
    }));
  }, []);

  const clearDraft = useCallback(() => {
    setDraft(createEmptyDraft(activeTask));
  }, [activeTask]);

  const saveCurrentFieldRecord = useCallback(async () => {
    const d = draft;
    const task = activeTask;
    const minPhotos = task?.minPhotoCount ?? 1;
    const primary = d.photos[0] ?? null;

    if (d.photos.length < minPhotos) {
      setStatusBanner(
        `Bu görev için en az ${minPhotos} fotoğraf gereklidir (mevcut: ${d.photos.length}).`,
      );
      return;
    }

    // Validate visible required dynamic fields for active task
    const dynamicValueItems: DynamicFieldValueItem[] = [];
    if (task) {
      const visibleFields = [...task.fields]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .filter((f) => isFieldVisible(f, task.fields, d.dynamicValues, d.selectedChain));

      for (const f of visibleFields) {
        if (f.fieldType === 'CASCADING_DROPDOWN') {
          if (f.isRequired && d.selectedChain.length === 0) {
            setStatusBanner(`Lütfen "${f.label}" için en az 1. seviye seçimi yapın.`);
            return;
          }
          if (d.selectedChain.length > 0) {
            const deepestItem = d.selectedChain[d.selectedChain.length - 1];
            dynamicValueItems.push({
              fieldId: f.id,
              fieldCode: f.code,
              fieldLabel: f.label,
              fieldType: f.fieldType,
              valueText: d.selectedChain.map((x) => x.name).join(' > '),
              selectedItemId: deepestItem.id,
            });
          }
        } else {
          const rawVal = (d.dynamicValues[f.code] ?? f.defaultValue ?? '').trim();
          if (f.isRequired && rawVal.length === 0) {
            setStatusBanner(`Lütfen zorunlu alanı doldurun: "${f.label}".`);
            return;
          }
          if (rawVal.length > 0) {
            const numVal =
              f.fieldType === 'NUMBER' ? parseFloat(rawVal.replace(',', '.')) : NaN;
            dynamicValueItems.push({
              fieldId: f.id,
              fieldCode: f.code,
              fieldLabel: f.label,
              fieldType: f.fieldType,
              valueText: rawVal,
              valueNum: Number.isFinite(numVal) ? numVal : null,
              valueDate: f.fieldType === 'DATE' ? rawVal : null,
            });
          }
        }
      }
    } else if (d.selectedChain.length === 0) {
      setStatusBanner('Lütfen en az 1. seviye seçimi yapın.');
      return;
    }

    const level1 = d.selectedChain[0] ?? null;
    const deepest = d.selectedChain[d.selectedChain.length - 1] ?? null;
    const loc = locationRef.current;
    const net = networkRef.current;
    const now = Date.now();

    const firstTextSummary = dynamicValueItems.find(
      (v) => v.fieldType !== 'CASCADING_DROPDOWN' && v.valueText,
    )?.valueText;

    const pathLabel =
      d.selectedChain.length > 0
        ? d.selectedChain.map((x) => x.name).join(' > ')
        : task
          ? firstTextSummary
            ? `${task.name} • ${firstTextSummary}`
            : task.name
          : 'Saha Kaydı';

    const pathJson = JSON.stringify(
      d.selectedChain.map((x) => ({
        id: x.id,
        levelNo: x.levelNo,
        code: x.code,
        name: x.name,
      })),
    );

    const photoEntities: FieldPhotoEntity[] = d.photos.map((p, idx) => ({
      photoGuid: p.photoGuid,
      recordGuid: d.recordGuid,
      sequenceNo: p.sequenceNo,
      fileName: p.displayName,
      localUri: p.uri,
      fileSizeBytes: p.fileSizeBytes,
      latitude: p.latitude,
      longitude: p.longitude,
      altitudeMeters: p.altitudeMeters,
      accuracyMeters: p.accuracyMeters,
      locationProvider: p.provider,
      locationSource: p.locationSource,
      locationFixAgeSeconds: p.locationFixAgeSeconds,
      isPrimaryLocation: idx === 0,
      uploadStatus: 'LOCAL_ONLY',
      capturedAtMillis: p.timestampMillis,
    }));

    const hasManual = d.manualLatitude != null && d.manualLongitude != null;
    const parsedCost = parseFloat(d.estimatedCostText);
    const signalDbm = net.transport === 'WIFI' ? net.wifiRssiDbm : net.cellularDbm;
    const signalLevel = net.transport === 'WIFI' ? net.wifiSignalLevel : net.cellularLevel;

    const finalLat = hasManual ? d.manualLatitude : primary?.latitude ?? loc.latitude;
    const finalLon = hasManual ? d.manualLongitude : primary?.longitude ?? loc.longitude;

    const record: FieldRecordEntity = {
      recordGuid: d.recordGuid,
      createdBy: currentUsername,
      taskId: task?.id ?? null,
      taskTypeCode: task?.taskTypeCode ?? null,
      taskName: task?.name ?? null,
      orgUnitId: userAccess.orgUnitId ?? null,
      dynamicValuesJson:
        dynamicValueItems.length > 0 ? JSON.stringify(dynamicValueItems) : null,
      level1ItemId: level1?.id ?? null,
      level2ItemId: d.selectedChain[1]?.id ?? null,
      level3ItemId: d.selectedChain[2]?.id ?? null,
      selectedItemId: deepest?.id ?? null,
      dropdownPathLabel: pathLabel,
      dropdownPathJson: pathJson,
      notes: d.notes.trim(),
      recordStatus: 'ACIK',
      amount: d.amount,
      estimatedCost: Number.isFinite(parsedCost) ? parsedCost : null,
      currencyCode: deepest?.currencyCode || 'USD',
      geometryType: hasManual && d.manualGeometryType ? d.manualGeometryType : 'POINT',
      geometryWkt:
        hasManual && d.manualGeometryWkt
          ? d.manualGeometryWkt
          : buildPointGeoJson(finalLon, finalLat),
      latitude: finalLat,
      longitude: finalLon,
      altitudeMeters: primary?.altitudeMeters ?? loc.altitudeMeters,
      accuracyMeters: primary?.accuracyMeters ?? loc.horizontalAccuracyMeters,
      locationProvider: hasManual ? 'MANUAL_MAP' : primary?.provider ?? loc.provider,
      locationSource: hasManual
        ? 'MANUAL_ADJUSTED'
        : primary?.locationSource ?? (loc.latitude != null ? 'LIVE_GPS' : 'NONE'),
      locationFixAgeSeconds: hasManual ? 0 : primary?.locationFixAgeSeconds ?? 0,
      origLatitude: hasManual ? primary?.latitude ?? loc.latitude : null,
      origLongitude: hasManual ? primary?.longitude ?? loc.longitude : null,
      origAccuracyMeters: hasManual
        ? primary?.accuracyMeters ?? loc.horizontalAccuracyMeters
        : null,
      origLocationProvider: hasManual ? primary?.provider ?? loc.provider : null,
      origLocationSource: hasManual ? primary?.locationSource ?? 'LIVE_GPS' : null,
      usedSatellites: loc.usedSatelliteCount,
      totalSatellites: loc.totalSatelliteCount,
      recoveryLatitude: null,
      recoveryLongitude: null,
      recoveryAccuracyMeters: null,
      recoveryCapturedAtMillis: null,
      networkTransport: CONNECTION_TRANSPORT_LABELS[net.transport],
      networkQualityLabel: net.cellularQualityLabel,
      cellularType: net.cellularNetworkType,
      signalDbm,
      signalLevel,
      downstreamKbps: net.downstreamBandwidthKbps,
      upstreamKbps: net.upstreamBandwidthKbps,
      capturedAtMillis: now,
      syncStatus: 'PENDING',
      syncError: null,
      photos: photoEntities,
    };

    try {
      const formDurationMs = Math.max(0, now - d.startedAtMillis);
      await localStore.saveFieldRecord(record);
      const all = await localStore.getAllFieldRecords();
      setSavedRecords(all);
      setDraft(createEmptyDraft(task));

      void telemetryManager.logAnalytics({
        eventName: 'record_saved',
        screenName: 'CAPTURE',
        durationMs: formDurationMs,
        extras: {
          photoCount: record.photos.length,
          dropdownDepth: d.selectedChain.length,
          amount: record.amount,
          locationSource: record.locationSource,
          accuracyMeters: record.accuracyMeters ?? -1,
        },
      });

      const elig = evaluateNetworkQuality(networkRef.current, configRef.current);
      if (elig.isEligible) {
        await syncPendingRecordsInternal(false);
      } else {
        setStatusBanner(
          `Yerel olarak kaydedildi (${record.photos.length} fotoğraf). Senkronizasyon kuyruğunda: ${elig.reason}`,
        );
      }
    } catch (err: any) {
      setStatusBanner(`Kayıt kaydedilemedi: ${err?.message ?? 'Yerel veritabanı hatası'}`);
    }
  }, [draft, activeTask, currentUsername, userAccess.orgUnitId, syncPendingRecordsInternal]);

  // Unified deduplicated list of local + nearby DB records with ownership + admin scope flags
  const unifiedRecords = useMemo<UnifiedMapRecord[]>(() => {
    const me = currentUsername.toUpperCase();
    const canAdminDeleteOrg = (orgUnitId: number | null) =>
      userAccess.canDeleteAnyInScope &&
      (orgUnitId == null ||
        userAccess.allowedOrgUnitIds.length === 0 ||
        userAccess.allowedOrgUnitIds.includes(orgUnitId));

    const canViewOtherRecord = (orgUnitId: number | null, taskId: number | null) => {
      if (!userAccess.canViewAllInScope) return false;
      const isGenel = (userAccess.orgUnitScopeType || '').toUpperCase() === 'GENEL';
      const effectiveAllowedOrgs =
        userAccess.allowedOrgUnitIds.length > 0
          ? userAccess.allowedOrgUnitIds
          : userAccess.orgUnitId != null
            ? [userAccess.orgUnitId]
            : [];
      if (!isGenel) {
        if (orgUnitId == null) return false;
        if (effectiveAllowedOrgs.length > 0 && !effectiveAllowedOrgs.includes(orgUnitId)) {
          return false;
        }
      }
      if (
        userAccess.allowedViewTaskIds.length > 0 &&
        taskId != null &&
        !userAccess.allowedViewTaskIds.includes(taskId)
      ) {
        return false;
      }
      return true;
    };

    const out: UnifiedMapRecord[] = [];
    const seen = new Set<string>();

    // 1. Local records (enforce active user's role/org/task visibility & keep other users' unsynced records private)
    for (const loc of savedRecords) {
      const remoteMatch = remoteRecords.find((r) => r.recordGuid === loc.recordGuid);
      const owner = remoteMatch?.username || loc.createdBy || 'TEST_USER';
      const isMine = owner.toUpperCase() === me;
      const recOrgId = remoteMatch?.orgUnitId ?? loc.orgUnitId;

      if (!isMine) {
        // Never leak another user's unsynced local records on a shared device
        if (loc.syncStatus !== 'SYNCED') continue;
        // Enforce role/org/task visibility (e.g. saha.gizli has canViewAllInScope = false)
        if (!canViewOtherRecord(recOrgId, loc.taskId)) continue;
      }

      seen.add(loc.recordGuid);
      const canDelete = isMine || canAdminDeleteOrg(recOrgId);
      const origin: UnifiedMapRecord['origin'] =
        loc.syncStatus === 'SYNCED'
          ? isMine
            ? 'DB_OWN'
            : 'DB_OTHER'
          : loc.syncStatus === 'FAILED'
            ? 'LOCAL_FAILED'
            : 'LOCAL_PENDING';

      out.push({
        recordGuid: loc.recordGuid,
        origin,
        createdBy: owner,
        canDelete,
        taskId: loc.taskId,
        taskTypeCode: loc.taskTypeCode,
        taskName: loc.taskName,
        dynamicValuesJson: loc.dynamicValuesJson,
        dropdownPathLabel: loc.dropdownPathLabel,
        notes: loc.notes,
        amount: loc.amount,
        estimatedCost: loc.estimatedCost,
        currencyCode: loc.currencyCode,
        geometryType: loc.geometryType || 'POINT',
        geometryWkt: loc.geometryWkt ?? buildPointGeoJson(loc.longitude, loc.latitude),
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracyMeters: loc.accuracyMeters,
        locationSource: loc.locationSource,
        origLatitude: loc.origLatitude,
        origLongitude: loc.origLongitude,
        origAccuracyMeters: loc.origAccuracyMeters,
        recoveryLatitude: loc.recoveryLatitude,
        recoveryLongitude: loc.recoveryLongitude,
        recoveryAccuracyMeters: loc.recoveryAccuracyMeters,
        capturedAtMillis: loc.capturedAtMillis,
        syncStatus: loc.syncStatus,
        recordStatus: remoteMatch?.recordStatus || loc.recordStatus || 'ACIK',
        syncError: loc.syncError,
        photoCount: Math.max(loc.photos.length, remoteMatch?.photoCount ?? 0),
        photos:
          loc.photos.length > 0
            ? loc.photos
            : (downloadedRemotePhotos[loc.recordGuid] ?? []),
        distanceMeters: remoteMatch?.distanceMeters ?? null,
        localRecord: loc,
      });
    }

    // 2. Remote DB records not already in local SQLite (defense-in-depth scope check)
    for (const rem of remoteRecords) {
      if (seen.has(rem.recordGuid)) continue;
      const isMine = rem.username.toUpperCase() === me;
      if (!isMine && !canViewOtherRecord(rem.orgUnitId, rem.taskId)) continue;
      seen.add(rem.recordGuid);
      const canDelete = isMine || canAdminDeleteOrg(rem.orgUnitId);
      const cachedPhotos = downloadedRemotePhotos[rem.recordGuid] ?? [];
      out.push({
        recordGuid: rem.recordGuid,
        origin: isMine ? 'DB_OWN' : 'DB_OTHER',
        createdBy: rem.username,
        canDelete,
        taskId: rem.taskId,
        taskTypeCode: rem.taskTypeCode,
        taskName: rem.taskName,
        dynamicValuesJson: rem.dynamicValuesJson,
        dropdownPathLabel: rem.dropdownPathLabel,
        notes: rem.notes,
        amount: rem.amount,
        estimatedCost: rem.estimatedCost,
        currencyCode: rem.currencyCode,
        geometryType: rem.geometryType || 'POINT',
        geometryWkt: rem.geometryWkt ?? buildPointGeoJson(rem.longitude, rem.latitude),
        latitude: rem.latitude,
        longitude: rem.longitude,
        accuracyMeters: rem.accuracyMeters,
        locationSource: rem.locationSource,
        origLatitude: null,
        origLongitude: null,
        origAccuracyMeters: null,
        recoveryLatitude: rem.recoveryLatitude,
        recoveryLongitude: rem.recoveryLongitude,
        recoveryAccuracyMeters: rem.recoveryAccuracyMeters,
        capturedAtMillis: rem.capturedAtMillis,
        syncStatus: 'SYNCED',
        recordStatus: rem.recordStatus || 'ACIK',
        syncError: null,
        photoCount: Math.max(rem.photoCount, cachedPhotos.length),
        photos: cachedPhotos,
        distanceMeters: rem.distanceMeters,
      });
    }

    return out.sort((a, b) => b.capturedAtMillis - a.capturedAtMillis);
  }, [
    savedRecords,
    remoteRecords,
    downloadedRemotePhotos,
    currentUsername,
    userAccess.orgUnitId,
    userAccess.orgUnitScopeType,
    userAccess.canViewAllInScope,
    userAccess.canDeleteAnyInScope,
    userAccess.allowedOrgUnitIds,
    userAccess.allowedViewTaskIds,
  ]);

  const loadRemotePhotosForRecord = useCallback(
    async (recordGuid: string): Promise<FieldPhotoEntity[]> => {
      const cfg = configRef.current;
      const session = sessionRef.current;
      const activeUser = session.username || cfg.testUsername?.trim() || 'TEST_USER';

      setLoadingPhotosRecordGuid(recordGuid);
      try {
        const metas = await apiClient.fetchRecordPhotosMeta(
          cfg.apiBaseUrl,
          session.accessToken,
          activeUser,
          recordGuid,
          cfg.httpReadTimeoutMs,
        );

        const downloadable = metas.filter((m) => Boolean(m.remoteFileUrl));
        if (downloadable.length === 0) {
          pushNotification(
            'Bu kayda ait fotoğraflar henüz dosya sunucusuna yüklenmemiş.',
            'warning',
          );
          return [];
        }

        const loaded: FieldPhotoEntity[] = [];
        for (const meta of downloadable) {
          try {
            const localUri = await apiClient.downloadPhotoToCache(
              cfg.apiBaseUrl,
              session.accessToken,
              activeUser,
              meta.photoGuid,
              meta.fileName,
            );
            loaded.push({
              photoGuid: meta.photoGuid,
              recordGuid: meta.recordGuid,
              sequenceNo: meta.sequenceNo,
              fileName: meta.fileName,
              localUri,
              fileSizeBytes: meta.fileSizeBytes,
              latitude: null,
              longitude: null,
              altitudeMeters: null,
              accuracyMeters: null,
              locationProvider: null,
              locationSource: 'NONE',
              locationFixAgeSeconds: null,
              isPrimaryLocation: meta.sequenceNo === 1,
              uploadStatus: meta.uploadStatus || 'UPLOADED',
              capturedAtMillis: meta.capturedAtMillis,
            });
          } catch {
            // Skip individual missing file while still showing available photos
          }
        }

        if (loaded.length > 0) {
          setDownloadedRemotePhotos((prev) => ({ ...prev, [recordGuid]: loaded }));
          pushNotification(`${loaded.length} fotoğraf indirildi ve önbelleğe alındı.`, 'success');
        } else {
          pushNotification('Fotoğraflar sunucudan indirilemedi.', 'error');
        }
        return loaded;
      } catch (err: any) {
        pushNotification(
          formatFriendlyError(err, 'Kayıt fotoğrafları sunucudan alınamadı.'),
          'error',
        );
        return [];
      } finally {
        setLoadingPhotosRecordGuid((curr) => (curr === recordGuid ? null : curr));
      }
    },
    [pushNotification],
  );

  const deleteSavedRecord = useCallback(async (record: FieldRecordEntity) => {
    setIsBusy(true);
    try {
      if (record.syncStatus === 'SYNCED') {
        const cfg = configRef.current;
        const activeUser = sessionRef.current.username || cfg.testUsername?.trim() || 'TEST_USER';
        const res = await apiClient.deleteRecord(
          cfg.apiBaseUrl,
          sessionRef.current.accessToken,
          record.recordGuid,
          cfg.httpReadTimeoutMs,
          activeUser,
        );
        if (res.forbidden) {
          setStatusBanner(res.error || 'Bu kaydı yalnızca oluşturan kullanıcı silebilir.');
          return;
        }
      }
      for (const p of record.photos) {
        await deleteLocalPhoto(p.localUri);
      }
      await localStore.deleteFieldRecord(record.recordGuid);
      const all = await localStore.getAllFieldRecords();
      setSavedRecords(all);
      setRemoteRecords((prev) => prev.filter((r) => r.recordGuid !== record.recordGuid));
      setStatusBanner(
        record.syncStatus === 'SYNCED'
          ? 'Kayıt cihazdan ve Oracle sunucusundan silindi.'
          : 'Kayıt cihazdan silindi.',
      );
      void telemetryManager.logAnalytics({
        eventName: 'field_record_deleted',
        screenName: 'CAPTURE',
        extras: { recordGuid: record.recordGuid, syncStatus: record.syncStatus },
      });
    } finally {
      setIsBusy(false);
    }
  }, []);

  const deleteUnifiedRecord = useCallback(
    async (record: UnifiedMapRecord) => {
      if (!record.canDelete) {
        setStatusBanner('Bu kaydı yalnızca oluşturan kullanıcı silebilir.');
        return;
      }
      if (record.localRecord) {
        await deleteSavedRecord(record.localRecord);
        return;
      }
      // Remote-only record owned by current user
      setIsBusy(true);
      try {
        const cfg = configRef.current;
        const activeUser = sessionRef.current.username || cfg.testUsername?.trim() || 'TEST_USER';
        const res = await apiClient.deleteRecord(
          cfg.apiBaseUrl,
          sessionRef.current.accessToken,
          record.recordGuid,
          cfg.httpReadTimeoutMs,
          activeUser,
        );
        if (res.forbidden) {
          setStatusBanner(res.error || 'Bu kaydı yalnızca oluşturan kullanıcı silebilir.');
          return;
        }
        if (res.ok) {
          setRemoteRecords((prev) => prev.filter((r) => r.recordGuid !== record.recordGuid));
          setStatusBanner('Kayıt Oracle sunucusundan silindi.');
        } else {
          setStatusBanner('Sunucudan silme işlemi başarısız oldu.');
        }
      } finally {
        setIsBusy(false);
      }
    },
    [deleteSavedRecord],
  );

  const updateUnifiedRecordStatus = useCallback(
    async (record: UnifiedMapRecord, nextStatus: string) => {
      if (!userAccess.canChangeRecordStatus) {
        pushNotification('Kayıt durumunu değiştirme yetkiniz yok.', 'warning');
        return;
      }
      const clean = nextStatus.trim().toUpperCase();
      setIsBusy(true);
      try {
        if (record.syncStatus === 'SYNCED') {
          const cfg = configRef.current;
          const activeUser = sessionRef.current.username || cfg.testUsername?.trim() || 'TEST_USER';
          const res = await apiClient.updateRecordStatus(
            cfg.apiBaseUrl,
            sessionRef.current.accessToken,
            record.recordGuid,
            clean,
            cfg.httpReadTimeoutMs,
            activeUser,
          );
          if (!res.ok) {
            pushNotification(res.error || 'Kayıt durumu sunucuda güncellenemedi.', 'error');
            return;
          }
        }
        if (record.localRecord) {
          await localStore.updateLocalRecordBusinessStatus(record.recordGuid, clean);
          const all = await localStore.getAllFieldRecords();
          setSavedRecords(all);
        }
        setRemoteRecords((prev) =>
          prev.map((r) => (r.recordGuid === record.recordGuid ? { ...r, recordStatus: clean } : r)),
        );
        const label = recordStatuses.find((s) => s.code === clean)?.name || clean;
        void telemetryManager.logAnalytics({
          eventName: 'record_status_updated',
          screenName: 'CAPTURE',
          extras: {
            recordGuid: record.recordGuid,
            fromStatus: record.recordStatus || 'ACIK',
            toStatus: clean,
            syncStatus: record.syncStatus,
          },
        });
        pushNotification(`Kayıt durumu "${label}" olarak güncellendi.`, 'success');
      } finally {
        setIsBusy(false);
      }
    },
    [userAccess.canChangeRecordStatus, recordStatuses, pushNotification],
  );

  const ensureFreshAccessToken = useCallback(
    async (
      forceRefresh: boolean = false,
    ): Promise<{ token: string | null; expired: boolean; offline: boolean }> => {
      const cfg = configRef.current;
      let activeSession = sessionRef.current;
      if (!cfg.authEnabled) {
        return { token: activeSession.accessToken, expired: false, offline: false };
      }
      if (!forceRefresh && isAuthSessionValid(activeSession)) {
        return { token: activeSession.accessToken, expired: false, offline: false };
      }
      if (activeSession.refreshToken) {
        const refreshRes = await oauthPkceService.refreshAccessToken(
          cfg.authBaseUrl || cfg.apiBaseUrl,
          activeSession.refreshToken,
          activeSession.username,
        );
        if (refreshRes.status === 'OK' && refreshRes.session) {
          activeSession = refreshRes.session;
          sessionRef.current = refreshRes.session;
          setAuthSession(refreshRes.session);
          await localStore.saveAuthSession(refreshRes.session);
          return { token: refreshRes.session.accessToken, expired: false, offline: false };
        }
        if (refreshRes.status === 'OFFLINE_ERROR') {
          return { token: activeSession.accessToken, expired: false, offline: true };
        }
      }
      return { token: null, expired: true, offline: false };
    },
    [],
  );

  const refreshFromOracleApi = useCallback(
    async (silent: boolean = false) => {
      if (!silent) {
        setIsBusy(true);
        setActiveProgressText('Ayarlar ve görev tanımları çekiliyor...');
      }
      try {
        const cfg = configRef.current;
        const activeUser = sessionRef.current.username || cfg.testUsername?.trim() || 'TEST_USER';
        const authRes = await ensureFreshAccessToken(false);
        if (cfg.authEnabled && authRes.expired) {
          if (!silent) {
            pushNotification(
              'Oturum süreniz doldu veya başka bir cihazdan giriş yapıldı. Lütfen çıkış yapıp tekrar giriş yapın.',
              'warning',
            );
          }
          return;
        }
        let payload;
        try {
          payload = await apiClient.fetchBootstrap(
            cfg.apiBaseUrl,
            authRes.token,
            activeUser,
            cfg.httpReadTimeoutMs,
          );
        } catch (firstErr: any) {
          if (cfg.authEnabled && String(firstErr?.message || '').includes('401')) {
            const retryAuth = await ensureFreshAccessToken(true);
            if (!retryAuth.expired && retryAuth.token) {
              payload = await apiClient.fetchBootstrap(
                cfg.apiBaseUrl,
                retryAuth.token,
                activeUser,
                cfg.httpReadTimeoutMs,
              );
            } else {
              throw firstErr;
            }
          } else {
            throw firstErr;
          }
        }
        const merged: AppConfig = {
          ...payload.config,
          authEnabled: BUILD_ENFORCES_AUTH ? true : payload.config.authEnabled,
          themeMode: cfg.themeMode,
          colorScheme: cfg.colorScheme,
          testUsername: cfg.testUsername,
          rememberMe: cfg.rememberMe,
          lastBootstrapSyncMillis: Date.now(),
        };
        await localStore.replaceDropdownItems(payload.dropdownItems);
        await localStore.saveAppConfig(merged);
        if (payload.tasks.length > 0) {
          await localStore.saveTaskDefinitions(payload.tasks);
          setTasks(payload.tasks);
        }
        if (payload.taskTypes.length > 0) {
          await localStore.saveTaskTypes(payload.taskTypes);
          setTaskTypes(payload.taskTypes);
        }
        if (payload.recordStatuses.length > 0) {
          await localStore.saveRecordStatuses(payload.recordStatuses);
          setRecordStatuses(payload.recordStatuses);
        }
        if (payload.fiberColorStandards && payload.fiberColorStandards.length > 0) {
          await fiberStore.saveColorStandards(payload.fiberColorStandards);
          setFiberColorStandards(payload.fiberColorStandards);
        }
        if (payload.ofdcHeightOptions && payload.ofdcHeightOptions.length > 0) {
          await fiberStore.saveOfdcHeightOptions(payload.ofdcHeightOptions);
          setOfdcHeightOptions(payload.ofdcHeightOptions);
        }
        if (payload.ofdcShelfTypes && payload.ofdcShelfTypes.length > 0) {
          await fiberStore.saveOfdcShelfTypes(payload.ofdcShelfTypes);
          setOfdcShelfTypes(payload.ofdcShelfTypes);
        }
        if (payload.ofdcCapacityOptions && payload.ofdcCapacityOptions.length > 0) {
          await fiberStore.saveOfdcCapacityOptions(payload.ofdcCapacityOptions);
          setOfdcCapacityOptions(payload.ofdcCapacityOptions);
        }
        if (payload.userAccess) {
          await localStore.saveUserAccess(payload.userAccess);
          setUserAccess((prev) => {
            if (
              prev.username.toUpperCase() !== payload.userAccess!.username.toUpperCase() ||
              prev.roleCode !== payload.userAccess!.roleCode ||
              prev.orgUnitId !== payload.userAccess!.orgUnitId
            ) {
              setRemoteRecords([]);
            }
            return payload.userAccess!;
          });
        }
        if (!silent) {
          // On manual refresh or user switch, clear cached remote records so map/list reflect latest scope
          setRemoteRecords([]);
        }
        const items = await localStore.getAllDropdownItems();
        setDropdownItems(items);
        configRef.current = merged;
        setAppConfig(merged);

        // App version compatibility check after login / config update
        const minVer = merged.appMinRequiredVersion?.trim() || '1.0.0';
        if (compareSemVer(installedAppVersion, minVer) < 0) {
          const alertKey = `${installedAppVersion}->${minVer}`;
          pushNotification(
            `Güncelleme gerekli: Mevcut v${installedAppVersion}, minimum v${minVer}.`,
            'warning',
          );
          if (!merged.appForceUpdate && lastVersionAlertRef.current !== alertKey) {
            lastVersionAlertRef.current = alertKey;
            const buttons: any[] = [{ text: 'Daha Sonra', style: 'cancel' }];
            if (merged.appUpdateUrl?.trim()) {
              buttons.push({
                text: 'Güncelle',
                onPress: () => void Linking.openURL(merged.appUpdateUrl.trim()),
              });
            }
            Alert.alert(
              'Uygulama Güncellemesi Gerekli',
              `${merged.appUpdateMessage}\n\nYüklü Sürüm: v${installedAppVersion}\nGerekli Sürüm: v${minVer}`,
              buttons,
            );
          }
        }
        if (!silent) {
          pushNotification(
            `Sunucudan ${payload.dropdownItems.length} liste öğesi, ${payload.tasks.length} görev ve ayarlar güncellendi.`,
            'success',
          );
        }
      } catch (err: any) {
        if (!silent) {
          pushNotification(
            `${formatFriendlyError(err, 'Sunucuya ulaşılamadı.')} Yerel önbellek kullanılıyor.`,
            'error',
          );
        }
      } finally {
        if (!silent) {
          setIsBusy(false);
          setActiveProgressText(null);
        }
      }
    },
    [pushNotification],
  );

  const syncPendingRecords = useCallback(
    async (force: boolean = false) => {
      setIsBusy(true);
      try {
        await syncPendingRecordsInternal(force);
      } finally {
        setIsBusy(false);
      }
    },
    [syncPendingRecordsInternal],
  );

  const runPhotoRetentionCleanupNow = useCallback(async () => {
    const days = configRef.current.photoRetentionDays;
    const cutoff = Date.now() - days * 24 * 3600_000;
    const expired = await localStore.getExpiredSyncedPhotos(cutoff);
    let deleted = 0;
    for (const p of expired) {
      if (await deleteLocalPhoto(p.localUri)) {
        deleted++;
      }
      await localStore.markPhotoLocalFileDeleted(p.photoGuid);
    }
    setStatusBanner(
      `Temizlik tamamlandı: ${deleted} eski yerel fotoğraf silindi (saklama süresi: ${days} gün).`,
    );
  }, []);

  const updateConfig = useCallback((transform: (prev: AppConfig) => AppConfig) => {
    setAppConfig((prev) => {
      const next = transform(prev);
      const updated = BUILD_ENFORCES_AUTH ? { ...next, authEnabled: true } : next;
      configRef.current = updated;
      void localStore.saveAppConfig(updated);
      return updated;
    });
  }, []);

  const loginAsTestUser = useCallback(
    async (rawUsername: string, rememberMe: boolean, apiBaseUrl?: string) => {
      if (BUILD_ENFORCES_AUTH || configRef.current.authEnabled) {
        pushNotification(
          'Kurumsal kimlik doğrulama aktif; şifresiz test girişi kapalıdır.',
          'warning',
        );
        return;
      }
      const nextUser = rawUsername.trim() || 'TEST_USER';
      const updated: AppConfig = {
        ...configRef.current,
        testUsername: nextUser,
        rememberMe,
        ...(apiBaseUrl && apiBaseUrl.trim() ? { apiBaseUrl: apiBaseUrl.trim() } : {}),
      };
      configRef.current = updated;
      setAppConfig(updated);
      await localStore.saveAppConfig(updated);
      setRemoteRecords([]);
      setIsLoggedIn(true);
      await refreshFromOracleApi();
    },
    [refreshFromOracleApi],
  );

  const loginWithOAuthPkce = useCallback(
    async (rememberMe: boolean, apiBaseUrl?: string) => {
      setIsBusy(true);
      try {
        const effectiveBaseUrl =
          apiBaseUrl && apiBaseUrl.trim() ? apiBaseUrl.trim() : configRef.current.apiBaseUrl;
        const updatedCfg: AppConfig = {
          ...configRef.current,
          rememberMe,
          apiBaseUrl: effectiveBaseUrl,
        };
        configRef.current = updatedCfg;
        setAppConfig(updatedCfg);
        await localStore.saveAppConfig(updatedCfg);

        const effectiveAuthUrl = configRef.current.authBaseUrl || effectiveBaseUrl;
        const res = await oauthPkceService.loginWithPkce(effectiveAuthUrl, getDeviceIdLabel());
        if (!res.ok || !res.session) {
          if (!res.cancelled) {
            pushNotification(
              res.error || 'Kurumsal giriş tamamlanamadı.',
              'error',
            );
          }
          return;
        }

        await localStore.saveAuthSession(res.session);
        sessionRef.current = res.session;
        setAuthSession(res.session);
        setRemoteRecords([]);
        setIsLoggedIn(true);
        pushNotification(
          `${res.session.username || 'Kullanıcı'} olarak güvenli oturum açıldı.`,
          'success',
        );
        await refreshFromOracleApi();
      } catch (err: any) {
        pushNotification(
          `Kurumsal giriş hatası: ${formatFriendlyError(err, 'Giriş sunucusuna bağlanılamadı.')}`,
          'error',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [pushNotification, refreshFromOracleApi],
  );

  const startLdapLogin = useCallback(async (username: string, password: string) => {
    setIsBusy(true);
    try {
      const cfg = configRef.current;
      const otp = await apiClient.startLdapLogin(
        cfg.apiBaseUrl,
        username,
        password,
        cfg.httpReadTimeoutMs,
      );
      setPendingOtp(otp);
      const hint = otp.debugOtpCode ? ` [Test Kodu: ${otp.debugOtpCode}]` : '';
      setStatusBanner(`SMS doğrulama kodu ${otp.maskedPhone} numarasına gönderildi.${hint}`);
    } catch (err: any) {
      pushNotification(
        `LDAP girişi başarısız: ${formatFriendlyError(err, 'Kullanıcı adı veya şifre doğrulanamadı.')}`,
        'error',
      );
    } finally {
      setIsBusy(false);
    }
  }, []);

  const verifySmsOtp = useCallback(
    async (username: string, code: string) => {
      if (!pendingOtp) return;
      setIsBusy(true);
      try {
        const cfg = configRef.current;
        const verified = await apiClient.verifySmsOtp(
          cfg.apiBaseUrl,
          pendingOtp.otpId,
          username,
          code,
          cfg.httpReadTimeoutMs,
        );
        const session: AuthSessionState = {
          isAuthenticated: true,
          username: verified.username,
          accessToken: verified.accessToken,
          sessionGuid: verified.sessionGuid,
          expiresAtMillis: verified.expiresAtMillis,
        };
        await localStore.saveAuthSession(session);
        setAuthSession(session);
        setPendingOtp(null);
        setIsLoggedIn(true);
        setStatusBanner(
          `${verified.username} olarak giriş yapıldı (${cfg.authSessionValidityHours} saat geçerli).`,
        );
      } catch (err: any) {
        pushNotification(
          `SMS doğrulama başarısız: ${formatFriendlyError(err, 'Kod doğrulanamadı.')}`,
          'error',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [pendingOtp],
  );

  const logout = useCallback(async () => {
    // Best-effort server-side OpenIddict token & IT_AUTH_SESSION revocation
    if (sessionRef.current.accessToken) {
      await oauthPkceService.revokeSessionOnServer(
        configRef.current.authBaseUrl || configRef.current.apiBaseUrl,
        sessionRef.current.accessToken,
      );
    }
    await localStore.clearAuthSession();
    setAuthSession({
      isAuthenticated: false,
      username: null,
      accessToken: null,
      refreshToken: null,
      sessionGuid: null,
      expiresAtMillis: null,
    });
    const updated: AppConfig = {
      ...configRef.current,
      authEnabled: BUILD_ENFORCES_AUTH ? true : configRef.current.authEnabled,
      rememberMe: false,
    };
    configRef.current = updated;
    setAppConfig(updated);
    await localStore.saveAppConfig(updated);
    setPendingOtp(null);
    setRemoteRecords([]);
    setUserAccess({
      username: '',
      roleCode: 'GUEST',
      roleName: 'Oturum Kapalı',
      orgUnitId: -1,
      orgUnitScopeType: 'MUDURLUK',
      orgUnitName: '-',
      canViewAllInScope: false,
      canDeleteAnyInScope: false,
      allowedOrgUnitIds: [],
      allowedViewTaskIds: [],
    });
    setIsLoggedIn(false);
    setStatusBanner('Oturum kapatıldı.');
  }, []);

  const isUpdateRequired = useMemo(
    () => compareSemVer(installedAppVersion, appConfig.appMinRequiredVersion || '1.0.0') < 0,
    [installedAppVersion, appConfig.appMinRequiredVersion],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      locationState,
      networkState,
      dropdownItems,
      taskTypes,
      tasks,
      recordStatuses,
      fiberColorStandards,
      ofdcHeightOptions,
      ofdcShelfTypes,
      ofdcCapacityOptions,
      fiberSyncTick,
      activeTask,
      userAccess,
      appConfig,
      isUpdateRequired,
      installedAppVersion,
      draft,
      savedRecords,
      remoteRecords,
      unifiedRecords,
      currentUsername,
      isLoadingNearby,
      capturedPhotos,
      authSession,
      pendingOtp,
      isBusy,
      activeProgressText,
      statusBanner,
      notifications,
      lastGoodBreadcrumb,
      hasLocationPermission,
      clearStatusBanner,
      clearNotifications,
      showStatusMessage,
      requestLocationPermissionAndStart,
      toggleLocationTracking,
      selectTask,
      updateDynamicField,
      addCapturedPhoto,
      updateDraftPhoto,
      removeDraftPhoto,
      childrenForParent,
      selectDropdownAtLevel,
      clearDropdownFromLevel,
      updateNotes,
      updateAmountText,
      incrementAmount,
      decrementAmount,
      updateEstimatedCost,
      setManualLocation,
      setManualGeometry,
      clearManualLocation,
      clearDraft,
      saveCurrentFieldRecord,
      deleteSavedRecord,
      deleteUnifiedRecord,
      updateUnifiedRecordStatus,
      loadRemotePhotosForRecord,
      loadingPhotosRecordGuid,
      refreshNearbyRecords,
      refreshFromOracleApi,
      syncPendingRecords,
      runPhotoRetentionCleanupNow,
      updateConfig,
      isLoggedIn,
      isHydrated,
      ensureFreshAccessToken,
      loginAsTestUser,
      loginWithOAuthPkce,
      startLdapLogin,
      verifySmsOtp,
      logout,
    }),
    [
      locationState,
      networkState,
      dropdownItems,
      taskTypes,
      tasks,
      recordStatuses,
      fiberColorStandards,
      ofdcHeightOptions,
      ofdcShelfTypes,
      ofdcCapacityOptions,
      fiberSyncTick,
      activeTask,
      userAccess,
      appConfig,
      isUpdateRequired,
      installedAppVersion,
      draft,
      savedRecords,
      remoteRecords,
      unifiedRecords,
      currentUsername,
      isLoadingNearby,
      capturedPhotos,
      authSession,
      pendingOtp,
      isBusy,
      activeProgressText,
      statusBanner,
      notifications,
      lastGoodBreadcrumb,
      hasLocationPermission,
      clearStatusBanner,
      clearNotifications,
      showStatusMessage,
      requestLocationPermissionAndStart,
      toggleLocationTracking,
      selectTask,
      updateDynamicField,
      addCapturedPhoto,
      updateDraftPhoto,
      removeDraftPhoto,
      childrenForParent,
      selectDropdownAtLevel,
      clearDropdownFromLevel,
      updateNotes,
      updateAmountText,
      incrementAmount,
      decrementAmount,
      updateEstimatedCost,
      setManualLocation,
      setManualGeometry,
      clearManualLocation,
      clearDraft,
      saveCurrentFieldRecord,
      deleteSavedRecord,
      deleteUnifiedRecord,
      updateUnifiedRecordStatus,
      loadRemotePhotosForRecord,
      loadingPhotosRecordGuid,
      refreshNearbyRecords,
      refreshFromOracleApi,
      syncPendingRecords,
      runPhotoRetentionCleanupNow,
      updateConfig,
      isLoggedIn,
      isHydrated,
      ensureFreshAccessToken,
      loginAsTestUser,
      loginWithOAuthPkce,
      startLdapLogin,
      verifySmsOtp,
      logout,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
