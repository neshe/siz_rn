import { MaterialIcons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { apiClient } from '../api/infoTrackApiClient';
import { CameraCaptureModal } from '../components/CameraCaptureModal';
import { CaptureLocationMap } from '../components/CaptureLocationMap';
import { ActionButton, PillBadge } from '../components/CommonUI';
import { PhotoAnnotatorModal } from '../components/PhotoAnnotatorModal';
import {
  FiberSchematicView,
  OdfCabinetSvgView,
} from '../components/FiberSchematicView';
import {
  FIBER_ROW_GAP,
  FIBER_ROW_HEIGHT,
  FloatingCassetteTrayModal,
  SpliceLinesBridge,
} from '../components/FiberSpliceVisuals';
import { useApp } from '../context/AppContext';
import { fiberStore } from '../data/fiberStore';
import { deleteLocalPhoto } from '../services/geoPhotoService';
import { telemetryManager } from '../telemetry/telemetryManager';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';
import {
  buildPointGeoJson,
  FieldPhotoEntity,
  GeoPhotoRecord,
  TaskType,
  UnifiedMapRecord,
} from '../types/field';
import { ROTA_ERR, withErrorCode } from '../utils/errorCodes';
import { formatFriendlyError } from '../utils/friendlyError';
import {
  resolveDeviceAnchorLocation,
  validateManualLocationDistance,
} from '../utils/locationGuard';
import {
  buildShapeGeoJson,
  computeGeometryMetrics,
  LatLonPoint,
} from '../utils/geometryUtils';

const TRAY_BG_IMAGE = require('../../assets/fiber-splice-tray-bg.jpg');
import {
  endpointKey,
  FiberCable,
  FiberCableDirection,
  FiberCassette,
  FiberColorCode,
  FiberConnection,
  FiberConnType,
  FiberEnclosureBundle,
  FiberEnclosureType,
  FiberEndpointKind,
  FiberEndpointRef,
  FiberMidspanSide,
  FiberOdfBlock,
  FiberParkStatus,
  FiberSplitter,
  FiberSplitterTech,
  OfdcShelfTypeCode,
  parseSplitterLegs,
  resolveFiberColor,
} from '../types/fiber';

type WorkspaceTab = 'SETUP' | 'SPLICE' | 'MATRIX' | 'DIAGRAM';
type FiberStatusFilter = 'ALL' | 'FREE' | 'CONNECTED' | 'PARKED';
type MapLocationMode = 'NONE' | 'CREATE' | 'RELOCATE';

interface RailGroup {
  id: string;
  label: string;
  sublabel: string;
  kind: FiberEndpointKind;
  refId: string;
  side?: FiberMidspanSide | null;
  cable?: FiberCable;
  splitter?: FiberSplitter;
  odfBlock?: FiberOdfBlock;
}

interface RailRowItem {
  key: string;
  endpoint: FiberEndpointRef;
  label: string;
  tubeNo: number;
  fiberColor?: FiberColorCode;
  tubeColor?: FiberColorCode;
  subText?: string;
}

const CLOSURE_GLANDS = ['OVAL-1', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6'];

const FIBER_MAP_TASK_TYPES: TaskType[] = [
  {
    id: 901,
    code: 'FIBER_CLOSURE',
    name: 'Ek Kutusu (Closure)',
    colorHex: '#0284C7',
    iconCode: 'MAP_PIN',
    sortOrder: 1,
  },
  {
    id: 902,
    code: 'FIBER_ODF',
    name: 'OFDC / OFSD',
    colorHex: '#8B5CF6',
    iconCode: 'BUILDING',
    sortOrder: 2,
  },
];

export const FiberSpliceScreen: React.FC = () => {
  const { colors } = useTheme();
  const {
    appConfig,
    authSession,
    currentUsername,
    userAccess,
    locationState,
    lastGoodBreadcrumb,
    fiberColorStandards,
    ofdcHeightOptions,
    ofdcShelfTypes,
    ofdcCapacityOptions,
    recordStatuses,
    fiberSyncTick,
    syncPendingRecords,
    showStatusMessage,
    ensureFreshAccessToken,
  } = useApp();

  // Stored enclosures + Map / List Level-0 state (matches Harita tab)
  const [enclosures, setEnclosures] = useState<FiberEnclosureBundle[]>([]);
  const [listSheetOpen, setListSheetOpen] = useState(false);
  const [selectedMapGuid, setSelectedMapGuid] = useState<string | null>(null);
  const [showLiveLayer, setShowLiveLayer] = useState(true);
  const [showClosureLayer, setShowClosureLayer] = useState(true);
  const [showOdfLayer, setShowOdfLayer] = useState(true);
  const [showPendingLayer, setShowPendingLayer] = useState(true);
  const [listFilter, setListFilter] = useState<'ALL' | 'CLOSURE' | 'ODF'>('ALL');
  const [listSearch, setListSearch] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isPullingRemote, setIsPullingRemote] = useState(false);
  const [statusPickerEnclosure, setStatusPickerEnclosure] = useState<FiberEnclosureBundle | null>(null);

  // Fiber Photo capture & lazy remote photo cache
  const [cameraOpen, setCameraOpen] = useState(false);
  const [annotatingFiberPhoto, setAnnotatingFiberPhoto] = useState<{ photoGuid: string; uri: string } | null>(null);
  const [cachedRemotePhotoUris, setCachedRemotePhotoUris] = useState<Record<string, string>>({});
  const [loadingPhotoGuid, setLoadingPhotoGuid] = useState<string | null>(null);

  // Map Location Picker (Create new OR Relocate existing)
  const [locationMode, setLocationMode] = useState<MapLocationMode>('NONE');
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [fiberDrawMode, setFiberDrawMode] = useState<'POINT' | 'LINESTRING' | 'POLYGON'>('POINT');
  const [fiberDraftVertices, setFiberDraftVertices] = useState<LatLonPoint[]>([]);
  const [pickedGeometry, setPickedGeometry] = useState<{
    geometryType: 'POINT' | 'LINESTRING' | 'POLYGON';
    geometryWkt: string | null;
  }>({ geometryType: 'POINT', geometryWkt: null });
  const [relocatingGuid, setRelocatingGuid] = useState<string | null>(null);
  const [returnToWorkspaceAfterRelocate, setReturnToWorkspaceAfterRelocate] = useState(false);

  // Active Workspace Draft + Explicit Save / Dirty State
  const [activeEnclosureGuid, setActiveEnclosureGuid] = useState<string | null>(null);
  const [workingEnclosure, setWorkingEnclosure] = useState<FiberEnclosureBundle | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('SPLICE');

  // Create Enclosure modal
  const [newEncModal, setNewEncModal] = useState(false);
  const [newEncCode, setNewEncCode] = useState('');
  const [newEncName, setNewEncName] = useState('');
  const [newEncType, setNewEncType] = useState<FiberEnclosureType>('CLOSURE');
  const [newEncHeightU, setNewEncHeightU] = useState<number>(42);
  const [newEncFloorName, setNewEncFloorName] = useState('');
  const [newEncRoomName, setNewEncRoomName] = useState('');
  const [newEncNotes, setNewEncNotes] = useState('');

  // Edit Enclosure Info modal
  const [editEncModal, setEditEncModal] = useState(false);
  const [editEncCode, setEditEncCode] = useState('');
  const [editEncName, setEditEncName] = useState('');
  const [editEncType, setEditEncType] = useState<FiberEnclosureType>('CLOSURE');
  const [editEncHeightU, setEditEncHeightU] = useState<number>(42);
  const [editEncFloorName, setEditEncFloorName] = useState('');
  const [editEncRoomName, setEditEncRoomName] = useState('');
  const [editEncNotes, setEditEncNotes] = useState('');

  // Setup modals
  const [addCableModal, setAddCableModal] = useState(false);
  const [editingCableGuid, setEditingCableGuid] = useState<string | null>(null);
  const [cblLabel, setCblLabel] = useState('');
  const [cblDir, setCblDir] = useState<FiberCableDirection>('IN');
  const [cblFibers, setCblFibers] = useState('12');
  const [cblPerTube, setCblPerTube] = useState('12');
  const [cblStd, setCblStd] = useState('TIA_598_D');
  const [cblPort, setCblPort] = useState<string | null>(null);
  const [cblTargetOdfBlockGuid, setCblTargetOdfBlockGuid] = useState<string | null>(null);
  const [cblNotes, setCblNotes] = useState('');

  const [addSplitterModal, setAddSplitterModal] = useState(false);
  const [editingSplitterGuid, setEditingSplitterGuid] = useState<string | null>(null);
  const [splLabel, setSplLabel] = useState('Splitter 1');
  const [splTech, setSplTech] = useState<FiberSplitterTech>('PLC');
  const [splRatio, setSplRatio] = useState('1:8');

  // Canvas-First ODF Kurulum floating UI states
  const [odfSpeedDialOpen, setOdfSpeedDialOpen] = useState(false);
  const [odfPhotoDrawerOpen, setOdfPhotoDrawerOpen] = useState(false);
  const [inspectedOdfBlockGuid, setInspectedOdfBlockGuid] = useState<string | null>(null);

  const [addOdfModal, setAddOdfModal] = useState(false);
  const [editingOdfGuid, setEditingOdfGuid] = useState<string | null>(null);
  const [odfLabel, setOdfLabel] = useState('ODF Raf 1');
  const [odfShelfType, setOdfShelfType] = useState<OfdcShelfTypeCode>('OFSB');
  const [odfFrame, setOdfFrame] = useState('1');
  const [odfShelf, setOdfShelf] = useState('1');
  const [odfStartU, setOdfStartU] = useState('1');
  const [odfEndU, setOdfEndU] = useState('1');
  const [odfPortCount, setOdfPortCount] = useState('0');
  const [odfConn, setOdfConn] = useState('SC/UPC');
  const [odfCassetteTotalCap, setOdfCassetteTotalCap] = useState('12');
  const [odfCassetteCap, setOdfCassetteCap] = useState<12 | 24>(12);

  // Splice Workspace State
  const [activeCassetteGuid, setActiveCassetteGuid] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<FiberStatusFilter>('ALL');
  const [showSpliceLines, setShowSpliceLines] = useState(true);
  const [trayModalVisible, setTrayModalVisible] = useState(false);
  const [tubePickerSide, setTubePickerSide] = useState<'LEFT' | 'RIGHT' | null>(null);
  const [highlightedConnGuid, setHighlightedConnGuid] = useState<string | null>(null);
  const [leftGroupId, setLeftGroupId] = useState<string | null>(null);
  const [rightGroupId, setRightGroupId] = useState<string | null>(null);
  const [leftSelectedTube, setLeftSelectedTube] = useState<number | 'ALL'>('ALL');
  const [rightSelectedTube, setRightSelectedTube] = useState<number | 'ALL'>('ALL');
  const [railPickerSide, setRailPickerSide] = useState<'LEFT' | 'RIGHT' | null>(null);
  const [selectedLeft, setSelectedLeft] = useState<FiberEndpointRef | null>(null);
  const [selectedRight, setSelectedRight] = useState<FiberEndpointRef | null>(null);
  const [parkTag, setParkTag] = useState<FiberParkStatus>('SPARE');

  // Bulk Splice Modal
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkStartA, setBulkStartA] = useState('1');
  const [bulkCount, setBulkCount] = useState('12');
  const [bulkStartB, setBulkStartB] = useState('1');

  // Mid-Span Break-Out Modal
  const [breakoutCable, setBreakoutCable] = useState<FiberCable | null>(null);
  const [breakoutTubeNo, setBreakoutTubeNo] = useState(1);
  const [breakoutSelectedFibers, setBreakoutSelectedFibers] = useState<number[]>([]);

  // Undo stack (5-second toast)
  const [undoStack, setUndoStack] = useState<{ label: string; prevConnections: FiberConnection[] }[]>([]);
  const [undoToastLabel, setUndoToastLabel] = useState<string | null>(null);

  // Matrix & Edit Splice Modal
  const [matrixFilter, setMatrixFilter] = useState<'ALL' | 'SPLICE' | 'PATCH' | 'PARKED'>('ALL');
  const [matrixTrayFilter, setMatrixTrayFilter] = useState<string | null>(null);
  const [selectedConnGuids, setSelectedConnGuids] = useState<string[]>([]);
  const [moveTrayModal, setMoveTrayModal] = useState(false);

  // Full Edit Splice Modal (Cassette, Slot, Loss dB, Type/ParkStatus, Notes, Delete)
  const [editConn, setEditConn] = useState<FiberConnection | null>(null);
  const [editConnTrayGuid, setEditConnTrayGuid] = useState<string>('');
  const [editConnSlot, setEditConnSlot] = useState('');
  const [editConnLoss, setEditConnLoss] = useState('');
  const [editConnType, setEditConnType] = useState<FiberConnType>('SPLICE');
  const [editConnPark, setEditConnPark] = useState<FiberParkStatus>('SPARE');
  const [editConnNotes, setEditConnNotes] = useState('');

  useEffect(() => {
    void fiberStore.getEnclosures().then((all) => {
      setEnclosures(all);
      setWorkingEnclosure((prev) => {
        if (!prev || isDirty) return prev;
        const fresh = all.find((e) => e.enclosureGuid === prev.enclosureGuid);
        return fresh ? { ...prev, syncStatus: fresh.syncStatus, photos: fresh.photos } : prev;
      });
    });
  }, [fiberSyncTick]);

  const resolveFiberStatusDef = useCallback(
    (code?: string | null) => {
      const target = (code || 'ACIK').toUpperCase();
      return (
        recordStatuses.find((s) => s.code.toUpperCase() === target) || {
          code: target,
          name: target === 'ACIK' ? 'Açık' : target,
          colorHex: '#2563EB',
          sortOrder: 0,
        }
      );
    },
    [recordStatuses],
  );

  const handleUpdateFiberStatus = useCallback(
    async (bundle: FiberEnclosureBundle, newStatusCode: string) => {
      if (!userAccess.canChangeRecordStatus) {
        showStatusMessage(
          withErrorCode(ROTA_ERR.AUTH_STATUS_FORBIDDEN, 'Kayıt durumunu değiştirme yetkiniz bulunmamaktadır.'),
          'warning',
        );
        return;
      }
      const def = resolveFiberStatusDef(newStatusCode);
      const syncedRemote = bundle.syncStatus === 'SYNCED';
      if (syncedRemote) {
        try {
          const authRes = await ensureFreshAccessToken();
          if (authRes.expired) {
            showStatusMessage(
              withErrorCode(ROTA_ERR.AUTH_SESSION_EXPIRED, 'Oturum süresi doldu. Lütfen tekrar giriş yapın.'),
              'warning',
            );
            return;
          }
          await apiClient.updateFiberStatus(
            appConfig.apiBaseUrl,
            authRes.token,
            currentUsername,
            bundle.enclosureGuid,
            def.code,
            appConfig.httpReadTimeoutMs,
          );
        } catch (err: any) {
          showStatusMessage(
            formatFriendlyError(err, 'Fiber durumu güncellenemedi.', ROTA_ERR.FBR_STATUS_UPDATE_FAIL),
            'error',
          );
          return;
        }
      }
      const updated: FiberEnclosureBundle = {
        ...bundle,
        recordStatus: def.code,
        recordStatusName: def.name,
        recordStatusColor: def.colorHex,
        syncStatus: syncedRemote ? 'SYNCED' : bundle.syncStatus,
        updatedAtMillis: Date.now(),
      };
      const all = await fiberStore.saveEnclosure(updated);
      setEnclosures(all);
      setWorkingEnclosure((prev) =>
        prev && prev.enclosureGuid === bundle.enclosureGuid ? { ...prev, ...updated } : prev,
      );
      setStatusPickerEnclosure(null);
      void telemetryManager.logAnalytics({
        eventName: 'fiber_status_updated',
        screenName: 'FIBER',
        extras: {
          enclosureGuid: bundle.enclosureGuid,
          fromStatus: bundle.recordStatus || 'ACIK',
          toStatus: def.code,
          syncedRemote,
        },
      });
      showStatusMessage(
        syncedRemote
          ? `Durum "${def.name}" olarak sunucuda güncellendi.`
          : `Durum "${def.name}" olarak cihaza kaydedildi (aktarım bekliyor).`,
        'success',
      );
    },
    [
      userAccess.canChangeRecordStatus,
      resolveFiberStatusDef,
      ensureFreshAccessToken,
      appConfig.apiBaseUrl,
      appConfig.httpReadTimeoutMs,
      currentUsername,
      showStatusMessage,
    ],
  );

  // Open an enclosure into working draft state
  const openWorkspace = useCallback((bundle: FiberEnclosureBundle, initialTab?: WorkspaceTab) => {
    setActiveEnclosureGuid(bundle.enclosureGuid);
    setWorkingEnclosure(bundle);
    setIsDirty(false);
    setHighlightedConnGuid(null);
    setSelectedLeft(null);
    setSelectedRight(null);
    setSelectedConnGuids([]);
    setUndoStack([]);
    setUndoToastLabel(null);
    setWorkspaceTab(initialTab ?? (bundle.cables.length > 0 ? 'SPLICE' : 'SETUP'));
    setListSheetOpen(false);
  }, []);

  const activeEnclosure = workingEnclosure;

  // Stage mutation in workingEnclosure draft (explicit Kaydet commits to local SQLite)
  const mutateWorking = useCallback((updated: FiberEnclosureBundle) => {
    setWorkingEnclosure({
      ...updated,
      updatedAtMillis: Date.now(),
      syncStatus: 'PENDING',
    });
    setIsDirty(true);
  }, []);

  // Validate OFDC/OFSD rafs (OFEB/OFBB/OFSB/OTHER rules) + fiberMinPhotoCount before Save / Sync
  const validateBeforeSaveOrSync = useCallback(
    (bundle: FiberEnclosureBundle, actionLabel: 'Kaydetmek' | 'Aktarım'): string | null => {
      if (bundle.enclosureType === 'ODF') {
        if (bundle.odfBlocks.length === 0) {
          return withErrorCode(ROTA_ERR.FBR_ODF_NO_RAF, `${actionLabel} için en az 1 OFDC/OFSD Rafı eklemelisiniz.`);
        }
        for (const b of bundle.odfBlocks) {
          const sType = b.shelfType ?? 'OFSB';
          const portCnt = b.portEnd > 0 && b.portStart > 0 ? b.portEnd - b.portStart + 1 : 0;
          const casCnt = bundle.cassettes.filter((c) => c.odfBlockGuid === b.blockGuid).length;
          if (sType === 'OFEB' && casCnt === 0) {
            return withErrorCode(ROTA_ERR.FBR_OFEB_NO_CASSETTE, `OFEB rafı ("${b.label}") en az 1 ek kaseti içermelidir.`);
          }
          if (sType === 'OFBB' && portCnt === 0) {
            return withErrorCode(ROTA_ERR.FBR_OFBB_NO_PORT, `OFBB rafı ("${b.label}") en az 1 patch portu içermelidir.`);
          }
          if ((sType === 'OFSB' || sType === 'OTHER') && portCnt === 0 && casCnt === 0) {
            return withErrorCode(ROTA_ERR.FBR_OFSB_EMPTY, `${sType} rafı ("${b.label}") en az 1 patch portu veya 1 ek kaseti içermelidir.`);
          }
        }
      }
      const minPhotos = Math.max(0, appConfig.fiberMinPhotoCount || 0);
      const currentPhotos = bundle.photos?.length ?? 0;
      if (minPhotos > 0 && currentPhotos < minPhotos) {
        return withErrorCode(
          ROTA_ERR.FBR_MIN_PHOTO,
          `${actionLabel} için en az ${minPhotos} fotoğraf eklemelisiniz (mevcut: ${currentPhotos}).`,
        );
      }
      return null;
    },
    [appConfig.fiberMinPhotoCount],
  );

  // Explicit Save to local SQLite store (enforces OFDC/OFSD raf/port + fiberMinPhotoCount)
  const handleSaveWorking = useCallback(
    async (silent: boolean = false): Promise<FiberEnclosureBundle | null> => {
      if (!workingEnclosure) return null;
      const errMsg = validateBeforeSaveOrSync(workingEnclosure, 'Kaydetmek');
      if (errMsg) {
        showStatusMessage(errMsg, 'warning');
        setWorkspaceTab('SETUP');
        return null;
      }
      const stamped: FiberEnclosureBundle = {
        ...workingEnclosure,
        updatedAtMillis: Date.now(),
        syncStatus: 'PENDING',
      };
      const all = await fiberStore.saveEnclosure(stamped);
      setEnclosures(all);
      setWorkingEnclosure(stamped);
      setIsDirty(false);
      if (!silent) {
        showStatusMessage(`"${stamped.name}" cihaza kaydedildi.`, 'success');
      }
      // Trigger automatic background sync if network & minimum rules are satisfied
      void syncPendingRecords(false);
      return stamped;
    },
    [workingEnclosure, validateBeforeSaveOrSync, showStatusMessage, syncPendingRecords],
  );

  // Back button guard when unsaved changes exist
  const handleCloseWorkspace = useCallback(() => {
    if (!isDirty) {
      setActiveEnclosureGuid(null);
      setWorkingEnclosure(null);
      return;
    }
    Alert.alert(
      'Kaydedilmemiş Değişiklikler',
      'Bu fiber kaydında kaydedilmemiş değişiklikler var. Çıkmadan önce kaydetmek ister misiniz?',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Kaydetmeden Çık',
          style: 'destructive',
          onPress: () => {
            setIsDirty(false);
            setActiveEnclosureGuid(null);
            setWorkingEnclosure(null);
          },
        },
        {
          text: 'Kaydet ve Çık',
          onPress: () => {
            void handleSaveWorking(false).then(() => {
              setActiveEnclosureGuid(null);
              setWorkingEnclosure(null);
            });
          },
        },
      ],
    );
  }, [isDirty, handleSaveWorking]);

  // Helper to run an authenticated Fiber API call with auto-refresh + 1-time 401 retry
  const runWithAuth = useCallback(
    async <T,>(fn: (token: string | null) => Promise<T>): Promise<T> => {
      const auth = await ensureFreshAccessToken(false);
      if (appConfig.authEnabled && auth.expired) {
        throw new Error('HTTP 401');
      }
      try {
        return await fn(auth.token);
      } catch (err: any) {
        if (appConfig.authEnabled && String(err?.message || '').includes('401')) {
          const retryAuth = await ensureFreshAccessToken(true);
          if (!retryAuth.expired && retryAuth.token) {
            return await fn(retryAuth.token);
          }
        }
        throw err;
      }
    },
    [appConfig.authEnabled, ensureFreshAccessToken],
  );

  // Pull nearby Fiber Enclosures from Oracle API ("Konumundakileri Getir")
  const handlePullFromServer = useCallback(async () => {
    setIsPullingRemote(true);
    try {
      const lat = locationState.latitude ?? appConfig.mapDefaultCenterLat;
      const lon = locationState.longitude ?? appConfig.mapDefaultCenterLon;
      const summaries = await runWithAuth((token) =>
        apiClient.fetchFiberEnclosures(
          appConfig.apiBaseUrl,
          token,
          currentUsername,
          appConfig.httpReadTimeoutMs,
          lat,
          lon,
          appConfig.mapNearbyRadiusMeters,
        ),
      );
      const bundles: FiberEnclosureBundle[] = [];
      for (const s of summaries.slice(0, 50)) {
        try {
          const full = await runWithAuth((token) =>
            apiClient.fetchFiberEnclosureBundle(
              appConfig.apiBaseUrl,
              token,
              currentUsername,
              s.enclosureGuid,
              appConfig.httpReadTimeoutMs,
            ),
          );
          if (full) bundles.push(full);
        } catch {
          // Skip individual bundle fetch failure
        }
      }
      const merged = await fiberStore.mergeRemoteEnclosures(bundles, { pruneMissingSynced: true });
      setEnclosures(merged);
      void telemetryManager.logAnalytics({
        eventName: 'fiber_nearby_pulled',
        screenName: 'FIBER',
        extras: { fetchedCount: bundles.length, radiusMeters: appConfig.mapNearbyRadiusMeters },
      });
      showStatusMessage(
        `Konumunuzdaki ${bundles.length} fiber ek / ODF kaydı getirildi (${appConfig.mapNearbyRadiusMeters}m).`,
        'success',
      );
    } catch (err: any) {
      void telemetryManager.logOperational({
        level: 'ERROR',
        category: 'FIBER_SYNC',
        eventName: 'fiber_nearby_pull_failed',
        message: err?.message || 'Fiber nearby pull failed',
      });
      showStatusMessage(
        formatFriendlyError(err, 'Fiber kayıtları sunucudan alınamadı.'),
        'error',
      );
    } finally {
      setIsPullingRemote(false);
    }
  }, [
    appConfig.apiBaseUrl,
    appConfig.httpReadTimeoutMs,
    appConfig.mapDefaultCenterLat,
    appConfig.mapDefaultCenterLon,
    appConfig.mapNearbyRadiusMeters,
    currentUsername,
    locationState.latitude,
    locationState.longitude,
    runWithAuth,
    showStatusMessage,
  ]);

  // Lazy-download a remote fiber photo to device disk cache using the shared /api/v1/photos/{guid}/content endpoint
  const ensurePhotoCached = useCallback(
    async (photo: FieldPhotoEntity) => {
      if (photo.localUri && photo.localUri.startsWith('file://')) return;
      if (cachedRemotePhotoUris[photo.photoGuid]) return;
      setLoadingPhotoGuid(photo.photoGuid);
      try {
        const uri = await runWithAuth((token) =>
          apiClient.downloadPhotoToCache(
            appConfig.apiBaseUrl,
            token,
            currentUsername,
            photo.photoGuid,
            photo.fileName,
          ),
        );
        setCachedRemotePhotoUris((prev) => ({ ...prev, [photo.photoGuid]: uri }));
      } catch (err: any) {
        showStatusMessage(formatFriendlyError(err, 'Fotoğraf sunucudan indirilemedi.'), 'error');
      } finally {
        setLoadingPhotoGuid((curr) => (curr === photo.photoGuid ? null : curr));
      }
    },
    [appConfig.apiBaseUrl, cachedRemotePhotoUris, currentUsername, runWithAuth, showStatusMessage],
  );

  // Sync enclosure to Oracle API (auto-saves dirty draft, uploads metadata + shared verified photos)
  const handleSyncEnclosure = useCallback(
    async (bundleInput: FiberEnclosureBundle) => {
      const errMsg = validateBeforeSaveOrSync(bundleInput, 'Aktarım');
      if (errMsg) {
        showStatusMessage(errMsg, 'warning');
        return;
      }
      setIsSyncing(true);
      try {
        let bundle = bundleInput;
        if (workingEnclosure && bundleInput.enclosureGuid === workingEnclosure.enclosureGuid && isDirty) {
          const saved = await handleSaveWorking(true);
          if (!saved) return;
          bundle = saved;
        }
        await runWithAuth((token) =>
          apiClient.syncFiberEnclosureBundle(
            appConfig.apiBaseUrl,
            token,
            currentUsername,
            bundle,
            appConfig.httpReadTimeoutMs,
          ),
        );

        // Upload any local fiber photos via the exact same verified photo API (/api/v1/photos/upload)
        let uploadedPhotos = 0;
        let failedPhotos = 0;
        const updatedPhotos: FieldPhotoEntity[] = [...(bundle.photos ?? [])];
        if (appConfig.fileUploadEnabled && updatedPhotos.length > 0) {
          for (let i = 0; i < updatedPhotos.length; i++) {
            const p = updatedPhotos[i];
            if (!p.localUri || !p.localUri.startsWith('file://') || p.uploadStatus === 'UPLOADED') continue;
            try {
              await runWithAuth((token) =>
                apiClient.uploadVerifiedPhoto(
                  appConfig.apiBaseUrl,
                  token,
                  currentUsername,
                  p.photoGuid,
                  p.localUri,
                  p.fileName,
                  Math.max(30_000, appConfig.httpReadTimeoutMs),
                ),
              );
              updatedPhotos[i] = { ...p, uploadStatus: 'UPLOADED' };
              uploadedPhotos++;
            } catch {
              failedPhotos++;
            }
          }
        }

        const synced: FiberEnclosureBundle = {
          ...bundle,
          photos: updatedPhotos,
          syncStatus: 'SYNCED',
        };
        const all = await fiberStore.saveEnclosure(synced);
        setEnclosures(all);
        void telemetryManager.logAnalytics({
          eventName: 'fiber_enclosure_synced',
          screenName: 'FIBER',
          extras: {
            enclosureGuid: synced.enclosureGuid,
            enclosureType: synced.enclosureType,
            uploadedPhotos,
            failedPhotos,
          },
        });
        if (workingEnclosure && workingEnclosure.enclosureGuid === synced.enclosureGuid) {
          setWorkingEnclosure(synced);
          setIsDirty(false);
        }
        if (failedPhotos > 0) {
          showStatusMessage(
            `"${bundle.name}" aktarıldı; ${uploadedPhotos} fotoğraf yüklendi, ${failedPhotos} fotoğraf yüklenemedi.`,
            'warning',
          );
        } else if (uploadedPhotos > 0) {
          showStatusMessage(
            `"${bundle.name}" (${bundle.connections.length} bağlantı ve ${uploadedPhotos} fotoğraf) sunucuya aktarıldı.`,
            'success',
          );
        } else {
          showStatusMessage(
            `"${bundle.name}" sunucuya aktarıldı (${bundle.connections.length} bağlantı).`,
            'success',
          );
        }
      } catch (err: any) {
        showStatusMessage(
          formatFriendlyError(err, 'Fiber kaydı sunucuya aktarılamadı.'),
          'error',
        );
      } finally {
        setIsSyncing(false);
      }
    },
    [
      appConfig.apiBaseUrl,
      appConfig.fiberMinPhotoCount,
      appConfig.fileUploadEnabled,
      appConfig.httpReadTimeoutMs,
      currentUsername,
      handleSaveWorking,
      isDirty,
      runWithAuth,
      showStatusMessage,
      workingEnclosure,
    ],
  );

  // Delete enclosure (local + server if synced)
  const confirmDeleteEnclosure = useCallback(
    (bundle: FiberEnclosureBundle) => {
      Alert.alert(
        'Fiber Kaydını Sil',
        `"${bundle.name}" (${bundle.code}) kaydı silinsin mi?`,
        [
          { text: 'Vazgeç', style: 'cancel' },
          {
            text: 'Sil',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                try {
                  if (bundle.syncStatus === 'SYNCED') {
                    await runWithAuth((token) =>
                      apiClient.deleteFiberEnclosure(
                        appConfig.apiBaseUrl,
                        token,
                        currentUsername,
                        bundle.enclosureGuid,
                        appConfig.httpReadTimeoutMs,
                      ),
                    );
                  }
                  const remaining = await fiberStore.deleteEnclosure(bundle.enclosureGuid);
                  setEnclosures(remaining);
                  if (selectedMapGuid === bundle.enclosureGuid) setSelectedMapGuid(null);
                  if (activeEnclosureGuid === bundle.enclosureGuid) {
                    setActiveEnclosureGuid(null);
                    setWorkingEnclosure(null);
                    setIsDirty(false);
                  }
                  setEditEncModal(false);
                  showStatusMessage(`"${bundle.name}" silindi.`, 'success');
                } catch (err: any) {
                  showStatusMessage(
                    formatFriendlyError(err, 'Fiber kaydı silinemedi.'),
                    'error',
                  );
                }
              })();
            },
          },
        ],
      );
    },
    [
      activeEnclosureGuid,
      appConfig.apiBaseUrl,
      appConfig.httpReadTimeoutMs,
      currentUsername,
      runWithAuth,
      selectedMapGuid,
      showStatusMessage,
    ],
  );

  const canEditFiberLocation = Boolean(userAccess.canEditFiberLocation);
  const canEditSavedFiberLocation = Boolean(userAccess.canEditSavedFiberLocation);

  // Start Location Picker (for CREATE or RELOCATE)
  // EXECUTETT (canEditFiberLocation) controls manual map selection on + Ekle; without it, lock directly to live GPS.
  const startCreateOnMap = () => {
    setListSheetOpen(false);
    setSelectedMapGuid(null);
    const lat = locationState.latitude ?? appConfig.mapDefaultCenterLat;
    const lon = locationState.longitude ?? appConfig.mapDefaultCenterLon;
    setPickedCoords({ lat, lon });
    setRelocatingGuid(null);
    setReturnToWorkspaceAfterRelocate(false);
    if (!canEditFiberLocation) {
      setLocationMode('NONE');
      setNewEncModal(true);
      return;
    }
    setLocationMode('CREATE');
  };

  // UPDATETT (canEditSavedFiberLocation) controls relocating an already-saved Fiber record.
  const startRelocateOnMap = (bundle: FiberEnclosureBundle, fromWorkspace: boolean) => {
    if (!canEditSavedFiberLocation) {
      showStatusMessage(
        withErrorCode(ROTA_ERR.LOC_SAVED_EDIT_FORBIDDEN, 'Kayıtlı fiber konumunu düzenleme yetkiniz bulunmamaktadır.'),
        'warning',
      );
      return;
    }
    setListSheetOpen(false);
    setEditEncModal(false);
    const lat = bundle.latitude ?? locationState.latitude ?? appConfig.mapDefaultCenterLat;
    const lon = bundle.longitude ?? locationState.longitude ?? appConfig.mapDefaultCenterLon;
    setPickedCoords({ lat, lon });
    setRelocatingGuid(bundle.enclosureGuid);
    setReturnToWorkspaceAfterRelocate(fromWorkspace);
    if (fromWorkspace) {
      // Temporarily hide workspace so user sees full CaptureLocationMap
      setActiveEnclosureGuid(null);
    }
    setLocationMode('RELOCATE');
  };

  const deviceAnchor = useMemo(
    () => resolveDeviceAnchorLocation(locationState, lastGoodBreadcrumb, appConfig),
    [locationState, lastGoodBreadcrumb, appConfig],
  );

  const pickedCoordsCheck = useMemo(() => {
    if (!pickedCoords) return null;
    return validateManualLocationDistance(
      pickedCoords.lat,
      pickedCoords.lon,
      deviceAnchor,
      appConfig.maxManualLocationDistanceMeters,
    );
  }, [pickedCoords, deviceAnchor, appConfig.maxManualLocationDistanceMeters]);

  const allowedFiberGeoms = useMemo<('POINT' | 'LINESTRING' | 'POLYGON')[]>(() => {
    const list: ('POINT' | 'LINESTRING' | 'POLYGON')[] = [];
    if (appConfig.fiberAllowGeomPoint !== false) list.push('POINT');
    if (appConfig.fiberAllowGeomLineString) list.push('LINESTRING');
    if (appConfig.fiberAllowGeomPolygon) list.push('POLYGON');
    return list.length > 0 ? list : ['POINT'];
  }, [appConfig.fiberAllowGeomPoint, appConfig.fiberAllowGeomLineString, appConfig.fiberAllowGeomPolygon]);

  useEffect(() => {
    if (!allowedFiberGeoms.includes(fiberDrawMode)) {
      setFiberDrawMode(allowedFiberGeoms[0]);
      setFiberDraftVertices([]);
    }
  }, [allowedFiberGeoms, fiberDrawMode]);

  const fiberShapeMetrics = useMemo(
    () => computeGeometryMetrics(fiberDrawMode, fiberDraftVertices),
    [fiberDrawMode, fiberDraftVertices],
  );

  const canConfirmFiberShape =
    fiberDrawMode === 'POINT'
      ? Boolean(pickedCoords && (!pickedCoordsCheck || pickedCoordsCheck.ok))
      : fiberDrawMode === 'LINESTRING'
        ? fiberDraftVertices.length >= 2
        : fiberDraftVertices.length >= 3;

  const handleFiberManualPick = (lat: number, lon: number) => {
    const check = validateManualLocationDistance(
      lat,
      lon,
      deviceAnchor,
      appConfig.maxManualLocationDistanceMeters,
    );
    if (!check.ok && check.errorMessage) {
      showStatusMessage(check.errorMessage, 'warning');
      void telemetryManager.logOperational({
        level: 'WARN',
        category: 'LOCATION_GUARD',
        eventName: 'fiber_manual_location_limit_exceeded',
        message: check.errorMessage,
        extras: {
          mode: locationMode,
          drawMode: fiberDrawMode,
          distanceMeters: check.distanceMeters,
          maxDistanceMeters: check.maxDistanceMeters,
          anchorSource: check.anchor?.source ?? 'NONE',
        },
      });
      if (fiberDrawMode === 'POINT') setPickedCoords({ lat, lon });
      return;
    }
    if (fiberDrawMode === 'POINT') {
      setPickedCoords({ lat, lon });
    } else {
      setFiberDraftVertices((prev) => [...prev, { lat, lon }]);
    }
  };

  const handleConfirmLocation = async () => {
    let lat: number;
    let lon: number;
    let geomType: 'POINT' | 'LINESTRING' | 'POLYGON' = fiberDrawMode;
    let geo: string | null = null;
    let distLog: number | null = null;

    if (fiberDrawMode === 'POINT') {
      if (!pickedCoords) return;
      const check = validateManualLocationDistance(
        pickedCoords.lat,
        pickedCoords.lon,
        deviceAnchor,
        appConfig.maxManualLocationDistanceMeters,
      );
      if (!check.ok) {
        showStatusMessage(check.errorMessage || 'Konum limiti aşıldı.', 'warning');
        return;
      }
      lat = pickedCoords.lat;
      lon = pickedCoords.lon;
      geo = buildPointGeoJson(lon, lat);
      distLog = check.distanceMeters;
    } else {
      const c = fiberShapeMetrics.centroid;
      geo = buildShapeGeoJson(fiberDrawMode, fiberDraftVertices);
      if (!c || !geo) return;
      lat = c.lat;
      lon = c.lon;
      setPickedCoords({ lat, lon });
    }

    setPickedGeometry({ geometryType: geomType, geometryWkt: geo });
    setFiberDraftVertices([]);

    if (locationMode === 'CREATE') {
      void telemetryManager.logAnalytics({
        eventName: 'fiber_create_location_picked',
        screenName: 'FIBER',
        extras: { geometryType: geomType, distanceMeters: distLog },
      });
      setLocationMode('NONE');
      setNewEncModal(true);
      return;
    }
    if (locationMode === 'RELOCATE' && relocatingGuid) {
      void telemetryManager.logAnalytics({
        eventName: 'fiber_location_relocated',
        screenName: 'FIBER',
        extras: { enclosureGuid: relocatingGuid, geometryType: geomType, distanceMeters: distLog },
      });
      if (workingEnclosure && workingEnclosure.enclosureGuid === relocatingGuid) {
        const updated: FiberEnclosureBundle = {
          ...workingEnclosure,
          latitude: lat,
          longitude: lon,
          geometryType: geomType,
          geometryWkt: geo,
          updatedAtMillis: Date.now(),
          syncStatus: 'PENDING',
        };
        setWorkingEnclosure(updated);
        setIsDirty(true);
        if (returnToWorkspaceAfterRelocate) {
          setActiveEnclosureGuid(relocatingGuid);
        } else {
          const all = await fiberStore.saveEnclosure(updated);
          setEnclosures(all);
          setIsDirty(false);
        }
      } else {
        const target = enclosures.find((e) => e.enclosureGuid === relocatingGuid);
        if (target) {
          const updated: FiberEnclosureBundle = {
            ...target,
            latitude: lat,
            longitude: lon,
            geometryType: geomType,
            geometryWkt: geo,
            updatedAtMillis: Date.now(),
            syncStatus: 'PENDING',
          };
          const all = await fiberStore.saveEnclosure(updated);
          setEnclosures(all);
        }
      }
      setLocationMode('NONE');
      setRelocatingGuid(null);
      showStatusMessage(`Konum güncellendi (${geomType} • ${lat.toFixed(5)}, ${lon.toFixed(5)}).`, 'success');
    }
  };

  // Create new Enclosure (Closure or OFDC/OFSD)
  // OFDC/OFSD starts with 0 Rafs & 0 Cassettes and immediately opens "+ ODF Rafı Ekle"
  const handleCreateEnclosure = async () => {
    const isOdf = newEncType === 'ODF';
    const code = newEncCode.trim() || `${isOdf ? 'OFDC' : 'EK'}-${Date.now().toString().slice(-4)}`;
    const name = newEncName.trim() || code;
    const guid = Crypto.randomUUID();
    const lat = pickedCoords?.lat ?? locationState.latitude;
    const lon = pickedCoords?.lon ?? locationState.longitude;
    const defaultHeight =
      ofdcHeightOptions.find((h) => h.heightU === newEncHeightU)?.heightU ??
      ofdcHeightOptions[ofdcHeightOptions.length - 1]?.heightU ??
      42;

    const starter: FiberEnclosureBundle = {
      enclosureGuid: guid,
      code,
      name,
      enclosureType: newEncType,
      rackHeightU: isOdf ? defaultHeight : null,
      floorName: isOdf ? newEncFloorName.trim() || null : null,
      roomName: isOdf ? newEncRoomName.trim() || null : null,
      latitude: lat,
      longitude: lon,
      geometryType: pickedGeometry.geometryType || 'POINT',
      geometryWkt: pickedGeometry.geometryWkt ?? buildPointGeoJson(lon, lat),
      orgUnitId: userAccess.orgUnitId ?? null,
      username: currentUsername,
      notes: newEncNotes.trim() || null,
      capturedAtMillis: Date.now(),
      updatedAtMillis: Date.now(),
      syncStatus: 'PENDING',
      cassettes: isOdf
        ? []
        : [{ cassetteGuid: Crypto.randomUUID(), enclosureGuid: guid, label: 'Kaset 1', sequenceNo: 1, capacity: 12 }],
      cables: [],
      midspanBreakouts: [],
      splitters: [],
      odfBlocks: [],
      connections: [],
      plannedConnections: [],
      photos: [],
    };
    const all = await fiberStore.saveEnclosure(starter);
    setEnclosures(all);
    setNewEncModal(false);
    setNewEncCode('');
    setNewEncName('');
    setNewEncFloorName('');
    setNewEncRoomName('');
    setNewEncNotes('');
    setPickedCoords(null);
    openWorkspace(starter, 'SETUP');

    if (isOdf) {
      setEditingOdfGuid(null);
      setOdfLabel('ODF Raf 1');
      setOdfShelfType('OFSB');
      setOdfFrame('1');
      setOdfShelf('1');
      setOdfStartU('1');
      setOdfEndU('1');
      setOdfPortCount('0');
      setOdfConn('SC/UPC');
      setOdfCassetteTotalCap('12');
      setOdfCassetteCap(12);
      setAddOdfModal(true);
    }
  };

  // Map enclosures to UnifiedMapRecord[] for CaptureLocationMap reuse
  const enclosureMapRecords = useMemo<UnifiedMapRecord[]>(() => {
    return enclosures
      .filter((e) => e.latitude != null && e.longitude != null)
      .map((e) => ({
        recordGuid: e.enclosureGuid,
        origin: e.syncStatus === 'SYNCED' ? 'DB_OWN' : 'LOCAL_PENDING',
        createdBy: e.username || currentUsername,
        canDelete: true,
        taskId: e.enclosureType === 'ODF' ? 902 : 901,
        taskTypeCode: e.enclosureType === 'ODF' ? 'FIBER_ODF' : 'FIBER_CLOSURE',
        taskName: e.enclosureType === 'ODF' ? 'ODF' : 'Ek Kutusu',
        dynamicValuesJson: null,
        dropdownPathLabel: `${e.name} (${e.code})`,
        notes: `${e.cables.length} Kablo • ${e.connections.length} Bağlantı`,
        amount: e.connections.length,
        estimatedCost: null,
        currencyCode: 'TRY',
        geometryType: 'POINT',
        geometryWkt: e.geometryWkt ?? null,
        latitude: e.latitude!,
        longitude: e.longitude!,
        accuracyMeters: null,
        locationSource: 'MANUAL_ADJUSTED',
        origLatitude: null,
        origLongitude: null,
        origAccuracyMeters: null,
        recoveryLatitude: null,
        recoveryLongitude: null,
        recoveryAccuracyMeters: null,
        capturedAtMillis: e.updatedAtMillis,
        syncStatus: e.syncStatus,
        recordStatus: 'ACIK',
        syncError: null,
        photoCount: 0,
        photos: [],
        distanceMeters: null,
      }));
  }, [enclosures, currentUsername]);

  // Build selectable Rail Endpoint Groups for active enclosure
  const railGroups = useMemo<RailGroup[]>(() => {
    if (!activeEnclosure) return [];
    const out: RailGroup[] = [];
    for (const c of activeEnclosure.cables) {
      if (c.direction === 'MIDSPAN') {
        const brkCount = activeEnclosure.midspanBreakouts.filter((b) => b.cableGuid === c.cableGuid).length;
        out.push({
          id: `CBL:${c.cableGuid}:SIDE_1`,
          label: `${c.label} [Side 1]`,
          sublabel: `Mid-Span • ${brkCount} kesik / ${c.fiberCount}F`,
          kind: 'CABLE_FIBER',
          refId: c.cableGuid,
          side: 'SIDE_1',
          cable: c,
        });
        out.push({
          id: `CBL:${c.cableGuid}:SIDE_2`,
          label: `${c.label} [Side 2]`,
          sublabel: `Mid-Span • ${brkCount} kesik / ${c.fiberCount}F`,
          kind: 'CABLE_FIBER',
          refId: c.cableGuid,
          side: 'SIDE_2',
          cable: c,
        });
      } else {
        out.push({
          id: `CBL:${c.cableGuid}`,
          label: `${c.label} (${c.direction === 'IN' ? 'Giriş' : 'Çıkış'})`,
          sublabel: `${c.fiberCount}F • ${c.colorStandardCode}${c.entryPortId ? ` • ${c.entryPortId}` : ''}`,
          kind: 'CABLE_FIBER',
          refId: c.cableGuid,
          cable: c,
        });
      }
    }
    for (const b of activeEnclosure.odfBlocks) {
      if (b.portEnd <= 0 || b.portStart <= 0 || b.portEnd < b.portStart) continue;
      const st = b.shelfType ?? 'OFSB';
      out.push({
        id: `ODF_REAR:${b.blockGuid}`,
        label: `${b.label} [ARKA • Pigtail]`,
        sublabel: `${st} • P${b.portStart}-${b.portEnd} (${b.connectorType}) • İç Ek`,
        kind: 'ODF_PORT',
        refId: b.blockGuid,
        side: 'REAR',
        odfBlock: b,
      });
      out.push({
        id: `ODF_FRONT:${b.blockGuid}`,
        label: `${b.label} [ÖN • Patch Cord]`,
        sublabel: `${st} • P${b.portStart}-${b.portEnd} (${b.connectorType}) • Ön Patch`,
        kind: 'ODF_PORT',
        refId: b.blockGuid,
        side: 'FRONT',
        odfBlock: b,
      });
    }
    for (const s of activeEnclosure.splitters) {
      out.push({
        id: `SPL_IN:${s.splitterGuid}`,
        label: `${s.label} (Giriş)`,
        sublabel: `${s.tech} ${s.ratio} • Input`,
        kind: 'SPLITTER_IN',
        refId: s.splitterGuid,
        splitter: s,
      });
      out.push({
        id: `SPL_OUT:${s.splitterGuid}`,
        label: `${s.label} (Çıkışlar)`,
        sublabel: `${s.tech} ${s.ratio} • Outputs`,
        kind: 'SPLITTER_OUT',
        refId: s.splitterGuid,
        splitter: s,
      });
    }
    return out;
  }, [activeEnclosure]);

  // Keep active cassette & default rails selected when opening an enclosure
  useEffect(() => {
    if (!activeEnclosure) return;
    if (!activeCassetteGuid || !activeEnclosure.cassettes.some((c) => c.cassetteGuid === activeCassetteGuid)) {
      setActiveCassetteGuid(activeEnclosure.cassettes[0]?.cassetteGuid ?? null);
    }
    if (railGroups.length > 0) {
      if (!leftGroupId || !railGroups.some((g) => g.id === leftGroupId)) {
        const inCable = railGroups.find((g) => g.cable?.direction === 'IN') ?? railGroups[0];
        setLeftGroupId(inCable?.id ?? null);
        setLeftSelectedTube(inCable?.cable && inCable.cable.tubesCount > 1 ? 1 : 'ALL');
      }
      if (!rightGroupId || !railGroups.some((g) => g.id === rightGroupId)) {
        const outTarget =
          railGroups.find((g) => g.cable?.direction === 'OUT' || g.kind === 'ODF_PORT' || g.kind === 'SPLITTER_IN') ??
          railGroups[1] ??
          railGroups[0];
        setRightGroupId(outTarget?.id ?? null);
        setRightSelectedTube(outTarget?.cable && outTarget.cable.tubesCount > 1 ? 1 : 'ALL');
      }
    }
  }, [activeEnclosure, activeCassetteGuid, railGroups, leftGroupId, rightGroupId]);

  // O(1) connection lookup map by canonical endpointKey
  const connectionMap = useMemo(() => {
    const map = new Map<string, FiberConnection>();
    if (!activeEnclosure) return map;
    for (const con of activeEnclosure.connections) {
      map.set(endpointKey({ kind: con.aKind, refId: con.aRefId, subIdx: con.aSubIdx, side: con.aSide }), con);
      if (con.bKind && con.bRefId && con.bSubIdx != null) {
        map.set(endpointKey({ kind: con.bKind, refId: con.bRefId, subIdx: con.bSubIdx, side: con.bSide }), con);
      }
    }
    return map;
  }, [activeEnclosure]);

  const buildRowsForGroup = useCallback(
    (group: RailGroup | null): RailRowItem[] => {
      if (!group || !activeEnclosure) return [];
      if (group.kind === 'CABLE_FIBER' && group.cable) {
        const c = group.cable;
        const fpt = Math.max(1, c.fibersPerTube || 12);
        const breakouts =
          c.direction === 'MIDSPAN'
            ? new Set(
                activeEnclosure.midspanBreakouts
                  .filter((b) => b.cableGuid === c.cableGuid)
                  .map((b) => b.fiberNo),
              )
            : null;
        const rows: RailRowItem[] = [];
        for (let f = 1; f <= c.fiberCount; f++) {
          if (breakouts && !breakouts.has(f)) continue;
          const tubeNo = Math.floor((f - 1) / fpt) + 1;
          const fiberInTube = ((f - 1) % fpt) + 1;
          const fiberColor = resolveFiberColor(fiberColorStandards, c.colorStandardCode, fiberInTube);
          const tubeColor = resolveFiberColor(fiberColorStandards, c.colorStandardCode, tubeNo);
          const ep: FiberEndpointRef = {
            kind: 'CABLE_FIBER',
            refId: c.cableGuid,
            subIdx: f,
            side: group.side ?? null,
          };
          rows.push({
            key: endpointKey(ep),
            endpoint: ep,
            label: `${String(f).padStart(2, '0')} ${fiberColor.shortCode}`,
            tubeNo,
            fiberColor,
            tubeColor,
            subText: `T${tubeNo}`,
          });
        }
        return rows;
      }
      if (group.kind === 'ODF_PORT' && group.odfBlock) {
        const b = group.odfBlock;
        if (b.portEnd <= 0 || b.portStart <= 0 || b.portEnd < b.portStart) return [];
        const rows: RailRowItem[] = [];
        const portSide = group.side ?? 'REAR';
        for (let p = b.portStart; p <= b.portEnd; p++) {
          const ep: FiberEndpointRef = { kind: 'ODF_PORT', refId: b.blockGuid, subIdx: p, side: portSide };
          rows.push({
            key: endpointKey(ep),
            endpoint: ep,
            label: `P${String(p).padStart(2, '0')} ${b.connectorType}`,
            tubeNo: 1,
            subText: portSide === 'FRONT' ? 'ÖN' : 'ARKA',
          });
        }
        return rows;
      }
      if (group.kind === 'SPLITTER_IN' && group.splitter) {
        const ep: FiberEndpointRef = { kind: 'SPLITTER_IN', refId: group.splitter.splitterGuid, subIdx: 1 };
        return [
          {
            key: endpointKey(ep),
            endpoint: ep,
            label: 'IN 01',
            tubeNo: 1,
            subText: `${group.splitter.tech} ${group.splitter.ratio}`,
          },
        ];
      }
      if (group.kind === 'SPLITTER_OUT' && group.splitter) {
        const legs = parseSplitterLegs(group.splitter);
        return legs.map((leg) => {
          const ep: FiberEndpointRef = {
            kind: 'SPLITTER_OUT',
            refId: group.splitter!.splitterGuid,
            subIdx: leg.legNo,
          };
          return {
            key: endpointKey(ep),
            endpoint: ep,
            label: leg.label,
            tubeNo: 1,
            subText: group.splitter!.ratio,
          };
        });
      }
      return [];
    },
    [activeEnclosure, fiberColorStandards],
  );

  const leftGroup = useMemo(() => railGroups.find((g) => g.id === leftGroupId) ?? null, [railGroups, leftGroupId]);
  const rightGroup = useMemo(() => railGroups.find((g) => g.id === rightGroupId) ?? null, [railGroups, rightGroupId]);
  const leftAllRows = useMemo(() => buildRowsForGroup(leftGroup), [buildRowsForGroup, leftGroup]);
  const rightAllRows = useMemo(() => buildRowsForGroup(rightGroup), [buildRowsForGroup, rightGroup]);

  // Filter rows by selected buffer tube AND statusFilter (ALL / FREE / CONNECTED / PARKED)
  const filterRailRows = useCallback(
    (rows: RailRowItem[], selectedTube: number | 'ALL') => {
      return rows.filter((r) => {
        if (selectedTube !== 'ALL' && r.tubeNo !== selectedTube) return false;
        const conn = connectionMap.get(r.key);
        if (statusFilter === 'FREE') return !conn;
        if (statusFilter === 'CONNECTED') return conn != null && conn.connType !== 'PARKED';
        if (statusFilter === 'PARKED') return conn != null && conn.connType === 'PARKED';
        return true;
      });
    },
    [connectionMap, statusFilter],
  );

  const leftVisibleRows = useMemo(
    () => filterRailRows(leftAllRows, leftSelectedTube),
    [filterRailRows, leftAllRows, leftSelectedTube],
  );
  const rightVisibleRows = useMemo(
    () => filterRailRows(rightAllRows, rightSelectedTube),
    [filterRailRows, rightAllRows, rightSelectedTube],
  );

  // Live filter counts across both currently selected rails
  const railCounts = useMemo(() => {
    const combined = [...leftAllRows, ...rightAllRows];
    let free = 0;
    let connected = 0;
    let parked = 0;
    for (const r of combined) {
      const c = connectionMap.get(r.key);
      if (!c) free++;
      else if (c.connType === 'PARKED') parked++;
      else connected++;
    }
    return { all: combined.length, free, connected, parked };
  }, [leftAllRows, rightAllRows, connectionMap]);

  const describeEndpointShort = useCallback(
    (kind: FiberEndpointKind, refId: string, subIdx: number, side?: FiberMidspanSide | null): string => {
      if (!activeEnclosure) return `${kind}#${subIdx}`;
      if (kind === 'CABLE_FIBER') {
        const c = activeEnclosure.cables.find((x) => x.cableGuid === refId);
        const fpt = Math.max(1, c?.fibersPerTube || 12);
        const fInTube = ((subIdx - 1) % fpt) + 1;
        const fc = c ? resolveFiberColor(fiberColorStandards, c.colorStandardCode, fInTube) : null;
        return `${c?.label ?? 'CBL'} F${subIdx}${fc ? ` ${fc.shortCode}` : ''}${side ? ` [${side === 'SIDE_1' ? 'S1' : 'S2'}]` : ''}`;
      }
      if (kind === 'ODF_PORT') {
        const b = activeEnclosure.odfBlocks.find((x) => x.blockGuid === refId);
        const sideTag = side === 'FRONT' ? ' [ÖN]' : side === 'REAR' ? ' [ARKA]' : '';
        return `${b?.label ?? 'ODF'} P${subIdx}${sideTag}`;
      }
      const s = activeEnclosure.splitters.find((x) => x.splitterGuid === refId);
      return `${s?.label ?? 'SPL'} ${kind === 'SPLITTER_IN' ? 'IN' : `B${subIdx}`}`;
    },
    [activeEnclosure, fiberColorStandards],
  );

  const describeConnectionShort = useCallback(
    (conn: FiberConnection): string => {
      const a = describeEndpointShort(conn.aKind, conn.aRefId, conn.aSubIdx, conn.aSide);
      if (conn.connType === 'PARKED') return `${a} (P)`;
      const b =
        conn.bKind && conn.bRefId && conn.bSubIdx != null
          ? describeEndpointShort(conn.bKind, conn.bRefId, conn.bSubIdx, conn.bSide)
          : '';
      return b ? `${a}↔${b}` : a;
    },
    [describeEndpointShort],
  );

  // Open full Edit Splice modal for any existing connection
  const openEditSpliceModal = useCallback((conn: FiberConnection) => {
    setEditConn(conn);
    setEditConnTrayGuid(conn.cassetteGuid ?? '');
    setEditConnSlot(conn.slotNumber != null ? String(conn.slotNumber) : '');
    setEditConnLoss(conn.estimatedLossDb != null ? String(conn.estimatedLossDb) : '');
    setEditConnType(conn.connType);
    setEditConnPark(conn.parkStatus ?? 'SPARE');
    setEditConnNotes(conn.notes ?? '');
  }, []);

  // Push undo snapshot & show 5-second toast
  const pushUndo = useCallback((label: string, prevConnections: FiberConnection[]) => {
    setUndoStack((prev) => [{ label, prevConnections }, ...prev].slice(0, 15));
    setUndoToastLabel(label);
    setTimeout(() => {
      setUndoToastLabel((curr) => (curr === label ? null : curr));
    }, 5000);
  }, []);

  const handleUndo = useCallback(() => {
    if (!activeEnclosure || undoStack.length === 0) return;
    const [latest, ...rest] = undoStack;
    setUndoStack(rest);
    setUndoToastLabel(null);
    mutateWorking({ ...activeEnclosure, connections: latest.prevConnections });
    Vibration.vibrate(15);
  }, [activeEnclosure, undoStack, mutateWorking]);

  // Create single Splice OR Front-to-Front Patch Cord connection
  const createSingleConnection = useCallback(
    (left: FiberEndpointRef, right: FiberEndpointRef) => {
      if (!activeEnclosure) return;

      // Front U-Link to Front U-Link → PATCH cord (no splice cassette required)
      const isFrontPatch =
        left.kind === 'ODF_PORT' &&
        left.side === 'FRONT' &&
        right.kind === 'ODF_PORT' &&
        right.side === 'FRONT';

      if (isFrontPatch) {
        const patchConn: FiberConnection = {
          connectionGuid: Crypto.randomUUID(),
          enclosureGuid: activeEnclosure.enclosureGuid,
          cassetteGuid: null,
          slotNumber: null,
          connType: 'PATCH',
          aKind: left.kind,
          aRefId: left.refId,
          aSubIdx: left.subIdx,
          aSide: 'FRONT',
          bKind: right.kind,
          bRefId: right.refId,
          bSubIdx: right.subIdx,
          bSide: 'FRONT',
          workOrderStatus: 'AS_BUILT',
          createdAtMillis: Date.now(),
        };
        pushUndo('Patch Cord bağlandı', activeEnclosure.connections);
        mutateWorking({
          ...activeEnclosure,
          connections: [...activeEnclosure.connections, patchConn],
        });
        setHighlightedConnGuid(patchConn.connectionGuid);
        setSelectedLeft(null);
        setSelectedRight(null);
        Vibration.vibrate(20);
        return;
      }

      const activeTray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid) ?? activeEnclosure.cassettes[0];
      if (!activeTray) {
        showStatusMessage('Önce Kurulum sekmesinden en az 1 kaset ekleyin.', 'warning');
        return;
      }

      const trayUsed = activeEnclosure.connections.filter((c) => c.cassetteGuid === activeTray.cassetteGuid).length;
      const commitIntoTray = (trayGuid: string) => {
        const newConn: FiberConnection = {
          connectionGuid: Crypto.randomUUID(),
          enclosureGuid: activeEnclosure.enclosureGuid,
          cassetteGuid: trayGuid,
          slotNumber: null,
          connType: 'SPLICE',
          aKind: left.kind,
          aRefId: left.refId,
          aSubIdx: left.subIdx,
          aSide: left.side ?? null,
          bKind: right.kind,
          bRefId: right.refId,
          bSubIdx: right.subIdx,
          bSide: right.side ?? null,
          workOrderStatus: 'AS_BUILT',
          createdAtMillis: Date.now(),
        };
        pushUndo(`Ek yapıldı (${activeTray.label})`, activeEnclosure.connections);
        mutateWorking({
          ...activeEnclosure,
          connections: [...activeEnclosure.connections, newConn],
        });
        setHighlightedConnGuid(newConn.connectionGuid);
        setSelectedLeft(null);
        setSelectedRight(null);
        Vibration.vibrate(20);
      };

      if (trayUsed < activeTray.capacity) {
        commitIntoTray(activeTray.cassetteGuid);
        return;
      }

      const nextTray = activeEnclosure.cassettes.find(
        (c) => c.sequenceNo > activeTray.sequenceNo && activeEnclosure.connections.filter((x) => x.cassetteGuid === c.cassetteGuid).length < c.capacity,
      );
      if (nextTray) {
        Alert.alert(
          `${activeTray.label} Dolu (${trayUsed}/${activeTray.capacity})`,
          `Bu ek ${nextTray.label} içine kaydedilsin mi?`,
          [
            { text: 'İptal', style: 'cancel' },
            { text: `${nextTray.label}'e Ekle`, onPress: () => commitIntoTray(nextTray.cassetteGuid) },
          ],
        );
      } else {
        Alert.alert(
          `${activeTray.label} Dolu (${trayUsed}/${activeTray.capacity})`,
          'Yeni kaset oluşturup eki oraya kaydetmek ister misiniz?',
          [
            { text: 'İptal', style: 'cancel' },
            {
              text: '+ Yeni Kaset Oluştur & Ekle',
              onPress: () => {
                const nextSeq = activeEnclosure.cassettes.length + 1;
                const newCas: FiberCassette = {
                  cassetteGuid: Crypto.randomUUID(),
                  enclosureGuid: activeEnclosure.enclosureGuid,
                  label: `Kaset ${nextSeq}`,
                  sequenceNo: nextSeq,
                  capacity: 12,
                };
                const newConn: FiberConnection = {
                  connectionGuid: Crypto.randomUUID(),
                  enclosureGuid: activeEnclosure.enclosureGuid,
                  cassetteGuid: newCas.cassetteGuid,
                  slotNumber: null,
                  connType: 'SPLICE',
                  aKind: left.kind,
                  aRefId: left.refId,
                  aSubIdx: left.subIdx,
                  aSide: left.side ?? null,
                  bKind: right.kind,
                  bRefId: right.refId,
                  bSubIdx: right.subIdx,
                  bSide: right.side ?? null,
                  workOrderStatus: 'AS_BUILT',
                  createdAtMillis: Date.now(),
                };
                pushUndo(`Yeni ${newCas.label} + Ek`, activeEnclosure.connections);
                mutateWorking({
                  ...activeEnclosure,
                  cassettes: [...activeEnclosure.cassettes, newCas],
                  connections: [...activeEnclosure.connections, newConn],
                });
                setActiveCassetteGuid(newCas.cassetteGuid);
                setHighlightedConnGuid(newConn.connectionGuid);
                setSelectedLeft(null);
                setSelectedRight(null);
                Vibration.vibrate(25);
              },
            },
          ],
        );
      }
    },
    [activeEnclosure, activeCassetteGuid, mutateWorking, pushUndo, showStatusMessage],
  );

  // Tap handler for both free AND connected fibers
  const handleTapRailRow = (side: 'LEFT' | 'RIGHT', row: RailRowItem) => {
    const existingConn = connectionMap.get(row.key);
    if (existingConn) {
      // First tap highlights connection + line; second tap opens Edit Splice Modal
      if (highlightedConnGuid === existingConn.connectionGuid) {
        openEditSpliceModal(existingConn);
      } else {
        setHighlightedConnGuid(existingConn.connectionGuid);
        setSelectedLeft(null);
        setSelectedRight(null);
      }
      return;
    }

    setHighlightedConnGuid(null);
    if (side === 'LEFT') {
      if (selectedRight) {
        if (endpointKey(row.endpoint) === endpointKey(selectedRight)) return;
        createSingleConnection(row.endpoint, selectedRight);
      } else {
        setSelectedLeft((prev) => (prev && endpointKey(prev) === row.key ? null : row.endpoint));
      }
    } else {
      if (selectedLeft) {
        if (endpointKey(selectedLeft) === endpointKey(row.endpoint)) return;
        createSingleConnection(selectedLeft, row.endpoint);
      } else {
        setSelectedRight((prev) => (prev && endpointKey(prev) === row.key ? null : row.endpoint));
      }
    }
  };

  // Zero-Mode-Switch Parked Fiber action
  const handleParkSelected = () => {
    const target = selectedLeft ?? selectedRight;
    if (!activeEnclosure || !target) return;
    const activeTray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid) ?? activeEnclosure.cassettes[0];
    if (!activeTray) return;

    const newConn: FiberConnection = {
      connectionGuid: Crypto.randomUUID(),
      enclosureGuid: activeEnclosure.enclosureGuid,
      cassetteGuid: activeTray.cassetteGuid,
      slotNumber: null,
      connType: 'PARKED',
      parkStatus: parkTag,
      aKind: target.kind,
      aRefId: target.refId,
      aSubIdx: target.subIdx,
      aSide: target.side ?? null,
      workOrderStatus: 'AS_BUILT',
      createdAtMillis: Date.now(),
    };
    pushUndo(`Park edildi (${parkTag})`, activeEnclosure.connections);
    mutateWorking({
      ...activeEnclosure,
      connections: [...activeEnclosure.connections, newConn],
    });
    setSelectedLeft(null);
    setSelectedRight(null);
    Vibration.vibrate(15);
  };

  // Bulk Tube-to-Tube / Custom Range Splice
  const executeBulkSplice = (straightThrough12: boolean) => {
    if (!activeEnclosure || !leftGroup || !rightGroup) return;
    const activeTray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid) ?? activeEnclosure.cassettes[0];
    if (!activeTray) return;

    const startA = straightThrough12 ? 1 : Math.max(1, parseInt(bulkStartA, 10) || 1);
    const startB = straightThrough12 ? 1 : Math.max(1, parseInt(bulkStartB, 10) || 1);
    const count = straightThrough12 ? 12 : Math.max(1, Math.min(24, parseInt(bulkCount, 10) || 12));

    const lPool = leftSelectedTube === 'ALL' ? leftAllRows : leftAllRows.filter((r) => r.tubeNo === leftSelectedTube);
    const rPool = rightSelectedTube === 'ALL' ? rightAllRows : rightAllRows.filter((r) => r.tubeNo === rightSelectedTube);

    const pairs: Array<{ a: FiberEndpointRef; b: FiberEndpointRef }> = [];
    for (let i = 0; i < count; i++) {
      const lRow = straightThrough12 ? lPool[i] : leftAllRows.find((r) => r.endpoint.subIdx === startA + i);
      const rRow = straightThrough12 ? rPool[i] : rightAllRows.find((r) => r.endpoint.subIdx === startB + i);
      if (!lRow || !rRow) continue;
      if (connectionMap.has(lRow.key) || connectionMap.has(rRow.key)) continue;
      if (lRow.key === rRow.key) continue;
      pairs.push({ a: lRow.endpoint, b: rRow.endpoint });
    }

    if (pairs.length === 0) {
      showStatusMessage('Eşleştirilecek uygun boş fiber bulunamadı.', 'warning');
      return;
    }

    const trayUsed = activeEnclosure.connections.filter((c) => c.cassetteGuid === activeTray.cassetteGuid).length;
    const remaining = Math.max(0, activeTray.capacity - trayUsed);

    const doCommit = (assignments: Array<{ pair: { a: FiberEndpointRef; b: FiberEndpointRef }; trayGuid: string }>) => {
      const added: FiberConnection[] = assignments.map((item) => ({
        connectionGuid: Crypto.randomUUID(),
        enclosureGuid: activeEnclosure.enclosureGuid,
        cassetteGuid: item.trayGuid,
        slotNumber: null,
        connType: 'SPLICE',
        aKind: item.pair.a.kind,
        aRefId: item.pair.a.refId,
        aSubIdx: item.pair.a.subIdx,
        aSide: item.pair.a.side ?? null,
        bKind: item.pair.b.kind,
        bRefId: item.pair.b.refId,
        bSubIdx: item.pair.b.subIdx,
        bSide: item.pair.b.side ?? null,
        workOrderStatus: 'AS_BUILT',
        createdAtMillis: Date.now(),
      }));
      pushUndo(`${added.length} fiber toplu eklendi`, activeEnclosure.connections);
      mutateWorking({ ...activeEnclosure, connections: [...activeEnclosure.connections, ...added] });
      Vibration.vibrate(25);
      setBulkModal(false);
    };

    if (pairs.length <= remaining) {
      doCommit(pairs.map((p) => ({ pair: p, trayGuid: activeTray.cassetteGuid })));
      return;
    }

    const nextTray = activeEnclosure.cassettes.find(
      (c) => c.sequenceNo > activeTray.sequenceNo && activeEnclosure.connections.filter((x) => x.cassetteGuid === c.cassetteGuid).length < c.capacity,
    );
    if (!nextTray) {
      Alert.alert(
        'Kaset Kapasitesi Yetersiz',
        `${activeTray.label} içinde yalnızca ${remaining} boş yer kaldı (${pairs.length} ek için yeni kaset ekleyin).`,
      );
      return;
    }

    Alert.alert(
      'Kaset Kapasitesi Aşımı',
      `${activeTray.label} içinde ${remaining} boş yer var, ${pairs.length} ek yapılacak.`,
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: `Hepsini ${nextTray.label}'e Al`,
          onPress: () => doCommit(pairs.map((p) => ({ pair: p, trayGuid: nextTray.cassetteGuid }))),
        },
        ...(remaining > 0
          ? [
              {
                text: `${remaining} → ${activeTray.label}, ${pairs.length - remaining} → ${nextTray.label}`,
                onPress: () =>
                  doCommit(
                    pairs.map((p, idx) => ({
                      pair: p,
                      trayGuid: idx < remaining ? activeTray.cassetteGuid : nextTray.cassetteGuid,
                    })),
                  ),
              },
            ]
          : []),
      ],
    );
  };

  const renderStatusPickerModal = () => (
    <Modal
      visible={statusPickerEnclosure != null}
      transparent
      animationType="fade"
      onRequestClose={() => setStatusPickerEnclosure(null)}
    >
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
          <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Fiber Kayıt Durumu Seçin</Text>
          {statusPickerEnclosure ? (
            <Text style={{ fontSize: 12, color: colors.onSurfaceVariant }} numberOfLines={1}>
              {statusPickerEnclosure.name} ({statusPickerEnclosure.code})
            </Text>
          ) : null}
          <View style={{ gap: 8, marginTop: 4 }}>
            {recordStatuses.map((st) => {
              const current = (statusPickerEnclosure?.recordStatus || 'ACIK').toUpperCase();
              const isSelected = current === st.code.toUpperCase();
              return (
                <TouchableOpacity
                  key={st.code}
                  onPress={() => {
                    if (statusPickerEnclosure) {
                      void handleUpdateFiberStatus(statusPickerEnclosure, st.code);
                    }
                  }}
                  style={[
                    styles.filterChip,
                    {
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      paddingHorizontal: 12,
                      backgroundColor: isSelected ? `${st.colorHex}22` : colors.surfaceVariant,
                      borderColor: isSelected ? st.colorHex : colors.outline,
                    },
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: st.colorHex }} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.onSurface, fontWeight: '800', fontSize: 13 }}>{st.name}</Text>
                      <Text style={{ color: colors.onSurfaceVariant, fontSize: 11 }}>
                        {st.code}
                        {!st.includeInMobileSync ? ' • Mobil listeden gizlenir' : ''}
                      </Text>
                    </View>
                  </View>
                  {isSelected ? <MaterialIcons name="check" size={18} color={st.colorHex} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={{ marginTop: 8 }}>
            <ActionButton label="Kapat" variant="secondary" onPress={() => setStatusPickerEnclosure(null)} />
          </View>
        </View>
      </View>
    </Modal>
  );

  // ==================== LEVEL 0: MAP-FIRST + LIST SHEET ====================
  if (!activeEnclosure || locationMode !== 'NONE') {
    const filteredList = enclosures.filter((e) => {
      if (listFilter !== 'ALL' && e.enclosureType !== listFilter) return false;
      if (listSearch.trim()) {
        const q = listSearch.trim().toLowerCase();
        return e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
      }
      return true;
    });

    const selectedMapEnc = selectedMapGuid
      ? enclosures.find((e) => e.enclosureGuid === selectedMapGuid) ?? null
      : null;

    const isPicking = locationMode !== 'NONE';

    const visibleFiberMapRecords = enclosureMapRecords.filter((r) => {
      if (r.origin === 'LOCAL_PENDING' && !showPendingLayer) return false;
      if (r.taskTypeCode === 'FIBER_CLOSURE' && !showClosureLayer) return false;
      if (r.taskTypeCode === 'FIBER_ODF' && !showOdfLayer) return false;
      return true;
    });

    const coordBadgeText =
      locationState.latitude != null && locationState.longitude != null
        ? `${locationState.latitude.toFixed(5)}, ${locationState.longitude.toFixed(5)}${
            locationState.horizontalAccuracyMeters != null
              ? ` (±${Math.round(locationState.horizontalAccuracyMeters)}m)`
              : ''
          }`
        : 'GPS konumu bekleniyor...';

    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <CaptureLocationMap
          tileUrlTemplate={appConfig.mapTileUrlTemplate}
          defaultCenterLat={appConfig.mapDefaultCenterLat}
          defaultCenterLon={appConfig.mapDefaultCenterLon}
          liveLatitude={locationState.latitude}
          liveLongitude={locationState.longitude}
          liveAccuracyMeters={locationState.horizontalAccuracyMeters}
          showLiveLocation={showLiveLayer}
          photos={[]}
          manualLatitude={isPicking && fiberDrawMode === 'POINT' ? (pickedCoords?.lat ?? null) : null}
          manualLongitude={isPicking && fiberDrawMode === 'POINT' ? (pickedCoords?.lon ?? null) : null}
          anchorLatitude={deviceAnchor?.latitude ?? null}
          anchorLongitude={deviceAnchor?.longitude ?? null}
          maxManualDistanceMeters={appConfig.maxManualLocationDistanceMeters}
          drawMode={fiberDrawMode}
          draftVertices={isPicking ? fiberDraftVertices : []}
          records={visibleFiberMapRecords}
          taskTypes={FIBER_MAP_TASK_TYPES}
          selectedRecordGuid={selectedMapGuid}
          editMode={isPicking}
          bottomOcclusionFraction={listSheetOpen ? 0.58 : selectedMapEnc ? 0.24 : 0}
          zoomButtonsBottomOffset={listSheetOpen ? 16 : selectedMapEnc ? 164 : 20}
          onFetchNearby={() => void handlePullFromServer()}
          isFetchingNearby={isPullingRemote}
          onManualLocationPicked={handleFiberManualPick}
          onSelectRecord={(guid) => {
            if (!isPicking) {
              setSelectedMapGuid(guid);
              setListSheetOpen(false);
            }
          }}
        />

        {/* Top Floating Bar — identical to Harita (FieldCaptureScreen) */}
        {isPicking ? (
          <View
            style={[
              styles.editTopCard,
              { backgroundColor: `${colors.surface}F2`, borderColor: `${SIGNAL_RED}B3` },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.editTitle, { color: colors.onSurface }]}>
                {fiberDrawMode === 'POINT'
                  ? locationMode === 'CREATE'
                    ? 'Haritadan Konum Seçin'
                    : 'Konumu Düzenleyin'
                  : fiberDrawMode === 'LINESTRING'
                    ? `Çizgi Çizin (${fiberDraftVertices.length} nokta • ${fiberShapeMetrics.lengthMeters}m)`
                    : `Alan Çizin (${fiberDraftVertices.length} köşe • ${fiberShapeMetrics.areaSqMeters} m²)`}
              </Text>
              {allowedFiberGeoms.length > 1 ? (
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 5, marginBottom: 4 }}>
                  {allowedFiberGeoms.map((g) => {
                    const active = fiberDrawMode === g;
                    const lbl = g === 'POINT' ? 'Nokta' : g === 'LINESTRING' ? 'Çizgi' : 'Alan';
                    return (
                      <TouchableOpacity
                        key={g}
                        onPress={() => {
                          setFiberDrawMode(g);
                          setFiberDraftVertices([]);
                        }}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                          borderRadius: 999,
                          backgroundColor: active ? colors.primary : colors.surfaceVariant,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: active ? colors.onPrimary : colors.onSurfaceVariant,
                          }}
                        >
                          {lbl}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
              <Text style={[styles.editCoords, { color: fiberDrawMode === 'POINT' && pickedCoordsCheck && !pickedCoordsCheck.ok ? SIGNAL_RED : colors.onSurfaceVariant }]}>
                {fiberDrawMode === 'POINT'
                  ? pickedCoords
                    ? `${pickedCoords.lat.toFixed(5)}, ${pickedCoords.lon.toFixed(5)}${
                        pickedCoordsCheck?.distanceMeters != null
                          ? ` • ${pickedCoordsCheck.distanceMeters}m${appConfig.maxManualLocationDistanceMeters > 0 ? ` / maks. ${appConfig.maxManualLocationDistanceMeters}m` : ''}`
                          : ''
                      }`
                    : appConfig.maxManualLocationDistanceMeters > 0
                      ? `Mevcut konumdan maks. ${appConfig.maxManualLocationDistanceMeters}m içinde dokunun`
                      : 'İstediğiniz noktaya dokunun'
                  : fiberDrawMode === 'LINESTRING'
                    ? `En az 2 nokta ekleyin${appConfig.maxManualLocationDistanceMeters > 0 ? ` (≤ ${appConfig.maxManualLocationDistanceMeters}m)` : ''}`
                    : `En az 3 köşe ekleyin${appConfig.maxManualLocationDistanceMeters > 0 ? ` (≤ ${appConfig.maxManualLocationDistanceMeters}m)` : ''}`}
              </Text>
            </View>
            {fiberDrawMode !== 'POINT' && fiberDraftVertices.length > 0 ? (
              <TouchableOpacity
                style={[styles.cancelEditBtn, { borderColor: colors.outline }]}
                onPress={() => setFiberDraftVertices((prev) => prev.slice(0, -1))}
              >
                <MaterialIcons name="undo" size={14} color={colors.onSurface} />
              </TouchableOpacity>
            ) : null}
            {fiberDrawMode === 'POINT' && locationState.latitude != null && locationState.longitude != null ? (
              <TouchableOpacity
                style={[styles.cancelEditBtn, { borderColor: colors.outline }]}
                onPress={() =>
                  setPickedCoords({ lat: locationState.latitude!, lon: locationState.longitude! })
                }
              >
                <MaterialIcons name="gps-fixed" size={14} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              disabled={!canConfirmFiberShape}
              style={[
                styles.confirmBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: canConfirmFiberShape ? 1 : 0.45,
                },
              ]}
              onPress={() => void handleConfirmLocation()}
            >
              <MaterialIcons name="check" size={16} color={colors.onPrimary} />
              <Text style={[styles.confirmBtnText, { color: colors.onPrimary }]}>Tamam</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.cancelEditBtn, { borderColor: colors.outline }]}
              onPress={() => {
                const wasReturn = returnToWorkspaceAfterRelocate && relocatingGuid;
                setLocationMode('NONE');
                setRelocatingGuid(null);
                if (wasReturn) setActiveEnclosureGuid(wasReturn);
              }}
            >
              <Text style={[styles.cancelEditText, { color: colors.onSurface }]}>Vazgeç</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.topLeftStack}>
            <View
              style={[
                styles.coordPill,
                { backgroundColor: `${colors.surface}E6`, borderColor: `${colors.outline}66` },
              ]}
            >
              <MaterialIcons
                name="location-on"
                size={16}
                color={locationState.latitude != null ? SIGNAL_GREEN : SIGNAL_AMBER}
              />
              <Text style={[styles.coordPillText, { color: colors.onSurface }]} numberOfLines={1}>
                {coordBadgeText}
              </Text>
            </View>
            <View
              style={[
                styles.legendPill,
                { backgroundColor: `${colors.surface}E0`, borderColor: `${colors.outline}55` },
              ]}
            >
              {[
                { color: '#0284C7', label: 'Konumum', active: showLiveLayer, toggle: () => setShowLiveLayer((v) => !v) },
                { color: '#0284C7', label: 'Closure', active: showClosureLayer, toggle: () => setShowClosureLayer((v) => !v) },
                { color: '#8B5CF6', label: 'OFDC/OFSD', active: showOdfLayer, toggle: () => setShowOdfLayer((v) => !v) },
                { color: SIGNAL_AMBER, label: 'Bekleyen', active: showPendingLayer, toggle: () => setShowPendingLayer((v) => !v) },
              ].map((chip) => (
                <TouchableOpacity
                  key={chip.label}
                  onPress={chip.toggle}
                  style={[styles.layerChip, !chip.active && { opacity: 0.4 }]}
                >
                  <View style={[styles.layerDot, { backgroundColor: chip.color }]} />
                  <Text style={[styles.layerChipText, { color: colors.onSurface }]}>{chip.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Selected Map Pin Quick Card — compact, docked left of the bottom-right FAB stack */}
        {!isPicking && !listSheetOpen && selectedMapEnc ? (
          <View style={[styles.selectedPinCard, { backgroundColor: `${colors.surface}F4`, borderColor: colors.primary }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <PillBadge
                label={selectedMapEnc.enclosureType === 'ODF' ? 'OFDC' : 'EK'}
                color={selectedMapEnc.enclosureType === 'ODF' ? '#8B5CF6' : colors.primary}
              />
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.onSurface, flex: 1 }} numberOfLines={1}>
                {selectedMapEnc.name}
              </Text>
              {(() => {
                const st = resolveFiberStatusDef(selectedMapEnc.recordStatus);
                return (
                  <TouchableOpacity
                    disabled={!userAccess.canChangeRecordStatus}
                    onPress={() => setStatusPickerEnclosure(selectedMapEnc)}
                  >
                    <PillBadge label={st.name} color={st.colorHex} />
                  </TouchableOpacity>
                );
              })()}
              <TouchableOpacity onPress={() => setSelectedMapGuid(null)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                <MaterialIcons name="close" size={16} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }} numberOfLines={1}>
              {selectedMapEnc.code} • {selectedMapEnc.cables.length}K • {selectedMapEnc.connections.length} Ek
            </Text>
            <View style={{ flexDirection: 'row', gap: 5 }}>
              <TouchableOpacity
                onPress={() => openWorkspace(selectedMapEnc)}
                style={[styles.pinActionBtn, { backgroundColor: colors.primary, flex: 1 }]}
              >
                <MaterialIcons name="edit" size={14} color="#fff" />
                <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }} numberOfLines={1}>Aç</Text>
              </TouchableOpacity>
              {canEditSavedFiberLocation ? (
                <TouchableOpacity
                  onPress={() => startRelocateOnMap(selectedMapEnc, false)}
                  accessibilityLabel="Konum Düzenle"
                  style={[styles.pinIconBtn, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, borderWidth: 1 }]}
                >
                  <MaterialIcons name="edit-location-alt" size={15} color={colors.onSurface} />
                </TouchableOpacity>
              ) : null}
              {selectedMapEnc.syncStatus !== 'SYNCED' ? (
                <TouchableOpacity
                  disabled={isSyncing}
                  accessibilityLabel="Sunucuya Aktar"
                  onPress={() => void handleSyncEnclosure(selectedMapEnc)}
                  style={[
                    styles.pinIconBtn,
                    { backgroundColor: SIGNAL_AMBER },
                  ]}
                >
                  <MaterialIcons name="cloud-upload" size={15} color="#fff" />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* Slide-up List Sheet over Map */}
        {!isPicking && listSheetOpen ? (
          <View style={[styles.listSheet, { backgroundColor: colors.surface, borderTopColor: colors.outline }]}>
            <View style={[styles.listSheetHead, { borderBottomColor: colors.outline }]}>
              <TextInput
                value={listSearch}
                onChangeText={setListSearch}
                placeholder="Ek kutusu / ODF ara..."
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.searchInput, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              {(() => {
                const pendingList = enclosures.filter((e) => e.syncStatus !== 'SYNCED');
                if (pendingList.length === 0) return null;
                return (
                  <TouchableOpacity
                    disabled={isSyncing}
                    onPress={() => {
                      void (async () => {
                        for (const item of pendingList) {
                          await handleSyncEnclosure(item);
                        }
                      })();
                    }}
                    style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}
                  >
                    {isSyncing ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <MaterialIcons name="cloud-upload" size={16} color="#fff" />
                    )}
                    <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>
                      Aktar ({pendingList.length})
                    </Text>
                  </TouchableOpacity>
                );
              })()}
              <TouchableOpacity onPress={() => setListSheetOpen(false)} style={styles.iconBtn}>
                <MaterialIcons name="keyboard-arrow-down" size={24} color={colors.onSurface} />
              </TouchableOpacity>
            </View>
            <View style={[styles.chipRow, { paddingHorizontal: 10, paddingVertical: 6 }]}>
              {(['ALL', 'CLOSURE', 'ODF'] as const).map((f) => (
                <TouchableOpacity
                  key={f}
                  onPress={() => setListFilter(f)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: listFilter === f ? colors.primary : colors.surfaceVariant,
                      borderColor: listFilter === f ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <Text style={{ color: listFilter === f ? colors.onPrimary : colors.onSurface, fontSize: 11, fontWeight: '700' }}>
                    {f === 'ALL' ? `Tümü (${enclosures.length})` : f === 'CLOSURE' ? 'Closure' : 'OFDC / OFSD'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <FlatList
              data={filteredList}
              keyExtractor={(item) => item.enclosureGuid}
              contentContainerStyle={{ padding: 10, gap: 8, paddingBottom: 24 }}
              ListEmptyComponent={
                <View style={{ alignItems: 'center', padding: 24, gap: 6 }}>
                  <MaterialIcons name="cable" size={32} color={colors.primary} />
                  <Text style={{ color: colors.onSurface, fontWeight: '700' }}>Henüz Fiber Ek / ODF Kaydı Yok</Text>
                  <Text style={{ color: colors.onSurfaceVariant, fontSize: 11.5, textAlign: 'center' }}>
                    Haritada "+ Ekle" ile konum seçip yeni kayıt başlatın veya sağ üstteki yenileme ikonundan "Konumundakileri Getir" ile mevcut kayıtları indirin.
                  </Text>
                </View>
              }
              renderItem={({ item }) => {
                const spliceCount = item.connections.filter((c) => c.connType === 'SPLICE').length;
                const parkCount = item.connections.filter((c) => c.connType === 'PARKED').length;
                const photos = item.photos ?? [];
                const firstPhoto = photos[0] ?? null;
                const thumbUri = firstPhoto
                  ? firstPhoto.localUri && firstPhoto.localUri.startsWith('file://')
                    ? firstPhoto.localUri
                    : cachedRemotePhotoUris[firstPhoto.photoGuid] ?? null
                  : null;
                return (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => openWorkspace(item)}
                    style={[styles.encCard, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline }]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      {/* Small Photo Thumbnail matching Harita Listele */}
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          if (firstPhoto && !thumbUri) {
                            void ensurePhotoCached(firstPhoto);
                          } else {
                            openWorkspace(item);
                          }
                        }}
                        style={[
                          styles.listThumbBox,
                          { backgroundColor: colors.surface, borderColor: colors.outline },
                        ]}
                      >
                        {thumbUri ? (
                          <Image source={{ uri: thumbUri }} style={styles.listThumbImg} />
                        ) : firstPhoto && loadingPhotoGuid === firstPhoto.photoGuid ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <MaterialIcons
                            name={firstPhoto ? 'cloud-download' : 'photo-camera'}
                            size={20}
                            color={firstPhoto ? colors.primary : colors.onSurfaceVariant}
                          />
                        )}
                        {photos.length > 0 ? (
                          <View style={styles.listThumbCount}>
                            <Text style={{ color: '#fff', fontSize: 9, fontWeight: '800' }}>
                              {photos.length}
                            </Text>
                          </View>
                        ) : null}
                      </TouchableOpacity>

                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <PillBadge
                            label={
                              item.enclosureType === 'ODF'
                                ? `OFDC${item.rackHeightU ? ` ${item.rackHeightU}U` : ''}`
                                : 'CLOSURE'
                            }
                            color={item.enclosureType === 'ODF' ? '#8B5CF6' : colors.primary}
                          />
                          <Text style={[styles.encTitle, { color: colors.onSurface, flex: 1 }]} numberOfLines={1}>
                            {item.name}
                          </Text>
                          {(() => {
                            const st = resolveFiberStatusDef(item.recordStatus);
                            return (
                              <TouchableOpacity
                                disabled={!userAccess.canChangeRecordStatus}
                                onPress={() => setStatusPickerEnclosure(item)}
                              >
                                <PillBadge label={st.name} color={st.colorHex} />
                              </TouchableOpacity>
                            );
                          })()}
                          <PillBadge
                            label={item.syncStatus === 'SYNCED' ? 'Aktarıldı' : 'Bekliyor'}
                            color={item.syncStatus === 'SYNCED' ? SIGNAL_GREEN : SIGNAL_AMBER}
                          />
                        </View>
                        <Text style={{ color: colors.onSurfaceVariant, fontSize: 11.5 }} numberOfLines={1}>
                          {item.code} • {item.cassettes.length} Kaset • {item.cables.length} Kablo • {spliceCount} Ek • {parkCount} Park
                        </Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                      {canEditSavedFiberLocation ? (
                        <TouchableOpacity
                          onPress={() => startRelocateOnMap(item, false)}
                          style={[styles.smChip, { backgroundColor: colors.surface, borderColor: colors.outline }]}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.onSurface }}>Konum Düzenle</Text>
                        </TouchableOpacity>
                      ) : null}
                      {item.syncStatus !== 'SYNCED' ? (
                        <TouchableOpacity
                          onPress={() => void handleSyncEnclosure(item)}
                          style={[styles.smChip, { backgroundColor: colors.surface, borderColor: colors.primary }]}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.primary }}>Aktar</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        onPress={() => confirmDeleteEnclosure(item)}
                        style={[styles.smChip, { backgroundColor: colors.surface, borderColor: SIGNAL_RED, marginLeft: 'auto' }]}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: SIGNAL_RED }}>Sil</Text>
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        ) : null}

        {/* Bottom-Right Floating Action Stack — identical to Harita (FieldCaptureScreen) */}
        {!isPicking && !listSheetOpen ? (
          <View style={styles.fabStack}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={startCreateOnMap}
              style={[styles.fab, { backgroundColor: colors.primary }]}
            >
              <MaterialIcons name="add" size={22} color={colors.onPrimary} />
              <Text style={[styles.fabText, { color: colors.onPrimary }]}>Ekle</Text>
            </TouchableOpacity>
            {enclosures.length === 0 ? (
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isPullingRemote}
                onPress={() => void handlePullFromServer()}
                style={[
                  styles.fabSecondary,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.outline,
                    opacity: isPullingRemote ? 0.7 : 1,
                  },
                ]}
              >
                {isPullingRemote ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <MaterialIcons name="refresh" size={20} color={colors.primary} />
                )}
                <Text style={[styles.fabSecondaryText, { color: colors.onSurface }]}>
                  Konumundakileri Getir
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  setSelectedMapGuid(null);
                  setListSheetOpen(true);
                }}
                style={[
                  styles.fabSecondary,
                  { backgroundColor: colors.surface, borderColor: colors.outline },
                ]}
              >
                <MaterialIcons name="list-alt" size={20} color={colors.primary} />
                <Text style={[styles.fabSecondaryText, { color: colors.onSurface }]}>
                  Listele ({enclosures.length})
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}

        {/* Create Enclosure Info Modal (opens right after confirming location on map) */}
        <Modal visible={newEncModal} transparent animationType="fade" onRequestClose={() => setNewEncModal(false)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Yeni Fiber Ek Kutusu / OFDC-OFSD</Text>
              {pickedCoords ? (
                <Text style={{ fontSize: 11, color: SIGNAL_GREEN, fontWeight: '700' }}>
                  Seçilen Konum: {pickedCoords.lat.toFixed(6)}, {pickedCoords.lon.toFixed(6)}
                </Text>
              ) : null}
              <View style={styles.chipRow}>
                {(['CLOSURE', 'ODF'] as const).map((t) => (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setNewEncType(t)}
                    style={[
                      styles.filterChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        backgroundColor: newEncType === t ? colors.primary : colors.surfaceVariant,
                        borderColor: newEncType === t ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: newEncType === t ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 12 }}>
                      {t === 'CLOSURE' ? 'Ek Kutusu (Closure)' : 'OFDC / OFSD'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {newEncType === 'ODF' ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                    Kabin Yüksekliği (U)
                  </Text>
                  <View style={styles.chipRow}>
                    {ofdcHeightOptions.map((opt) => {
                      const active = newEncHeightU === opt.heightU;
                      return (
                        <TouchableOpacity
                          key={opt.heightU}
                          onPress={() => setNewEncHeightU(opt.heightU)}
                          style={[
                            styles.filterChip,
                            {
                              backgroundColor: active ? '#8B5CF6' : colors.surfaceVariant,
                              borderColor: active ? '#8B5CF6' : colors.outline,
                            },
                          ]}
                        >
                          <Text style={{ color: active ? '#fff' : colors.onSurface, fontWeight: '800', fontSize: 12 }}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      value={newEncFloorName}
                      onChangeText={setNewEncFloorName}
                      placeholder="Bulunduğu Kat (opsiyonel)"
                      placeholderTextColor={colors.onSurfaceVariant}
                      style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                    />
                    <TextInput
                      value={newEncRoomName}
                      onChangeText={setNewEncRoomName}
                      placeholder="Salon Adı (opsiyonel)"
                      placeholderTextColor={colors.onSurfaceVariant}
                      style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                    />
                  </View>
                </View>
              ) : null}
              <TextInput
                value={newEncCode}
                onChangeText={setNewEncCode}
                placeholder={newEncType === 'ODF' ? 'Kod (Örn: OFDC-ANK-01)' : 'Kod (Örn: EK-ANK-042)'}
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <TextInput
                value={newEncName}
                onChangeText={setNewEncName}
                placeholder="Ad / Lokasyon Açıklaması"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <TextInput
                value={newEncNotes}
                onChangeText={setNewEncNotes}
                placeholder="Notlar (opsiyonel)"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ActionButton label="İptal" variant="secondary" onPress={() => setNewEncModal(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <ActionButton label="Oluştur" onPress={() => void handleCreateEnclosure()} />
                </View>
              </View>
            </View>
          </View>
        </Modal>
        {renderStatusPickerModal()}
      </View>
    );
  }

  // ==================== LEVEL 1: ENCLOSURE WORKSPACE ====================
  const renderBufferTubeStrip = (
    side: 'LEFT' | 'RIGHT',
    group: RailGroup | null,
    allRows: RailRowItem[],
    selectedTube: number | 'ALL',
    onSelectTube: (t: number | 'ALL') => void,
  ) => {
    if (!group || group.kind !== 'CABLE_FIBER' || !group.cable) return null;
    const availableTubes = Array.from({ length: Math.max(1, group.cable.tubesCount) }, (_, i) => i + 1).filter(
      (tNo) => allRows.some((r) => r.tubeNo === tNo),
    );
    const totalUsed = allRows.filter((r) => connectionMap.has(r.key)).length;

    let label = `Tümü (${totalUsed}/${allRows.length})`;
    let dotColor: string | null = null;
    let dotBorder: string | null = null;
    let isComplete = false;

    if (selectedTube !== 'ALL') {
      const tRows = allRows.filter((r) => r.tubeNo === selectedTube);
      const usedCount = tRows.filter((r) => connectionMap.has(r.key)).length;
      isComplete = tRows.length > 0 && usedCount === tRows.length;
      const tc = resolveFiberColor(fiberColorStandards, group.cable.colorStandardCode, selectedTube);
      dotColor = tc.hexColor;
      dotBorder = tc.borderColor ?? null;
      label = `T${selectedTube} ${tc.shortCode} ${usedCount}/${tRows.length}${isComplete ? ' ✓' : ''}`;
    }

    const cycleOptions: Array<number | 'ALL'> = ['ALL', ...availableTubes];
    const curIdx = cycleOptions.indexOf(selectedTube);
    const stepTube = (delta: number) => {
      if (cycleOptions.length <= 1) return;
      const nextIdx = (curIdx + delta + cycleOptions.length) % cycleOptions.length;
      onSelectTube(cycleOptions[nextIdx]);
    };

    return (
      <View style={[styles.tubeComboRow, { backgroundColor: colors.surfaceVariant, borderBottomColor: colors.outline }]}>
        {cycleOptions.length > 2 ? (
          <TouchableOpacity onPress={() => stepTube(-1)} style={styles.tubeStepBtn}>
            <MaterialIcons name="chevron-left" size={16} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setTubePickerSide(side)}
          style={[
            styles.tubeComboBtn,
            {
              backgroundColor: colors.surface,
              borderColor: isComplete ? SIGNAL_GREEN : colors.outline,
            },
          ]}
        >
          {dotColor ? (
            <View
              style={[
                styles.tubeDotSm,
                { backgroundColor: dotColor, borderColor: dotBorder ?? 'transparent' },
              ]}
            />
          ) : (
            <MaterialIcons name="layers" size={12} color={colors.primary} />
          )}
          <Text
            style={{ fontSize: 10.5, fontWeight: '800', color: colors.onSurface, flex: 1 }}
            numberOfLines={1}
          >
            {label}
          </Text>
          <MaterialIcons name="arrow-drop-down" size={16} color={colors.primary} />
        </TouchableOpacity>
        {cycleOptions.length > 2 ? (
          <TouchableOpacity onPress={() => stepTube(1)} style={styles.tubeStepBtn}>
            <MaterialIcons name="chevron-right" size={16} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  const renderFiberPill = (side: 'LEFT' | 'RIGHT', row: RailRowItem) => {
    const conn = connectionMap.get(row.key);
    const isSelected =
      (side === 'LEFT' && selectedLeft && endpointKey(selectedLeft) === row.key) ||
      (side === 'RIGHT' && selectedRight && endpointKey(selectedRight) === row.key);
    const isHighlighted = conn != null && highlightedConnGuid === conn.connectionGuid;

    let partnerText: string | null = null;
    if (conn) {
      if (conn.connType === 'PARKED') {
        partnerText = `PARK (${conn.parkStatus ?? 'SPARE'})`;
      } else {
        const isA = endpointKey({ kind: conn.aKind, refId: conn.aRefId, subIdx: conn.aSubIdx, side: conn.aSide }) === row.key;
        const tray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === conn.cassetteGuid);
        const trayTag = tray ? ` [K${tray.sequenceNo}]` : '';
        partnerText =
          isA && conn.bKind && conn.bRefId && conn.bSubIdx != null
            ? `→ ${describeEndpointShort(conn.bKind, conn.bRefId, conn.bSubIdx, conn.bSide)}${trayTag}`
            : `→ ${describeEndpointShort(conn.aKind, conn.aRefId, conn.aSubIdx, conn.aSide)}${trayTag}`;
      }
    }

    const fc = row.fiberColor;
    const tc = row.tubeColor;
    const isBk = fc?.shortCode === 'BK';
    const isWh = fc?.shortCode === 'WH';
    const pillBg = isWh ? '#F8FAFC' : fc?.hexColor ?? colors.surfaceVariant;
    const pillBorder = isBk ? '#CBD5E1' : isWh ? '#475569' : fc?.borderColor ?? fc?.hexColor ?? colors.outline;
    const pillBorderW = isBk || isWh ? 2 : 1;
    const isPatch = conn?.connType === 'PATCH';
    const connAccent = conn?.connType === 'PARKED' ? SIGNAL_AMBER : isPatch ? '#8B5CF6' : SIGNAL_GREEN;

    return (
      <TouchableOpacity
        key={row.key}
        activeOpacity={0.75}
        onPress={() => handleTapRailRow(side, row)}
        style={[
          styles.fiberRow,
          {
            height: FIBER_ROW_HEIGHT,
            backgroundColor: isHighlighted
              ? `${connAccent}24`
              : isSelected
                ? `${colors.primary}26`
                : conn
                  ? `${colors.surface}CC`
                  : colors.surface,
            borderColor: isHighlighted
              ? connAccent
              : isSelected
                ? colors.primary
                : conn
                  ? `${connAccent}99`
                  : colors.outline,
            borderWidth: isSelected || isHighlighted ? 2 : 1,
            borderStyle: conn?.connType === 'PARKED' || isPatch ? 'dashed' : 'solid',
          },
        ]}
      >
        {/* 5px Left Buffer Tube Accent Bar */}
        <View
          style={[
            styles.tubeAccentBar,
            {
              backgroundColor: tc?.hexColor ?? colors.primary,
              borderColor: tc?.shortCode === 'BK' ? '#CBD5E1' : tc?.shortCode === 'WH' ? '#475569' : tc?.borderColor ?? 'transparent',
            },
          ]}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View
              style={[
                styles.fiberPill,
                {
                  backgroundColor: pillBg,
                  borderColor: pillBorder,
                  borderWidth: pillBorderW,
                  opacity: conn && !isHighlighted ? 0.82 : 1,
                },
              ]}
            >
              {fc?.hasStripe ? (
                <View style={[styles.stripeLine, { backgroundColor: fc.stripeColor || '#111827' }]} />
              ) : null}
              <Text
                style={[styles.fiberPillText, { color: isWh ? '#0F172A' : isBk ? '#FFFFFF' : fc?.textColor ?? colors.onSurface }]}
                numberOfLines={1}
              >
                {row.label}
              </Text>
            </View>
            {conn ? (
              <MaterialIcons
                name={conn.connType === 'PARKED' ? 'pause-circle-filled' : isPatch ? 'swap-horiz' : 'link'}
                size={13}
                color={connAccent}
              />
            ) : row.subText ? (
              <Text style={{ fontSize: 9.5, fontWeight: '700', color: colors.onSurfaceVariant }} numberOfLines={1}>
                {row.subText}
              </Text>
            ) : null}
          </View>
          {partnerText ? (
            <Text
              style={{
                fontSize: 9.5,
                fontWeight: '700',
                color: connAccent,
              }}
              numberOfLines={1}
            >
              {partnerText}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const activeTray =
    activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid) ??
    activeEnclosure.cassettes[0] ??
    null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Workspace Header with Explicit Kaydet + Aktar + Edit Info */}
      <View style={[styles.wsHeader, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
        <TouchableOpacity onPress={handleCloseWorkspace} style={styles.iconBtn}>
          <MaterialIcons name="arrow-back" size={22} color={colors.onSurface} />
        </TouchableOpacity>
        <TouchableOpacity
          style={{ flex: 1 }}
          onPress={() => {
            setEditEncCode(activeEnclosure.code);
            setEditEncName(activeEnclosure.name);
            setEditEncType(activeEnclosure.enclosureType);
            setEditEncHeightU(activeEnclosure.rackHeightU ?? ofdcHeightOptions[ofdcHeightOptions.length - 1]?.heightU ?? 42);
            setEditEncFloorName(activeEnclosure.floorName ?? '');
            setEditEncRoomName(activeEnclosure.roomName ?? '');
            setEditEncNotes(activeEnclosure.notes ?? '');
            setEditEncModal(true);
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.onSurface, flexShrink: 1 }} numberOfLines={1}>
              {activeEnclosure.name}
            </Text>
            <MaterialIcons name="edit" size={14} color={colors.primary} />
            {(() => {
              const st = resolveFiberStatusDef(activeEnclosure.recordStatus);
              return (
                <TouchableOpacity
                  disabled={!userAccess.canChangeRecordStatus}
                  onPress={() => setStatusPickerEnclosure(activeEnclosure)}
                >
                  <PillBadge label={st.name} color={st.colorHex} />
                </TouchableOpacity>
              );
            })()}
          </View>
          <Text style={{ fontSize: 10.5, color: isDirty ? SIGNAL_AMBER : colors.onSurfaceVariant }} numberOfLines={1}>
            {isDirty ? '● Kaydedilmemiş • ' : ''}
            {activeEnclosure.code}
            {activeEnclosure.floorName ? ` • ${activeEnclosure.floorName}` : ''}
            {activeEnclosure.roomName ? ` / ${activeEnclosure.roomName}` : ''}
            {` • ${activeEnclosure.connections.length} Bağlantı`}
          </Text>
        </TouchableOpacity>

        {/* Explicit Save Button */}
        <TouchableOpacity
          onPress={() => void handleSaveWorking(false)}
          style={[
            styles.headerCompactBtn,
            {
              backgroundColor: isDirty ? SIGNAL_AMBER : colors.surfaceVariant,
              borderColor: isDirty ? SIGNAL_AMBER : colors.outline,
            },
          ]}
        >
          <MaterialIcons name="save" size={15} color={isDirty ? '#111827' : colors.onSurface} />
          <Text style={{ color: isDirty ? '#111827' : colors.onSurface, fontSize: 11, fontWeight: '800' }}>
            Kaydet
          </Text>
        </TouchableOpacity>

        {/* Sync Button — hidden when already SYNCED and no unsaved changes */}
        {activeEnclosure.syncStatus !== 'SYNCED' || isDirty ? (
          <TouchableOpacity
            disabled={isSyncing}
            onPress={() => void handleSyncEnclosure(activeEnclosure)}
            style={[
              styles.headerCompactBtn,
              {
                backgroundColor: colors.primary,
                borderColor: colors.primary,
              },
            ]}
          >
            {isSyncing ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <MaterialIcons name="cloud-upload" size={15} color="#fff" />
            )}
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Aktar</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* 4 Sub-Tabs: Setup | Splice | Matrix | Diagram */}
      <View style={[styles.subTabBar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
        {([
          { id: 'SETUP', label: '1. Kurulum' },
          { id: 'SPLICE', label: '2. Ek' },
          { id: 'MATRIX', label: `3. Matris (${activeEnclosure.connections.length})` },
          { id: 'DIAGRAM', label: '4. Diyagram' },
        ] as const).map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setWorkspaceTab(t.id)}
            style={[
              styles.subTabBtn,
              workspaceTab === t.id && { borderBottomColor: colors.primary, borderBottomWidth: 2.5 },
            ]}
          >
            <Text
              style={{
                fontSize: 11.5,
                fontWeight: workspaceTab === t.id ? '800' : '600',
                color: workspaceTab === t.id ? colors.primary : colors.onSurfaceVariant,
              }}
              numberOfLines={1}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* SUB-TAB 1: SETUP */}
      {workspaceTab === 'SETUP' ? (
        activeEnclosure.enclosureType === 'ODF' ? (() => {
          const rackMaxU = activeEnclosure.rackHeightU ?? 42;
          const sortedRafs = [...activeEnclosure.odfBlocks].sort(
            (a, b) => (a.startU ?? 9999) - (b.startU ?? 9999),
          );
          const usedU = sortedRafs.reduce(
            (acc, b) => acc + (b.startU && b.endU && b.endU >= b.startU ? b.endU - b.startU + 1 : 0),
            0,
          );
          const photos = activeEnclosure.photos ?? [];
          const minPhotos = Math.max(0, appConfig.fiberMinPhotoCount || 0);
          const photoOk = minPhotos === 0 || photos.length >= minPhotos;

          const openNewRafAtU = (preferredU?: number) => {
            const maxUsedEnd = sortedRafs.reduce((m, b) => Math.max(m, b.endU ?? 0), 0);
            const nextU = preferredU ?? Math.min(rackMaxU, maxUsedEnd + 1);
            setEditingOdfGuid(null);
            setOdfLabel(`ODF Raf ${activeEnclosure.odfBlocks.length + 1}`);
            setOdfShelfType('OFSB');
            setOdfFrame('1');
            setOdfShelf(String(activeEnclosure.odfBlocks.length + 1));
            setOdfStartU(String(nextU));
            setOdfEndU(String(nextU));
            setOdfPortCount('0');
            setOdfConn('SC/UPC');
            setOdfCassetteTotalCap('12');
            setOdfCassetteCap(12);
            setOdfSpeedDialOpen(false);
            setAddOdfModal(true);
          };

          const openNewCable = () => {
            setEditingCableGuid(null);
            setCblLabel(`Kablo ${activeEnclosure.cables.length + 1}`);
            setCblDir(activeEnclosure.cables.length === 0 ? 'IN' : 'OUT');
            setCblFibers('12');
            setCblPerTube('12');
            setCblStd('TIA_598_D');
            setCblPort(null);
            setCblTargetOdfBlockGuid(activeEnclosure.odfBlocks[0]?.blockGuid ?? null);
            setCblNotes('');
            setOdfSpeedDialOpen(false);
            setAddCableModal(true);
          };

          const openNewSplitter = () => {
            setEditingSplitterGuid(null);
            setSplLabel(`Splitter ${activeEnclosure.splitters.length + 1}`);
            setSplTech('PLC');
            setSplRatio('1:8');
            setOdfSpeedDialOpen(false);
            setAddSplitterModal(true);
          };

          // Future-proof extensible Speed-Dial actions list (Choice 2B)
          const speedDialItems: Array<{
            id: string;
            label: string;
            icon: keyof typeof MaterialIcons.glyphMap;
            accent: string;
            onPress: () => void;
          }> = [
            { id: 'ODF_RAF', label: 'ODF Rafı Ekle', icon: 'dns', accent: '#8B5CF6', onPress: () => openNewRafAtU() },
            { id: 'CABLE', label: 'Kablo Ekle', icon: 'cable', accent: '#10B981', onPress: openNewCable },
            { id: 'SPLITTER', label: 'Splitter Ekle', icon: 'call-split', accent: '#0284C7', onPress: openNewSplitter },
          ];

          return (
            <View style={{ flex: 1, position: 'relative' }}>
              {/* Full-Screen Interactive Stil B Donanım Ön Panel Canvas */}
              <OdfCabinetSvgView
                enclosure={activeEnclosure}
                fullScreen
                onSelectShelf={(blockGuid) => {
                  setOdfSpeedDialOpen(false);
                  setOdfPhotoDrawerOpen(false);
                  setInspectedOdfBlockGuid(blockGuid);
                }}
                onSelectCable={(cableGuid) => {
                  const c = activeEnclosure.cables.find((x) => x.cableGuid === cableGuid);
                  if (!c) return;
                  setOdfSpeedDialOpen(false);
                  setEditingCableGuid(c.cableGuid);
                  setCblLabel(c.label);
                  setCblDir(c.direction);
                  setCblFibers(String(c.fiberCount));
                  setCblPerTube(String(c.fibersPerTube));
                  setCblStd(c.colorStandardCode);
                  setCblPort(c.entryPortId ?? null);
                  setCblTargetOdfBlockGuid(c.targetOdfBlockGuid ?? null);
                  setCblNotes(c.notes ?? '');
                  setAddCableModal(true);
                }}
                onSelectSplitter={(splitterGuid) => {
                  const s = activeEnclosure.splitters.find((x) => x.splitterGuid === splitterGuid);
                  if (!s) return;
                  setOdfSpeedDialOpen(false);
                  setEditingSplitterGuid(s.splitterGuid);
                  setSplLabel(s.label);
                  setSplTech(s.tech);
                  setSplRatio(s.ratio);
                  setAddSplitterModal(true);
                }}
                onSelectEmptyU={(u) => openNewRafAtU(u)}
              />

              {/* 1A: Two Separate Floating Glass Pills at Top (Konum left, Fotoğraf right) */}
              <View style={styles.odfFloatTopRow} pointerEvents="box-none">
                <TouchableOpacity
                  activeOpacity={canEditSavedFiberLocation ? 0.85 : 1}
                  disabled={!canEditSavedFiberLocation}
                  onPress={() => startRelocateOnMap(activeEnclosure, true)}
                  style={[
                    styles.odfFloatPill,
                    { backgroundColor: `${colors.surface}EC`, borderColor: colors.outline, maxWidth: '62%' },
                  ]}
                >
                  <MaterialIcons
                    name="location-on"
                    size={15}
                    color={activeEnclosure.latitude != null ? SIGNAL_GREEN : SIGNAL_AMBER}
                  />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: colors.onSurface, flexShrink: 1 }} numberOfLines={1}>
                    {activeEnclosure.latitude != null && activeEnclosure.longitude != null
                      ? `${activeEnclosure.latitude.toFixed(4)}, ${activeEnclosure.longitude.toFixed(4)}`
                      : 'Konum Seç'}
                    {activeEnclosure.floorName ? ` • ${activeEnclosure.floorName}` : ''}
                    {activeEnclosure.roomName ? `/${activeEnclosure.roomName}` : ''}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setOdfSpeedDialOpen(false);
                    setOdfPhotoDrawerOpen((v) => !v);
                  }}
                  style={[
                    styles.odfFloatPill,
                    {
                      backgroundColor: `${colors.surface}EC`,
                      borderColor: photoOk ? colors.outline : SIGNAL_AMBER,
                    },
                  ]}
                >
                  <MaterialIcons name="photo-camera" size={15} color={photoOk ? colors.primary : SIGNAL_AMBER} />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: colors.onSurface }}>
                    Fotoğraf ({photos.length}{minPhotos > 0 ? `/${minPhotos}` : ''})
                  </Text>
                  <MaterialIcons
                    name={odfPhotoDrawerOpen ? 'expand-less' : 'expand-more'}
                    size={16}
                    color={colors.onSurfaceVariant}
                  />
                </TouchableOpacity>
              </View>

              {/* Floating Collapsible Photo Drawer */}
              {odfPhotoDrawerOpen ? (
                <View
                  style={[
                    styles.odfPhotoDrawer,
                    { backgroundColor: `${colors.surface}F7`, borderColor: colors.outline },
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }}>
                        Fotoğraflar ({photos.length})
                      </Text>
                      <PillBadge
                        label={minPhotos > 0 ? `En az ${minPhotos}` : 'Opsiyonel'}
                        color={photoOk ? SIGNAL_GREEN : SIGNAL_AMBER}
                      />
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => setCameraOpen(true)}
                        style={[styles.smBtn, { backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                      >
                        <MaterialIcons name="photo-camera" size={13} color={colors.onPrimary} />
                        <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: 11 }}>Çek</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setOdfPhotoDrawerOpen(false)} style={{ padding: 4 }}>
                        <MaterialIcons name="close" size={18} color={colors.onSurfaceVariant} />
                      </TouchableOpacity>
                    </View>
                  </View>
                  {photos.length === 0 ? (
                    <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                      {minPhotos > 0
                        ? `Kaydetmek için en az ${minPhotos} fotoğraf eklemelisiniz.`
                        : 'İsteğe bağlı olarak ODF kabin fotoğrafı ekleyebilirsiniz.'}
                    </Text>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {photos.map((photo) => {
                        const uri =
                          photo.localUri && photo.localUri.startsWith('file://')
                            ? photo.localUri
                            : cachedRemotePhotoUris[photo.photoGuid] ?? null;
                        return (
                          <View
                            key={photo.photoGuid}
                            style={[styles.setupPhotoCard, { width: 78, height: 82, borderColor: colors.outline, backgroundColor: colors.surfaceVariant }]}
                          >
                            {uri ? (
                              <Image source={{ uri }} style={styles.setupPhotoImg} />
                            ) : (
                              <TouchableOpacity
                                style={styles.setupPhotoPlaceholder}
                                onPress={() => void ensurePhotoCached(photo)}
                              >
                                {loadingPhotoGuid === photo.photoGuid ? (
                                  <ActivityIndicator size="small" color={colors.primary} />
                                ) : (
                                  <MaterialIcons name="cloud-download" size={20} color={colors.primary} />
                                )}
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={styles.removePhotoBtn}
                              onPress={() => {
                                if (photo.localUri && photo.localUri.startsWith('file://')) {
                                  void deleteLocalPhoto(photo.localUri);
                                }
                                mutateWorking({
                                  ...activeEnclosure,
                                  photos: photos.filter((p) => p.photoGuid !== photo.photoGuid),
                                });
                              }}
                            >
                              <MaterialIcons name="close" size={12} color="#fff" />
                            </TouchableOpacity>
                          </View>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
              ) : null}

              {/* Bottom-Left Compact Status / Touch Hint Pill */}
              <View
                style={[
                  styles.odfBottomHint,
                  { backgroundColor: `${colors.surface}EA`, borderColor: colors.outline },
                ]}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.onSurfaceVariant }} numberOfLines={1}>
                  {usedU}U/{rackMaxU}U • {activeEnclosure.odfBlocks.length} Raf • {activeEnclosure.cables.length}K • Düzenlemek için dokunun
                </Text>
              </View>

              {/* 2B: Bottom-Right Speed-Dial + Ekle FAB */}
              <View style={styles.odfSpeedDialWrap} pointerEvents="box-none">
                {odfSpeedDialOpen ? (
                  <View style={{ alignItems: 'flex-end', gap: 8, marginBottom: 4 }}>
                    {speedDialItems.map((item) => (
                      <TouchableOpacity
                        key={item.id}
                        activeOpacity={0.85}
                        onPress={item.onPress}
                        style={[
                          styles.speedDialPill,
                          { backgroundColor: colors.surface, borderColor: item.accent },
                        ]}
                      >
                        <MaterialIcons name={item.icon} size={16} color={item.accent} />
                        <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }}>
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setOdfPhotoDrawerOpen(false);
                    setOdfSpeedDialOpen((v) => !v);
                  }}
                  style={[styles.fab, { backgroundColor: colors.primary }]}
                >
                  <MaterialIcons name={odfSpeedDialOpen ? 'close' : 'add'} size={22} color={colors.onPrimary} />
                  <Text style={[styles.fabText, { color: colors.onPrimary }]}>
                    {odfSpeedDialOpen ? 'Kapat' : 'Ekle'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })() : (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }}>
          {/* Location Card */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <View style={styles.sectionHead}>
                <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>Konum (GeoJSON)</Text>
                {canEditSavedFiberLocation ? (
                  <TouchableOpacity
                    onPress={() => startRelocateOnMap(activeEnclosure, true)}
                    style={[styles.smBtn, { backgroundColor: colors.primary }]}
                  >
                    <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>Haritada Düzenle</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            <Text style={{ color: colors.onSurfaceVariant, fontSize: 12 }}>
              {activeEnclosure.latitude != null && activeEnclosure.longitude != null
                ? `Enlem: ${activeEnclosure.latitude.toFixed(6)} • Boylam: ${activeEnclosure.longitude.toFixed(6)}`
                : 'Konum henüz atanmadı — "Haritada Düzenle" ile seçebilirsiniz.'}
            </Text>
          </View>

          {/* Photos Card (DB-configurable FIBER_MIN_PHOTO_COUNT, shared FIELD_PHOTO & /api/v1/photos/upload) */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                  Fotoğraflar ({activeEnclosure.photos?.length ?? 0})
                </Text>
                <PillBadge
                  label={
                    appConfig.fiberMinPhotoCount > 0
                      ? `En az ${appConfig.fiberMinPhotoCount}`
                      : 'Opsiyonel'
                  }
                  color={
                    appConfig.fiberMinPhotoCount > 0 &&
                    (activeEnclosure.photos?.length ?? 0) < appConfig.fiberMinPhotoCount
                      ? SIGNAL_AMBER
                      : SIGNAL_GREEN
                  }
                />
              </View>
              <TouchableOpacity
                onPress={() => setCameraOpen(true)}
                style={[styles.smBtn, { backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', gap: 4 }]}
              >
                <MaterialIcons name="photo-camera" size={14} color={colors.onPrimary} />
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>Fotoğraf Çek</Text>
              </TouchableOpacity>
            </View>
            {(activeEnclosure.photos?.length ?? 0) === 0 ? (
              <Text style={{ color: colors.onSurfaceVariant, fontSize: 11.5 }}>
                {appConfig.fiberMinPhotoCount > 0
                  ? `Bu kayıt için en az ${appConfig.fiberMinPhotoCount} saha fotoğrafı eklenmelidir.`
                  : 'İsteğe bağlı olarak ek kutusu / ODF fotoğrafı ekleyebilirsiniz.'}
              </Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {(activeEnclosure.photos ?? []).map((photo) => {
                  const uri =
                    photo.localUri && photo.localUri.startsWith('file://')
                      ? photo.localUri
                      : cachedRemotePhotoUris[photo.photoGuid] ?? null;
                  return (
                    <View
                      key={photo.photoGuid}
                      style={[styles.setupPhotoCard, { borderColor: colors.outline, backgroundColor: colors.surfaceVariant }]}
                    >
                      {uri ? (
                        <Image source={{ uri }} style={styles.setupPhotoImg} />
                      ) : (
                        <TouchableOpacity
                          style={styles.setupPhotoPlaceholder}
                          onPress={() => void ensurePhotoCached(photo)}
                        >
                          {loadingPhotoGuid === photo.photoGuid ? (
                            <ActivityIndicator size="small" color={colors.primary} />
                          ) : (
                            <>
                              <MaterialIcons name="cloud-download" size={22} color={colors.primary} />
                              <Text style={{ fontSize: 9.5, fontWeight: '700', color: colors.primary }}>İndir</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.removePhotoBtn}
                        onPress={() => {
                          if (photo.localUri && photo.localUri.startsWith('file://')) {
                            void deleteLocalPhoto(photo.localUri);
                          }
                          mutateWorking({
                            ...activeEnclosure,
                            photos: (activeEnclosure.photos ?? []).filter((p) => p.photoGuid !== photo.photoGuid),
                          });
                        }}
                      >
                        <MaterialIcons name="close" size={13} color="#fff" />
                      </TouchableOpacity>
                      {appConfig.fiberAllowPhotoAnnotation && uri && photo.uploadStatus !== 'UPLOADED' ? (
                        <TouchableOpacity
                          style={[
                            styles.removePhotoBtn,
                            { top: 30, backgroundColor: 'rgba(2,132,199,0.92)' },
                          ]}
                          onPress={() => setAnnotatingFiberPhoto({ photoGuid: photo.photoGuid, uri })}
                        >
                          <MaterialIcons name="edit" size={13} color="#fff" />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </View>

          {/* Cassettes (Closure flat cassette list with delete button) */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                Kasetler / Tepsiler ({activeEnclosure.cassettes.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  const nextSeq = activeEnclosure.cassettes.length + 1;
                  const c: FiberCassette = {
                    cassetteGuid: Crypto.randomUUID(),
                    enclosureGuid: activeEnclosure.enclosureGuid,
                    label: `Kaset ${nextSeq}`,
                    sequenceNo: nextSeq,
                    capacity: 12,
                  };
                  mutateWorking({ ...activeEnclosure, cassettes: [...activeEnclosure.cassettes, c] });
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ Kaset (12)</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.cassettes.map((cas) => {
              const used = activeEnclosure.connections.filter((c) => c.cassetteGuid === cas.cassetteGuid).length;
              return (
                <View key={cas.cassetteGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                  <Text style={{ color: colors.onSurface, fontWeight: '700', flex: 1 }}>
                    {cas.label} • {used}/{cas.capacity} slot
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      const nextCap = cas.capacity === 12 ? 24 : 12;
                      mutateWorking({
                        ...activeEnclosure,
                        cassettes: activeEnclosure.cassettes.map((x) =>
                          x.cassetteGuid === cas.cassetteGuid ? { ...x, capacity: nextCap } : x,
                        ),
                      });
                    }}
                  >
                    <Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: '700' }}>
                      {cas.capacity === 12 ? '24 Yap' : '12 Yap'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      const doRemove = () => {
                        if (used > 0) pushUndo(`${cas.label} ve ${used} ek silindi`, activeEnclosure.connections);
                        mutateWorking({
                          ...activeEnclosure,
                          cassettes: activeEnclosure.cassettes.filter((x) => x.cassetteGuid !== cas.cassetteGuid),
                          connections: activeEnclosure.connections.filter((c) => c.cassetteGuid !== cas.cassetteGuid),
                        });
                      };
                      if (used > 0) {
                        Alert.alert(
                          'Kaseti Sil',
                          `${cas.label} içinde ${used} ek bağlantısı var. Kasetle birlikte bu bağlantılar da silinsin mi?`,
                          [
                            { text: 'Vazgeç', style: 'cancel' },
                            { text: 'Sil', style: 'destructive', onPress: doRemove },
                          ],
                        );
                      } else {
                        doRemove();
                      }
                    }}
                    style={{ padding: 2 }}
                  >
                    <MaterialIcons name="close" size={18} color={SIGNAL_RED} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          {/* Cables */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                Kablolar ({activeEnclosure.cables.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setEditingCableGuid(null);
                  setCblLabel(`Kablo ${activeEnclosure.cables.length + 1}`);
                  setCblDir(activeEnclosure.cables.length === 0 ? 'IN' : 'OUT');
                  setCblFibers('12');
                  setCblPerTube('12');
                  setCblStd('TIA_598_D');
                  setCblPort(null);
                  setCblTargetOdfBlockGuid(activeEnclosure.odfBlocks[0]?.blockGuid ?? null);
                  setCblNotes('');
                  setAddCableModal(true);
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ Kablo Ekle</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.cables.map((c) => {
              const targetRaf = c.targetOdfBlockGuid
                ? activeEnclosure.odfBlocks.find((b) => b.blockGuid === c.targetOdfBlockGuid)
                : null;
              return (
                <View key={c.cableGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => {
                      setEditingCableGuid(c.cableGuid);
                      setCblLabel(c.label);
                      setCblDir(c.direction);
                      setCblFibers(String(c.fiberCount));
                      setCblPerTube(String(c.fibersPerTube));
                      setCblStd(c.colorStandardCode);
                      setCblPort(c.entryPortId ?? null);
                      setCblTargetOdfBlockGuid(c.targetOdfBlockGuid ?? null);
                      setCblNotes(c.notes ?? '');
                      setAddCableModal(true);
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={{ color: colors.onSurface, fontWeight: '700', fontSize: 13 }}>{c.label}</Text>
                      <MaterialIcons name="edit" size={13} color={colors.primary} />
                    </View>
                    <Text style={{ color: colors.onSurfaceVariant, fontSize: 11 }}>
                      {c.direction} • {c.fiberCount}F ({c.tubesCount}×{c.fibersPerTube}) • {c.colorStandardCode}
                      {c.entryPortId ? ` • Port: ${c.entryPortId}` : ''}
                      {targetRaf ? ` • Raf: ${targetRaf.label}` : ''}
                    </Text>
                    {c.notes ? (
                      <Text style={{ color: colors.onSurfaceVariant, fontSize: 10.5, fontStyle: 'italic' }} numberOfLines={2}>
                        Not: {c.notes}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      mutateWorking({
                        ...activeEnclosure,
                        cables: activeEnclosure.cables.filter((x) => x.cableGuid !== c.cableGuid),
                      })
                    }
                  >
                    <MaterialIcons name="delete-outline" size={18} color={SIGNAL_RED} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          {/* Splitters */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                Splitterlar (PLC / FBT) ({activeEnclosure.splitters.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setSplLabel(`Splitter ${activeEnclosure.splitters.length + 1}`);
                  setAddSplitterModal(true);
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ Splitter</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.splitters.map((s) => (
              <View key={s.splitterGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                <Text style={{ color: colors.onSurface, fontWeight: '700', flex: 1 }}>
                  {s.label} ({s.tech} {s.ratio})
                </Text>
                <TouchableOpacity
                  onPress={() =>
                    mutateWorking({
                      ...activeEnclosure,
                      splitters: activeEnclosure.splitters.filter((x) => x.splitterGuid !== s.splitterGuid),
                    })
                  }
                >
                  <MaterialIcons name="delete-outline" size={18} color={SIGNAL_RED} />
                </TouchableOpacity>
              </View>
            ))}
          </View>

          {/* Legacy bottom ODF card removed for ODF (now Canvas-First Stil B); Closure uses this ScrollView */}
        </ScrollView>
        )
      ) : null}

      {/* SUB-TAB 2: SPLICE (BUFFER-FIRST + LIVE LINES + CASSETTE TRAY STRIP) */}
      {workspaceTab === 'SPLICE' ? (
        <View style={{ flex: 1 }}>
          {/* Persistent Active Cassette Bar + Bulk Splice */}
          <View style={[styles.cassetteBar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5, paddingHorizontal: 8 }}>
              {activeEnclosure.cassettes.map((cas) => {
                const used = activeEnclosure.connections.filter((c) => c.cassetteGuid === cas.cassetteGuid).length;
                const active = cas.cassetteGuid === activeCassetteGuid;
                const parentRaf = cas.odfBlockGuid
                  ? activeEnclosure.odfBlocks.find((b) => b.blockGuid === cas.odfBlockGuid)
                  : null;
                const rafTag = parentRaf
                  ? `${parentRaf.label}${parentRaf.startU && parentRaf.endU ? ` (U${parentRaf.startU}–${parentRaf.endU})` : ''} • `
                  : '';
                return (
                  <TouchableOpacity
                    key={cas.cassetteGuid}
                    onPress={() => {
                      setActiveCassetteGuid(cas.cassetteGuid);
                      if (cas.odfBlockGuid && railGroups.some((g) => g.id === `ODF_REAR:${cas.odfBlockGuid}`)) {
                        setRightGroupId(`ODF_REAR:${cas.odfBlockGuid}`);
                        setRightSelectedTube('ALL');
                      }
                    }}
                    style={[
                      styles.cassettePill,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceVariant,
                        borderColor: active ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onPrimary : colors.onSurface, fontSize: 11, fontWeight: '800' }}>
                      {rafTag}{cas.label} • {used}/{cas.capacity}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity
              onPress={() => setBulkModal(true)}
              style={[styles.smChip, { backgroundColor: SIGNAL_GREEN, borderColor: SIGNAL_GREEN, marginRight: 8 }]}
            >
              <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>Toplu Ek</Text>
            </TouchableOpacity>
          </View>

          {/* Ergonomic Filter + Visualization Toggle Bar */}
          <View style={[styles.visToolbar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5, paddingHorizontal: 8, alignItems: 'center' }}>
              {([
                { id: 'ALL', label: `Tümü (${railCounts.all})` },
                { id: 'FREE', label: `Boş (${railCounts.free})` },
                { id: 'CONNECTED', label: `Bağlı (${railCounts.connected})` },
                { id: 'PARKED', label: `Park (${railCounts.parked})` },
              ] as const).map((f) => (
                <TouchableOpacity
                  key={f.id}
                  onPress={() => setStatusFilter(f.id)}
                  style={[
                    styles.miniFilterChip,
                    {
                      backgroundColor: statusFilter === f.id ? colors.primary : colors.surfaceVariant,
                      borderColor: statusFilter === f.id ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', color: statusFilter === f.id ? colors.onPrimary : colors.onSurface }}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              ))}
              <View style={[styles.vDivider, { backgroundColor: colors.outline }]} />
              <TouchableOpacity
                onPress={() => setShowSpliceLines((v) => !v)}
                style={[
                  styles.miniFilterChip,
                  {
                    backgroundColor: showSpliceLines ? `${colors.primary}22` : colors.surfaceVariant,
                    borderColor: showSpliceLines ? colors.primary : colors.outline,
                  },
                ]}
              >
                <Text style={{ fontSize: 10, fontWeight: '800', color: showSpliceLines ? colors.primary : colors.onSurfaceVariant }}>
                  Çizgiler
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setTrayModalVisible(true)}
                style={[
                  styles.miniFilterChip,
                  {
                    backgroundColor: colors.primary,
                    borderColor: colors.primary,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                  },
                ]}
              >
                <MaterialIcons name="view-week" size={12} color={colors.onPrimary} />
                <Text style={{ fontSize: 10, fontWeight: '800', color: colors.onPrimary }}>
                  Tepsi Görünümü
                </Text>
              </TouchableOpacity>
              {activeEnclosure.connections.length > 0 ? (
                <TouchableOpacity
                  onPress={() => {
                    const trayConns = activeTray
                      ? activeEnclosure.connections.filter((c) => c.cassetteGuid === activeTray.cassetteGuid)
                      : [];
                    const total = activeEnclosure.connections.length;
                    Alert.alert(
                      'Bağlantıları Temizle',
                      `Bu kayıtta toplam ${total} bağlantı var. Hangileri temizlensin?`,
                      [
                        { text: 'Vazgeç', style: 'cancel' },
                        ...(activeTray && trayConns.length > 0 && trayConns.length < total
                          ? [
                              {
                                text: `${activeTray.label} Temizle (${trayConns.length})`,
                                style: 'destructive' as const,
                                onPress: () => {
                                  pushUndo(`${activeTray.label} temizlendi (${trayConns.length})`, activeEnclosure.connections);
                                  mutateWorking({
                                    ...activeEnclosure,
                                    connections: activeEnclosure.connections.filter(
                                      (c) => c.cassetteGuid !== activeTray.cassetteGuid,
                                    ),
                                  });
                                  setHighlightedConnGuid(null);
                                  setSelectedLeft(null);
                                  setSelectedRight(null);
                                },
                              },
                            ]
                          : []),
                        {
                          text: `Tümünü Temizle (${total})`,
                          style: 'destructive',
                          onPress: () => {
                            pushUndo(`Tüm bağlantılar temizlendi (${total})`, activeEnclosure.connections);
                            mutateWorking({ ...activeEnclosure, connections: [] });
                            setHighlightedConnGuid(null);
                            setSelectedLeft(null);
                            setSelectedRight(null);
                          },
                        },
                      ],
                    );
                  }}
                  style={[
                    styles.miniFilterChip,
                    {
                      backgroundColor: `${SIGNAL_RED}18`,
                      borderColor: SIGNAL_RED,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                    },
                  ]}
                >
                  <MaterialIcons name="delete-sweep" size={13} color={SIGNAL_RED} />
                  <Text style={{ fontSize: 10, fontWeight: '800', color: SIGNAL_RED }}>
                    Tümünü Temizle
                  </Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          </View>

          {/* Rail Headers + Buffer Combo Boxes (Fixed above Synchronized ScrollView) */}
          <View style={styles.railHeadersRow}>
            <View style={[styles.railHeadBox, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <TouchableOpacity
                onPress={() => setRailPickerSide('LEFT')}
                style={[styles.railHeader, { borderBottomColor: colors.outline }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 9.5, fontWeight: '800', color: colors.primary }}>SOL RAY</Text>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }} numberOfLines={1}>
                    {leftGroup ? leftGroup.label : 'Seçin...'}
                  </Text>
                </View>
                <MaterialIcons name="arrow-drop-down" size={18} color={colors.primary} />
              </TouchableOpacity>
              {leftGroup?.cable?.direction === 'MIDSPAN' ? (
                <TouchableOpacity
                  onPress={() => {
                    setBreakoutCable(leftGroup.cable!);
                    setBreakoutTubeNo(1);
                    setBreakoutSelectedFibers(
                      activeEnclosure.midspanBreakouts
                        .filter((b) => b.cableGuid === leftGroup.cable!.cableGuid)
                        .map((b) => b.fiberNo),
                    );
                  }}
                  style={[styles.midspanBanner, { backgroundColor: `${SIGNAL_AMBER}22`, borderColor: SIGNAL_AMBER }]}
                >
                  <MaterialIcons name="content-cut" size={13} color={SIGNAL_AMBER} />
                  <Text style={{ fontSize: 10, fontWeight: '700', color: colors.onSurface, flex: 1 }} numberOfLines={1}>
                    Mid-Span Ayır ({leftAllRows.length})
                  </Text>
                </TouchableOpacity>
              ) : null}
              {renderBufferTubeStrip('LEFT', leftGroup, leftAllRows, leftSelectedTube, setLeftSelectedTube)}
            </View>

            {showSpliceLines ? <View style={{ width: 44 }} /> : null}

            <View style={[styles.railHeadBox, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <TouchableOpacity
                onPress={() => setRailPickerSide('RIGHT')}
                style={[styles.railHeader, { borderBottomColor: colors.outline }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 9.5, fontWeight: '800', color: colors.primary }}>SAĞ RAY</Text>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }} numberOfLines={1}>
                    {rightGroup ? rightGroup.label : 'Seçin...'}
                  </Text>
                </View>
                <MaterialIcons name="arrow-drop-down" size={18} color={colors.primary} />
              </TouchableOpacity>
              {rightGroup?.cable?.direction === 'MIDSPAN' ? (
                <TouchableOpacity
                  onPress={() => {
                    setBreakoutCable(rightGroup.cable!);
                    setBreakoutTubeNo(1);
                    setBreakoutSelectedFibers(
                      activeEnclosure.midspanBreakouts
                        .filter((b) => b.cableGuid === rightGroup.cable!.cableGuid)
                        .map((b) => b.fiberNo),
                    );
                  }}
                  style={[styles.midspanBanner, { backgroundColor: `${SIGNAL_AMBER}22`, borderColor: SIGNAL_AMBER }]}
                >
                  <MaterialIcons name="content-cut" size={13} color={SIGNAL_AMBER} />
                  <Text style={{ fontSize: 10, fontWeight: '700', color: colors.onSurface, flex: 1 }} numberOfLines={1}>
                    Mid-Span Ayır ({rightAllRows.length})
                  </Text>
                </TouchableOpacity>
              ) : null}
              {renderBufferTubeStrip('RIGHT', rightGroup, rightAllRows, rightSelectedTube, setRightSelectedTube)}
            </View>
          </View>

          {/* Synchronized Scrollable Split-Rail + Center Live Splice Lines Bridge */}
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 4, paddingBottom: 90 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              {/* Left Rail */}
              <View style={{ flex: 1, gap: FIBER_ROW_GAP }}>
                {leftVisibleRows.length === 0 ? (
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant, textAlign: 'center', padding: 14 }}>
                    Uygun fiber yok.
                  </Text>
                ) : (
                  leftVisibleRows.map((r) => renderFiberPill('LEFT', r))
                )}
              </View>

              {/* Visualization A: Center Live Splice Lines Bridge */}
              {showSpliceLines ? (
                <SpliceLinesBridge
                  leftRows={leftVisibleRows}
                  rightRows={rightVisibleRows}
                  connectionMap={connectionMap}
                  highlightedConnGuid={highlightedConnGuid}
                  primaryColor={colors.primary}
                  outlineColor={colors.outline}
                  onSelectConnection={(conn) => {
                    setHighlightedConnGuid(conn.connectionGuid);
                    openEditSpliceModal(conn);
                  }}
                />
              ) : (
                <View style={{ width: 6 }} />
              )}

              {/* Right Rail */}
              <View style={{ flex: 1, gap: FIBER_ROW_GAP }}>
                {rightVisibleRows.length === 0 ? (
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant, textAlign: 'center', padding: 14 }}>
                    Uygun fiber yok.
                  </Text>
                ) : (
                  rightVisibleRows.map((r) => renderFiberPill('RIGHT', r))
                )}
              </View>
            </View>
          </ScrollView>

          {/* Contextual Bottom Bar: Park Fiber OR Highlighted Edit OR Instant Undo Toast */}
          {selectedLeft || selectedRight ? (
            <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: colors.primary }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                {(['SPARE', 'DARK', 'DAMAGED'] as const).map((tag) => (
                  <TouchableOpacity
                    key={tag}
                    onPress={() => setParkTag(tag)}
                    style={[
                      styles.smChip,
                      { backgroundColor: parkTag === tag ? SIGNAL_AMBER : colors.surfaceVariant, borderColor: colors.outline },
                    ]}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: parkTag === tag ? '#111827' : colors.onSurface }}>
                      {tag}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity onPress={handleParkSelected} style={[styles.primaryPillBtn, { backgroundColor: SIGNAL_AMBER }]}>
                <Text style={{ color: '#111827', fontWeight: '800', fontSize: 11.5 }}>Park Et</Text>
              </TouchableOpacity>
            </View>
          ) : highlightedConnGuid ? (
            (() => {
              const hl = activeEnclosure.connections.find((c) => c.connectionGuid === highlightedConnGuid);
              if (!hl) return null;
              return (
                <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: SIGNAL_GREEN }]}>
                  <Text style={{ color: colors.onSurface, fontSize: 11.5, fontWeight: '800', flex: 1 }} numberOfLines={1}>
                    {describeConnectionShort(hl)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => openEditSpliceModal(hl)}
                    style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}
                  >
                    <MaterialIcons name="edit" size={14} color="#fff" />
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11.5 }}>Düzenle</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setHighlightedConnGuid(null)} style={styles.iconBtn}>
                    <MaterialIcons name="close" size={18} color={colors.onSurfaceVariant} />
                  </TouchableOpacity>
                </View>
              );
            })()
          ) : undoToastLabel ? (
            <View style={[styles.contextBar, { backgroundColor: '#111827', borderTopColor: colors.primary }]}>
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', flex: 1 }}>{undoToastLabel}</Text>
              <TouchableOpacity onPress={handleUndo} style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11.5 }}>GERİ AL</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* SUB-TAB 3: MATRIX & QA */}
      {workspaceTab === 'MATRIX' ? (
        <View style={{ flex: 1 }}>
          <View style={[styles.topHeader, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
            <View style={styles.chipRow}>
              {(['ALL', 'SPLICE', 'PATCH', 'PARKED'] as const).map((f) => (
                <TouchableOpacity
                  key={f}
                  onPress={() => setMatrixFilter(f)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: matrixFilter === f ? colors.primary : colors.surfaceVariant,
                      borderColor: matrixFilter === f ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <Text style={{ color: matrixFilter === f ? colors.onPrimary : colors.onSurface, fontSize: 11, fontWeight: '700' }}>
                    {f === 'ALL' ? 'Tümü' : f === 'SPLICE' ? 'Ekler' : f === 'PATCH' ? 'Patch' : 'Park'}
                  </Text>
                </TouchableOpacity>
              ))}
              {activeEnclosure.cassettes.map((c) => (
                <TouchableOpacity
                  key={c.cassetteGuid}
                  onPress={() => setMatrixTrayFilter((prev) => (prev === c.cassetteGuid ? null : c.cassetteGuid))}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: matrixTrayFilter === c.cassetteGuid ? '#8B5CF6' : colors.surfaceVariant,
                      borderColor: colors.outline,
                    },
                  ]}
                >
                  <Text style={{ color: matrixTrayFilter === c.cassetteGuid ? '#fff' : colors.onSurface, fontSize: 11, fontWeight: '700' }}>
                    {c.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>
              Düzenlemek için dokunun • Toplu Kasete Taşı / Sil için uzun basın
            </Text>
          </View>

          <FlatList
            data={activeEnclosure.connections.filter((c) => {
              if (matrixFilter !== 'ALL' && c.connType !== matrixFilter) return false;
              if (matrixTrayFilter && c.cassetteGuid !== matrixTrayFilter) return false;
              return true;
            })}
            keyExtractor={(c) => c.connectionGuid}
            contentContainerStyle={{ padding: 10, gap: 6, paddingBottom: 80 }}
            renderItem={({ item }) => {
              const tray = activeEnclosure.cassettes.find((x) => x.cassetteGuid === item.cassetteGuid);
              const isSel = selectedConnGuids.includes(item.connectionGuid);
              return (
                <TouchableOpacity
                  onLongPress={() =>
                    setSelectedConnGuids((prev) =>
                      prev.includes(item.connectionGuid)
                        ? prev.filter((id) => id !== item.connectionGuid)
                        : [...prev, item.connectionGuid],
                    )
                  }
                  onPress={() => {
                    if (selectedConnGuids.length > 0) {
                      setSelectedConnGuids((prev) =>
                        prev.includes(item.connectionGuid)
                          ? prev.filter((id) => id !== item.connectionGuid)
                          : [...prev, item.connectionGuid],
                      );
                    } else {
                      openEditSpliceModal(item);
                    }
                  }}
                  style={[
                    styles.matrixRow,
                    {
                      backgroundColor: isSel ? `${colors.primary}22` : colors.surface,
                      borderColor: isSel ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.onSurface }}>
                      {describeEndpointShort(item.aKind, item.aRefId, item.aSubIdx, item.aSide)}{' '}
                      {item.connType === 'PARKED'
                        ? `• PARK (${item.parkStatus ?? 'SPARE'})`
                        : item.bKind && item.bRefId && item.bSubIdx != null
                          ? `→ ${describeEndpointShort(item.bKind, item.bRefId, item.bSubIdx, item.bSide)}`
                          : ''}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                      {item.connType === 'PATCH'
                        ? 'Ön Panel Patch Cord'
                        : `${tray?.label ?? 'Kaset'}${item.slotNumber != null ? ` • Slot #${item.slotNumber}` : ' • Slot atanmadı'}`}
                      {item.estimatedLossDb != null ? ` • ${item.estimatedLossDb} dB` : ''}
                      {item.notes ? ` • ${item.notes}` : ''}
                    </Text>
                  </View>
                  <PillBadge
                    label={item.connType === 'PARKED' ? 'PARK' : item.connType === 'PATCH' ? 'PATCH' : 'EK'}
                    color={item.connType === 'PARKED' ? SIGNAL_AMBER : item.connType === 'PATCH' ? '#8B5CF6' : SIGNAL_GREEN}
                  />
                </TouchableOpacity>
              );
            }}
          />

          {selectedConnGuids.length > 0 ? (
            <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: colors.primary }]}>
              <Text style={{ color: colors.onSurface, fontWeight: '800', fontSize: 12, flex: 1 }}>
                {selectedConnGuids.length} seçili
              </Text>
              <TouchableOpacity onPress={() => setMoveTrayModal(true)} style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>Kasete Taşı</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  pushUndo(`${selectedConnGuids.length} bağlantı silindi`, activeEnclosure.connections);
                  const selSet = new Set(selectedConnGuids);
                  mutateWorking({
                    ...activeEnclosure,
                    connections: activeEnclosure.connections.filter((c) => !selSet.has(c.connectionGuid)),
                  });
                  setSelectedConnGuids([]);
                }}
                style={[styles.primaryPillBtn, { backgroundColor: SIGNAL_RED }]}
              >
                <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>Sil</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* SUB-TAB 4: INTERACTIVE SCHEMATIC DIAGRAM (3 VIEWS + LIVE FILTERS) */}
      {workspaceTab === 'DIAGRAM' ? (
        <FiberSchematicView
          enclosure={activeEnclosure}
          fiberColorStandards={fiberColorStandards}
        />
      ) : null}

      {/* Edit Enclosure Metadata Modal */}
      <Modal visible={editEncModal} transparent animationType="fade" onRequestClose={() => setEditEncModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Ek Kutusu / OFDC-OFSD Düzenle</Text>
            <View style={styles.chipRow}>
              {(['CLOSURE', 'ODF'] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setEditEncType(t)}
                  style={[
                    styles.filterChip,
                    {
                      flex: 1,
                      alignItems: 'center',
                      backgroundColor: editEncType === t ? colors.primary : colors.surfaceVariant,
                      borderColor: editEncType === t ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <Text style={{ color: editEncType === t ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 12 }}>
                    {t === 'CLOSURE' ? 'Closure' : 'OFDC / OFSD'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {editEncType === 'ODF' ? (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                  Kabin Yüksekliği (U)
                </Text>
                <View style={styles.chipRow}>
                  {ofdcHeightOptions.map((opt) => {
                    const active = editEncHeightU === opt.heightU;
                    return (
                      <TouchableOpacity
                        key={opt.heightU}
                        onPress={() => setEditEncHeightU(opt.heightU)}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active ? '#8B5CF6' : colors.surfaceVariant,
                            borderColor: active ? '#8B5CF6' : colors.outline,
                          },
                        ]}
                      >
                        <Text style={{ color: active ? '#fff' : colors.onSurface, fontWeight: '800', fontSize: 12 }}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={editEncFloorName}
                    onChangeText={setEditEncFloorName}
                    placeholder="Bulunduğu Kat (opsiyonel)"
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                  />
                  <TextInput
                    value={editEncRoomName}
                    onChangeText={setEditEncRoomName}
                    placeholder="Salon Adı (opsiyonel)"
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                  />
                </View>
              </View>
            ) : null}
            <TextInput
              value={editEncCode}
              onChangeText={setEditEncCode}
              placeholder="Kod"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <TextInput
              value={editEncName}
              onChangeText={setEditEncName}
              placeholder="Ad"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <TextInput
              value={editEncNotes}
              onChangeText={setEditEncNotes}
              placeholder="Notlar"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            {canEditSavedFiberLocation ? (
              <ActionButton
                label="Konumu Haritada Düzenle"
                variant="secondary"
                onPress={() => startRelocateOnMap(activeEnclosure, true)}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ActionButton label="İptal" variant="secondary" onPress={() => setEditEncModal(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Uygula"
                  onPress={() => {
                    mutateWorking({
                      ...activeEnclosure,
                      code: editEncCode.trim() || activeEnclosure.code,
                      name: editEncName.trim() || activeEnclosure.name,
                      enclosureType: editEncType,
                      rackHeightU: editEncType === 'ODF' ? editEncHeightU : null,
                      floorName: editEncType === 'ODF' ? editEncFloorName.trim() || null : null,
                      roomName: editEncType === 'ODF' ? editEncRoomName.trim() || null : null,
                      notes: editEncNotes.trim() || null,
                    });
                    setEditEncModal(false);
                  }}
                />
              </View>
            </View>
            <TouchableOpacity
              onPress={() => confirmDeleteEnclosure(activeEnclosure)}
              style={{ alignItems: 'center', paddingVertical: 6 }}
            >
              <Text style={{ color: SIGNAL_RED, fontWeight: '800', fontSize: 12 }}>Bu Kaydı Sil</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Rail Source Picker Modal */}
      <Modal visible={railPickerSide !== null} transparent animationType="fade" onRequestClose={() => setRailPickerSide(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
              {railPickerSide === 'LEFT' ? 'Sol Ray Kaynağı Seç' : 'Sağ Ray Hedefi Seç'}
            </Text>
            <ScrollView style={{ maxHeight: 320 }}>
              {railGroups.map((g) => (
                <TouchableOpacity
                  key={g.id}
                  onPress={() => {
                    const defaultTube = g.cable && g.cable.tubesCount > 1 ? 1 : 'ALL';
                    if (railPickerSide === 'LEFT') {
                      setLeftGroupId(g.id);
                      setLeftSelectedTube(defaultTube);
                      setSelectedLeft(null);
                    } else {
                      setRightGroupId(g.id);
                      setRightSelectedTube(defaultTube);
                      setSelectedRight(null);
                    }
                    setRailPickerSide(null);
                  }}
                  style={[styles.itemRow, { borderColor: colors.outline, paddingVertical: 10 }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.onSurface, fontWeight: '800', fontSize: 13 }}>{g.label}</Text>
                    <Text style={{ color: colors.onSurfaceVariant, fontSize: 11 }}>{g.sublabel}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <ActionButton label="Kapat" variant="secondary" onPress={() => setRailPickerSide(null)} />
          </View>
        </View>
      </Modal>

      {/* Add / Edit Cable Modal */}
      <Modal visible={addCableModal} transparent animationType="fade" onRequestClose={() => setAddCableModal(false)}>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                {editingCableGuid ? 'Kabloyu Düzenle' : 'Yeni Kablo Ekle'}
              </Text>
              <TextInput
                value={cblLabel}
                onChangeText={setCblLabel}
                placeholder="Kablo Adı (Örn: Besleme 48F)"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <View style={styles.chipRow}>
                {(['IN', 'OUT', 'MIDSPAN'] as const).map((d) => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setCblDir(d)}
                    style={[
                      styles.filterChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        backgroundColor: cblDir === d ? colors.primary : colors.surfaceVariant,
                        borderColor: cblDir === d ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: cblDir === d ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 11.5 }}>
                      {d === 'IN' ? 'Giriş' : d === 'OUT' ? 'Çıkış' : 'Mid-Span'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Toplam Fiber</Text>
                  <TextInput value={cblFibers} onChangeText={setCblFibers} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Tüp Başına</Text>
                  <TextInput value={cblPerTube} onChangeText={setCblPerTube} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
                </View>
              </View>
              <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Renk Standardı</Text>
              <View style={styles.chipRow}>
                {fiberColorStandards.map((std) => (
                  <TouchableOpacity
                    key={std.code}
                    onPress={() => setCblStd(std.code)}
                    style={[styles.filterChip, { backgroundColor: cblStd === std.code ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
                  >
                    <Text style={{ color: cblStd === std.code ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>{std.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {activeEnclosure.enclosureType === 'CLOSURE' ? (
                <>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Giriş Portu / Rakor (Opsiyonel)</Text>
                  <View style={styles.chipRow}>
                    {CLOSURE_GLANDS.map((g) => (
                      <TouchableOpacity
                        key={g}
                        onPress={() => setCblPort((prev) => (prev === g ? null : g))}
                        style={[styles.filterChip, { backgroundColor: cblPort === g ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
                      >
                        <Text style={{ color: cblPort === g ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>{g}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              ) : activeEnclosure.odfBlocks.length > 0 ? (
                <>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Hedef ODF Rafı (Opsiyonel — Kabinde okla gösterilir)</Text>
                  <View style={styles.chipRow}>
                    {activeEnclosure.odfBlocks.map((b) => {
                      const active = cblTargetOdfBlockGuid === b.blockGuid;
                      return (
                        <TouchableOpacity
                          key={b.blockGuid}
                          onPress={() => setCblTargetOdfBlockGuid((prev) => (prev === b.blockGuid ? null : b.blockGuid))}
                          style={[
                            styles.filterChip,
                            { backgroundColor: active ? '#8B5CF6' : colors.surfaceVariant, borderColor: active ? '#8B5CF6' : colors.outline },
                          ]}
                        >
                          <Text style={{ color: active ? '#fff' : colors.onSurface, fontWeight: '700', fontSize: 11 }}>
                            {b.label} ({b.shelfType ?? 'OFSB'})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}
              <TextInput
                value={cblNotes}
                onChangeText={setCblNotes}
                placeholder="Kablo Notu (opsiyonel — örn: Kuzey yönü, güzergah bilgisi)"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ActionButton label="İptal" variant="secondary" onPress={() => setAddCableModal(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <ActionButton
                    label={editingCableGuid ? 'Kaydet' : 'Ekle'}
                    onPress={() => {
                      const totalF = Math.max(1, Math.min(576, parseInt(cblFibers, 10) || 12));
                      const perTube = Math.max(1, Math.min(24, parseInt(cblPerTube, 10) || 12));
                      const nextNotes = cblNotes.trim() || null;
                      const nextTargetRaf = activeEnclosure.enclosureType === 'ODF' ? cblTargetOdfBlockGuid : null;
                      if (editingCableGuid) {
                        mutateWorking({
                          ...activeEnclosure,
                          cables: activeEnclosure.cables.map((x) =>
                            x.cableGuid === editingCableGuid
                              ? {
                                  ...x,
                                  label: cblLabel.trim() || x.label,
                                  direction: cblDir,
                                  entryPortId: cblPort,
                                  targetOdfBlockGuid: nextTargetRaf,
                                  fiberCount: totalF,
                                  tubesCount: Math.ceil(totalF / perTube),
                                  fibersPerTube: perTube,
                                  colorStandardCode: cblStd,
                                  notes: nextNotes,
                                }
                              : x,
                          ),
                        });
                      } else {
                        const newCbl: FiberCable = {
                          cableGuid: Crypto.randomUUID(),
                          enclosureGuid: activeEnclosure.enclosureGuid,
                          label: cblLabel.trim() || `Kablo ${activeEnclosure.cables.length + 1}`,
                          direction: cblDir,
                          entryPortId: cblPort,
                          targetOdfBlockGuid: nextTargetRaf,
                          fiberCount: totalF,
                          tubesCount: Math.ceil(totalF / perTube),
                          fibersPerTube: perTube,
                          colorStandardCode: cblStd,
                          notes: nextNotes,
                        };
                        mutateWorking({ ...activeEnclosure, cables: [...activeEnclosure.cables, newCbl] });
                      }
                      setEditingCableGuid(null);
                      setAddCableModal(false);
                    }}
                  />
                </View>
              </View>
              {editingCableGuid ? (
                <TouchableOpacity
                  onPress={() => {
                    mutateWorking({
                      ...activeEnclosure,
                      cables: activeEnclosure.cables.filter((x) => x.cableGuid !== editingCableGuid),
                    });
                    setEditingCableGuid(null);
                    setAddCableModal(false);
                  }}
                  style={{ alignItems: 'center', paddingVertical: 6 }}
                >
                  <Text style={{ color: SIGNAL_RED, fontWeight: '800', fontSize: 12 }}>Kabloyu Sil</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Add / Edit Splitter Modal */}
      <Modal
        visible={addSplitterModal}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setEditingSplitterGuid(null);
          setAddSplitterModal(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
              {editingSplitterGuid ? 'Splitter Düzenle' : 'Splitter Ekle (PLC / FBT)'}
            </Text>
            <TextInput
              value={splLabel}
              onChangeText={setSplLabel}
              placeholder="Splitter Adı"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <View style={styles.chipRow}>
              {(['PLC', 'FBT'] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => {
                    setSplTech(t);
                    setSplRatio(t === 'PLC' ? '1:8' : '70/30');
                  }}
                  style={[styles.filterChip, { flex: 1, alignItems: 'center', backgroundColor: splTech === t ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
                >
                  <Text style={{ color: splTech === t ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 12 }}>{t}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.chipRow}>
              {(splTech === 'PLC' ? ['1:2', '1:4', '1:8', '1:16', '1:32'] : ['50/50', '70/30', '80/20', '90/10']).map((r) => (
                <TouchableOpacity
                  key={r}
                  onPress={() => setSplRatio(r)}
                  style={[styles.filterChip, { backgroundColor: splRatio === r ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
                >
                  <Text style={{ color: splRatio === r ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="İptal"
                  variant="secondary"
                  onPress={() => {
                    setEditingSplitterGuid(null);
                    setAddSplitterModal(false);
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label={editingSplitterGuid ? 'Kaydet' : 'Ekle'}
                  onPress={() => {
                    if (editingSplitterGuid) {
                      mutateWorking({
                        ...activeEnclosure,
                        splitters: activeEnclosure.splitters.map((x) =>
                          x.splitterGuid === editingSplitterGuid
                            ? { ...x, label: splLabel.trim() || x.label, tech: splTech, ratio: splRatio }
                            : x,
                        ),
                      });
                    } else {
                      const s: FiberSplitter = {
                        splitterGuid: Crypto.randomUUID(),
                        enclosureGuid: activeEnclosure.enclosureGuid,
                        cassetteGuid: activeCassetteGuid,
                        label: splLabel.trim() || `Splitter ${activeEnclosure.splitters.length + 1}`,
                        tech: splTech,
                        ratio: splRatio,
                      };
                      mutateWorking({ ...activeEnclosure, splitters: [...activeEnclosure.splitters, s] });
                    }
                    setEditingSplitterGuid(null);
                    setAddSplitterModal(false);
                  }}
                />
              </View>
            </View>
            {editingSplitterGuid ? (
              <TouchableOpacity
                onPress={() => {
                  mutateWorking({
                    ...activeEnclosure,
                    splitters: activeEnclosure.splitters.filter((x) => x.splitterGuid !== editingSplitterGuid),
                  });
                  setEditingSplitterGuid(null);
                  setAddSplitterModal(false);
                }}
                style={{ alignItems: 'center', paddingVertical: 6 }}
              >
                <Text style={{ color: SIGNAL_RED, fontWeight: '800', fontSize: 12 }}>Splitter'ı Sil</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Direct-Touch Shelf Inspector Modal (opens when touching an OFEB/OFBB/OFSB shelf on Stil B) */}
      <Modal
        visible={inspectedOdfBlockGuid !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInspectedOdfBlockGuid(null)}
      >
        <View style={styles.modalBackdrop}>
          {(() => {
            const b = activeEnclosure.odfBlocks.find((x) => x.blockGuid === inspectedOdfBlockGuid);
            if (!b) return null;
            const sType = (b.shelfType ?? 'OFSB') as OfdcShelfTypeCode;
            const portCnt = b.portEnd > 0 && b.portStart > 0 ? b.portEnd - b.portStart + 1 : 0;
            const uSpan = b.startU && b.endU && b.endU >= b.startU ? b.endU - b.startU + 1 : null;
            const rafCassettes = activeEnclosure.cassettes.filter((c) => c.odfBlockGuid === b.blockGuid);
            const hasCassettesAllowed = sType !== 'OFBB';
            return (
              <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <PillBadge label={sType} color="#8B5CF6" />
                      <Text style={[styles.modalTitle, { color: colors.onSurface }]}>{b.label}</Text>
                      {uSpan != null ? <PillBadge label={`U${b.startU}–U${b.endU} (${uSpan}U)`} color="#0EA5E9" /> : null}
                    </View>
                    <Text style={{ fontSize: 11.5, color: colors.onSurfaceVariant, marginTop: 2 }}>
                      F{b.frameNo}/S{b.shelfNo} • {sType === 'OFEB' ? 'Yalnızca Ek Kaseti' : portCnt > 0 ? `P${b.portStart}–P${b.portEnd} (${portCnt} Port • ${b.connectorType})` : `0 Port (${b.connectorType})`}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setInspectedOdfBlockGuid(null)} style={{ padding: 4 }}>
                    <MaterialIcons name="close" size={20} color={colors.onSurfaceVariant} />
                  </TouchableOpacity>
                </View>

                {hasCassettesAllowed ? (
                  <View style={{ gap: 6, padding: 10, borderRadius: 12, backgroundColor: colors.surfaceVariant, borderWidth: 1, borderColor: colors.outline }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }}>
                        Raf İçi Ek Kasetleri ({rafCassettes.length})
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          const nextSeq = activeEnclosure.cassettes.length + 1;
                          const newCas: FiberCassette = {
                            cassetteGuid: Crypto.randomUUID(),
                            enclosureGuid: activeEnclosure.enclosureGuid,
                            odfBlockGuid: b.blockGuid,
                            label: `Kaset ${rafCassettes.length + 1}`,
                            sequenceNo: nextSeq,
                            capacity: 12,
                          };
                          mutateWorking({ ...activeEnclosure, cassettes: [...activeEnclosure.cassettes, newCas] });
                        }}
                        style={[styles.smBtn, { backgroundColor: colors.primary }]}
                      >
                        <Text style={{ color: colors.onPrimary, fontSize: 11, fontWeight: '800' }}>+ Kaset</Text>
                      </TouchableOpacity>
                    </View>
                    {rafCassettes.length === 0 ? (
                      <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Bu rafta henüz ek kaseti yok.</Text>
                    ) : (
                      <ScrollView style={{ maxHeight: 160 }}>
                        {rafCassettes.map((cas) => {
                          const used = activeEnclosure.connections.filter((c) => c.cassetteGuid === cas.cassetteGuid).length;
                          return (
                            <View key={cas.cassetteGuid} style={[styles.itemRow, { borderColor: colors.outline, paddingVertical: 5 }]}>
                              <Text style={{ color: colors.onSurface, fontWeight: '700', fontSize: 12, flex: 1 }}>
                                {cas.label} • {used}/{cas.capacity} slot
                              </Text>
                              <TouchableOpacity
                                onPress={() => {
                                  const nextCap = cas.capacity === 12 ? 24 : 12;
                                  mutateWorking({
                                    ...activeEnclosure,
                                    cassettes: activeEnclosure.cassettes.map((x) =>
                                      x.cassetteGuid === cas.cassetteGuid ? { ...x, capacity: nextCap } : x,
                                    ),
                                  });
                                }}
                              >
                                <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>
                                  {cas.capacity === 12 ? '24 Yap' : '12 Yap'}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => {
                                  const doRemove = () => {
                                    if (used > 0) pushUndo(`${cas.label} ve ${used} ek silindi`, activeEnclosure.connections);
                                    mutateWorking({
                                      ...activeEnclosure,
                                      cassettes: activeEnclosure.cassettes.filter((x) => x.cassetteGuid !== cas.cassetteGuid),
                                      connections: activeEnclosure.connections.filter((c) => c.cassetteGuid !== cas.cassetteGuid),
                                    });
                                  };
                                  if (used > 0) {
                                    Alert.alert('Kaseti Sil', `${cas.label} içinde ${used} ek var. Silinsin mi?`, [
                                      { text: 'Vazgeç', style: 'cancel' },
                                      { text: 'Sil', style: 'destructive', onPress: doRemove },
                                    ]);
                                  } else {
                                    doRemove();
                                  }
                                }}
                              >
                                <MaterialIcons name="close" size={16} color={SIGNAL_RED} />
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                      </ScrollView>
                    )}
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ActionButton
                      label="Rafı Düzenle"
                      onPress={() => {
                        setInspectedOdfBlockGuid(null);
                        setEditingOdfGuid(b.blockGuid);
                        setOdfLabel(b.label);
                        setOdfShelfType(sType);
                        setOdfFrame(b.frameNo);
                        setOdfShelf(b.shelfNo);
                        setOdfStartU(String(b.startU ?? 1));
                        setOdfEndU(String(b.endU ?? b.startU ?? 1));
                        setOdfPortCount(String(portCnt));
                        setOdfConn(b.connectorType || 'SC/UPC');
                        setOdfCassetteTotalCap(String(b.cassetteCapacityTotal ?? rafCassettes.reduce((sum, c) => sum + c.capacity, 0)));
                        setAddOdfModal(true);
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ActionButton
                      label="Rafı Sil"
                      variant="secondary"
                      onPress={() => {
                        Alert.alert('ODF Rafını Sil', `"${b.label}" rafı ve içindeki kasetler silinsin mi?`, [
                          { text: 'Vazgeç', style: 'cancel' },
                          {
                            text: 'Sil',
                            style: 'destructive',
                            onPress: () => {
                              mutateWorking({
                                ...activeEnclosure,
                                odfBlocks: activeEnclosure.odfBlocks.filter((x) => x.blockGuid !== b.blockGuid),
                                cassettes: activeEnclosure.cassettes.filter((c) => c.odfBlockGuid !== b.blockGuid),
                              });
                              setInspectedOdfBlockGuid(null);
                            },
                          },
                        ]);
                      }}
                    />
                  </View>
                </View>
              </View>
            );
          })()}
        </View>
      </Modal>

      {/* Add / Edit ODF Raf Modal (OFEB / OFBB / OFSB / OTHER + Start U..End U + DB Capacity Options) */}
      <Modal visible={addOdfModal} transparent animationType="fade" onRequestClose={() => setAddOdfModal(false)}>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            {(() => {
              const selectedTypeMeta = ofdcShelfTypes.find((t) => t.code === odfShelfType);
              const allowPorts = selectedTypeMeta ? selectedTypeMeta.hasPorts : odfShelfType !== 'OFEB';
              const allowCassettes = selectedTypeMeta ? selectedTypeMeta.hasCassettes : odfShelfType !== 'OFBB';
              const portCapOpts = ofdcCapacityOptions.filter((o) => o.optionGroup === 'PORT_COUNT');
              const casCapOpts = ofdcCapacityOptions.filter((o) => o.optionGroup === 'CASSETTE_CAP');
              return (
                <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
                  <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                    {editingOdfGuid ? 'OFDC / OFSD Rafı Düzenle' : 'OFDC / OFSD Rafı Ekle'}
                  </Text>

                  {/* Panel Tipi (OFEB / OFBB / OFSB / OTHER — DB lookup) */}
                  <View style={{ gap: 4 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                      Panel Tipi
                    </Text>
                    <View style={styles.chipRow}>
                      {ofdcShelfTypes.map((st) => {
                        const active = odfShelfType === st.code;
                        return (
                          <TouchableOpacity
                            key={st.code}
                            onPress={() => {
                              setOdfShelfType(st.code);
                              if (!st.hasPorts) setOdfPortCount('0');
                              if (!st.hasCassettes) setOdfCassetteTotalCap('0');
                            }}
                            style={[
                              styles.filterChip,
                              {
                                backgroundColor: active ? '#8B5CF6' : colors.surfaceVariant,
                                borderColor: active ? '#8B5CF6' : colors.outline,
                              },
                            ]}
                          >
                            <Text style={{ color: active ? '#fff' : colors.onSurface, fontWeight: '800', fontSize: 11.5 }}>
                              {st.code}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {selectedTypeMeta ? (
                      <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>
                        {selectedTypeMeta.name}{selectedTypeMeta.description ? ` — ${selectedTypeMeta.description}` : ''}
                      </Text>
                    ) : null}
                  </View>

                  <TextInput
                    value={odfLabel}
                    onChangeText={setOdfLabel}
                    placeholder="Raf Adı (Örn: OFSB Raf 1)"
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>Frame No</Text>
                      <TextInput value={odfFrame} onChangeText={setOdfFrame} placeholder="1" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>Shelf No</Text>
                      <TextInput value={odfShelf} onChangeText={setOdfShelf} placeholder="1" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
                    </View>
                  </View>

                  {/* Start U .. End U Rack Position */}
                  {(() => {
                    const maxU = activeEnclosure.rackHeightU ?? 42;
                    const sU = parseInt(odfStartU, 10) || 1;
                    const eU = parseInt(odfEndU, 10) || sU;
                    const span = eU >= sU ? eU - sU + 1 : 0;
                    return (
                      <View style={{ gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                            Raf Yüksekliği / Konumu (1..{maxU}U)
                          </Text>
                          {span > 0 ? <PillBadge label={`${span}U (U${sU}–U${eU})`} color="#8B5CF6" /> : null}
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>Başlangıç U</Text>
                            <TextInput
                              value={odfStartU}
                              onChangeText={(txt) => {
                                setOdfStartU(txt);
                                const n = parseInt(txt, 10);
                                const curEnd = parseInt(odfEndU, 10);
                                if (Number.isFinite(n) && (!Number.isFinite(curEnd) || curEnd < n)) {
                                  setOdfEndU(String(n));
                                }
                              }}
                              keyboardType="number-pad"
                              placeholder="1"
                              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>Bitiş U</Text>
                            <TextInput
                              value={odfEndU}
                              onChangeText={setOdfEndU}
                              keyboardType="number-pad"
                              placeholder="1"
                              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                            />
                          </View>
                        </View>
                      </View>
                    );
                  })()}

                  {/* Patch Port Count (DB lookup: 12, 24, 48, 72, 96, 144 + 0 optional) */}
                  {allowPorts ? (
                    <>
                      <View style={{ gap: 4 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                          Patch Port Sayısı ({odfShelfType === 'OFBB' ? 'OFBB için ≥ 1 zorunlu' : 'Opsiyonel'})
                        </Text>
                        <View style={styles.chipRow}>
                          {['0', ...portCapOpts.map((o) => String(o.capacityVal))].map((n) => (
                            <TouchableOpacity
                              key={n}
                              onPress={() => setOdfPortCount(n)}
                              style={[
                                styles.filterChip,
                                {
                                  backgroundColor: odfPortCount === n ? colors.primary : colors.surfaceVariant,
                                  borderColor: odfPortCount === n ? colors.primary : colors.outline,
                                },
                              ]}
                            >
                              <Text style={{ color: odfPortCount === n ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 11 }}>
                                {n === '0' ? '0 (Yok)' : `${n}P`}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>

                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>Konnektör Tipi</Text>
                      <View style={styles.chipRow}>
                        {['SC/UPC', 'SC/APC', 'LC/UPC', 'LC/APC', 'FC/UPC', 'FC/APC'].map((ct) => (
                          <TouchableOpacity
                            key={ct}
                            onPress={() => setOdfConn(ct)}
                            style={[styles.filterChip, { backgroundColor: odfConn === ct ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
                          >
                            <Text style={{ color: odfConn === ct ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>{ct}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  ) : null}

                  {/* Internal Splice Cassette Capacity (DB lookup: 12, 24, 48, 72, 96, 144 + 0 optional) */}
                  {allowCassettes && !editingOdfGuid ? (
                    <View style={{ gap: 4 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                        Ek Kaset Kapasitesi ({odfShelfType === 'OFEB' ? 'OFEB için ≥ 12 zorunlu' : 'Opsiyonel'})
                      </Text>
                      <View style={styles.chipRow}>
                        {['0', ...casCapOpts.map((o) => String(o.capacityVal))].map((capStr) => (
                          <TouchableOpacity
                            key={capStr}
                            onPress={() => setOdfCassetteTotalCap(capStr)}
                            style={[
                              styles.filterChip,
                              {
                                backgroundColor: odfCassetteTotalCap === capStr ? colors.primary : colors.surfaceVariant,
                                borderColor: odfCassetteTotalCap === capStr ? colors.primary : colors.outline,
                              },
                            ]}
                          >
                            <Text style={{ color: odfCassetteTotalCap === capStr ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 11 }}>
                              {capStr === '0' ? '0 (Yok)' : `${capStr}F`}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>Kaset Boyutu:</Text>
                        {([12, 24] as const).map((cap) => (
                          <TouchableOpacity
                            key={cap}
                            onPress={() => setOdfCassetteCap(cap)}
                            style={[
                              styles.filterChip,
                              { backgroundColor: odfCassetteCap === cap ? '#8B5CF6' : colors.surfaceVariant, borderColor: colors.outline },
                            ]}
                          >
                            <Text style={{ color: odfCassetteCap === cap ? '#fff' : colors.onSurface, fontWeight: '800', fontSize: 11 }}>
                              {cap}'li
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  ) : null}

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <ActionButton label="İptal" variant="secondary" onPress={() => setAddOdfModal(false)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ActionButton
                        label={editingOdfGuid ? 'Güncelle' : 'Rafı Ekle'}
                        onPress={() => {
                          const maxU = activeEnclosure.rackHeightU ?? 42;
                          const sU = parseInt(odfStartU, 10);
                          const eU = parseInt(odfEndU, 10);
                          if (!Number.isFinite(sU) || !Number.isFinite(eU) || sU < 1 || eU < sU || eU > maxU) {
                            showStatusMessage(`Başlangıç/Bitiş U değerleri 1 ile ${maxU} arasında olmalıdır.`, 'warning');
                            return;
                          }
                          const conflict = activeEnclosure.odfBlocks.find(
                            (other) =>
                              other.blockGuid !== editingOdfGuid &&
                              other.startU != null &&
                              other.endU != null &&
                              sU <= other.endU &&
                              eU >= other.startU,
                          );
                          if (conflict) {
                            showStatusMessage(
                              `U${sU}–U${eU} aralığı "${conflict.label}" (U${conflict.startU}–U${conflict.endU}) ile çakışıyor.`,
                              'warning',
                            );
                            return;
                          }
                          const pCount = allowPorts ? Math.max(0, Math.min(144, parseInt(odfPortCount, 10) || 0)) : 0;
                          const pStart = pCount > 0 ? 1 : 0;
                          const pEnd = pCount > 0 ? pCount : 0;
                          const totalCasCap = allowCassettes ? Math.max(0, parseInt(odfCassetteTotalCap, 10) || 0) : 0;

                          if (editingOdfGuid) {
                            mutateWorking({
                              ...activeEnclosure,
                              odfBlocks: activeEnclosure.odfBlocks.map((x) =>
                                x.blockGuid === editingOdfGuid
                                  ? {
                                      ...x,
                                      label: odfLabel.trim() || x.label,
                                      shelfType: odfShelfType,
                                      cassetteCapacityTotal: totalCasCap > 0 ? totalCasCap : x.cassetteCapacityTotal ?? null,
                                      frameNo: odfFrame || '1',
                                      shelfNo: odfShelf || '1',
                                      startU: sU,
                                      endU: eU,
                                      portStart: pStart,
                                      portEnd: pEnd,
                                      connectorType: odfConn,
                                    }
                                  : x,
                              ),
                              cassettes: allowCassettes
                                ? activeEnclosure.cassettes
                                : activeEnclosure.cassettes.filter((c) => c.odfBlockGuid !== editingOdfGuid),
                            });
                          } else {
                            const newBlockGuid = Crypto.randomUUID();
                            const b: FiberOdfBlock = {
                              blockGuid: newBlockGuid,
                              enclosureGuid: activeEnclosure.enclosureGuid,
                              label: odfLabel.trim() || `${odfShelfType} Raf ${activeEnclosure.odfBlocks.length + 1}`,
                              shelfType: odfShelfType,
                              cassetteCapacityTotal: totalCasCap > 0 ? totalCasCap : null,
                              frameNo: odfFrame || '1',
                              shelfNo: odfShelf || '1',
                              startU: sU,
                              endU: eU,
                              portStart: pStart,
                              portEnd: pEnd,
                              connectorType: odfConn,
                            };
                            const casCount = totalCasCap > 0 ? Math.max(1, Math.ceil(totalCasCap / odfCassetteCap)) : 0;
                            const baseSeq = activeEnclosure.cassettes.length;
                            const newCassettes: FiberCassette[] = Array.from({ length: casCount }, (_, i) => ({
                              cassetteGuid: Crypto.randomUUID(),
                              enclosureGuid: activeEnclosure.enclosureGuid,
                              odfBlockGuid: newBlockGuid,
                              label: `Kaset ${i + 1}`,
                              sequenceNo: baseSeq + i + 1,
                              capacity: odfCassetteCap,
                            }));
                            mutateWorking({
                              ...activeEnclosure,
                              odfBlocks: [...activeEnclosure.odfBlocks, b],
                              cassettes: [...activeEnclosure.cassettes, ...newCassettes],
                            });
                          }
                          setEditingOdfGuid(null);
                          setAddOdfModal(false);
                        }}
                      />
                    </View>
                  </View>
                </View>
              );
            })()}
          </ScrollView>
        </View>
      </Modal>

      {/* Bulk Splice Modal */}
      <Modal visible={bulkModal} transparent animationType="fade" onRequestClose={() => setBulkModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Toplu Ek (Bulk Splice)</Text>
            <Text style={{ fontSize: 11.5, color: colors.onSurfaceVariant }}>
              Sol: {leftGroup?.label ?? '-'} {leftSelectedTube !== 'ALL' ? `(Tüp ${leftSelectedTube})` : ''} → Sağ:{' '}
              {rightGroup?.label ?? '-'} {rightSelectedTube !== 'ALL' ? `(Tüp ${rightSelectedTube})` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Sol Başlangıç F#</Text>
                <TextInput value={bulkStartA} onChangeText={setBulkStartA} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Adet</Text>
                <TextInput value={bulkCount} onChangeText={setBulkCount} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Sağ Başlangıç F#</Text>
                <TextInput value={bulkStartB} onChangeText={setBulkStartB} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              </View>
            </View>
            <ActionButton label="Seçili Tüp 1–12 Düz Ek" onPress={() => executeBulkSplice(true)} />
            <ActionButton label="Özel Aralık Ekle (Custom Range)" variant="secondary" onPress={() => executeBulkSplice(false)} />
            <ActionButton label="Kapat" variant="secondary" onPress={() => setBulkModal(false)} />
          </View>
        </View>
      </Modal>

      {/* Mid-Span Window-Cut / Break-Out Modal */}
      <Modal visible={breakoutCable !== null} transparent animationType="fade" onRequestClose={() => setBreakoutCable(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
              Mid-Span Ayır (Break Out) — {breakoutCable?.label}
            </Text>
            {breakoutCable ? (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {Array.from({ length: breakoutCable.tubesCount }, (_, i) => i + 1).map((t) => (
                    <TouchableOpacity
                      key={t}
                      onPress={() => setBreakoutTubeNo(t)}
                      style={[
                        styles.filterChip,
                        { backgroundColor: breakoutTubeNo === t ? colors.primary : colors.surfaceVariant, borderColor: colors.outline },
                      ]}
                    >
                      <Text style={{ color: breakoutTubeNo === t ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>
                        Tüp {t}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <View style={styles.chipRow}>
                  {Array.from({ length: breakoutCable.fibersPerTube }, (_, i) => (breakoutTubeNo - 1) * breakoutCable.fibersPerTube + i + 1)
                    .filter((f) => f <= breakoutCable.fiberCount)
                    .map((f) => {
                      const active = breakoutSelectedFibers.includes(f);
                      return (
                        <TouchableOpacity
                          key={f}
                          onPress={() =>
                            setBreakoutSelectedFibers((prev) =>
                              prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f],
                            )
                          }
                          style={[
                            styles.filterChip,
                            { backgroundColor: active ? SIGNAL_AMBER : colors.surfaceVariant, borderColor: colors.outline },
                          ]}
                        >
                          <Text style={{ color: active ? '#111827' : colors.onSurface, fontWeight: '800', fontSize: 11 }}>
                            F{String(f).padStart(2, '0')}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                </View>
                <ActionButton
                  label={`Tüp ${breakoutTubeNo} Tamamını Ayır`}
                  variant="secondary"
                  onPress={() => {
                    const start = (breakoutTubeNo - 1) * breakoutCable.fibersPerTube + 1;
                    const end = Math.min(breakoutCable.fiberCount, start + breakoutCable.fibersPerTube - 1);
                    const allInTube = Array.from({ length: end - start + 1 }, (_, i) => start + i);
                    setBreakoutSelectedFibers((prev) => Array.from(new Set([...prev, ...allInTube])));
                  }}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ActionButton label="İptal" variant="secondary" onPress={() => setBreakoutCable(null)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ActionButton
                      label="Uygula"
                      onPress={() => {
                        const others = activeEnclosure.midspanBreakouts.filter((b) => b.cableGuid !== breakoutCable.cableGuid);
                        const next = breakoutSelectedFibers.map((f) => ({
                          cableGuid: breakoutCable.cableGuid,
                          tubeNo: Math.floor((f - 1) / breakoutCable.fibersPerTube) + 1,
                          fiberNo: f,
                        }));
                        mutateWorking({ ...activeEnclosure, midspanBreakouts: [...others, ...next] });
                        setBreakoutCable(null);
                      }}
                    />
                  </View>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Bulk Move to Tray Modal */}
      <Modal visible={moveTrayModal} transparent animationType="fade" onRequestClose={() => setMoveTrayModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Hedef Kaset Seç ({selectedConnGuids.length} bağlantı)</Text>
            {activeEnclosure.cassettes.map((cas) => (
              <TouchableOpacity
                key={cas.cassetteGuid}
                onPress={() => {
                  const selSet = new Set(selectedConnGuids);
                  pushUndo(`${selectedConnGuids.length} bağlantı ${cas.label}'e taşındı`, activeEnclosure.connections);
                  mutateWorking({
                    ...activeEnclosure,
                    connections: activeEnclosure.connections.map((c) =>
                      selSet.has(c.connectionGuid) ? { ...c, cassetteGuid: cas.cassetteGuid } : c,
                    ),
                  });
                  setSelectedConnGuids([]);
                  setMoveTrayModal(false);
                }}
                style={[styles.itemRow, { borderColor: colors.outline, paddingVertical: 10 }]}
              >
                <Text style={{ color: colors.onSurface, fontWeight: '800' }}>{cas.label} (Kapasite {cas.capacity})</Text>
              </TouchableOpacity>
            ))}
            <ActionButton label="İptal" variant="secondary" onPress={() => setMoveTrayModal(false)} />
          </View>
        </View>
      </Modal>

      {/* Full Edit Splice Modal (Cassette, Slot, dB Loss, Type/Park, Notes, Delete) */}
      <Modal visible={editConn !== null} transparent animationType="fade" onRequestClose={() => setEditConn(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Bağlantıyı Düzenle</Text>
            {editConn ? (
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                {describeConnectionShort(editConn)}
              </Text>
            ) : null}

            {editConnType !== 'PATCH' ? (
              <>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Kaset</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {activeEnclosure.cassettes.map((cas) => (
                    <TouchableOpacity
                      key={cas.cassetteGuid}
                      onPress={() => setEditConnTrayGuid(cas.cassetteGuid)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: editConnTrayGuid === cas.cassetteGuid ? colors.primary : colors.surfaceVariant,
                          borderColor: colors.outline,
                        },
                      ]}
                    >
                      <Text style={{ color: editConnTrayGuid === cas.cassetteGuid ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>
                        {cas.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            ) : (
              <PillBadge label="Ön Panel Patch Cord (Kasetsiz)" color="#8B5CF6" />
            )}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Slot No</Text>
                <TextInput
                  value={editConnSlot}
                  onChangeText={setEditConnSlot}
                  keyboardType="number-pad"
                  placeholder="1..24"
                  placeholderTextColor={colors.onSurfaceVariant}
                  style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Kayıp (dB)</Text>
                <TextInput
                  value={editConnLoss}
                  onChangeText={setEditConnLoss}
                  keyboardType="decimal-pad"
                  placeholder="Örn: 0.05"
                  placeholderTextColor={colors.onSurfaceVariant}
                  style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                />
              </View>
            </View>

            {editConnType === 'PARKED' ? (
              <View style={styles.chipRow}>
                {(['SPARE', 'DARK', 'DAMAGED'] as const).map((p) => (
                  <TouchableOpacity
                    key={p}
                    onPress={() => setEditConnPark(p)}
                    style={[
                      styles.filterChip,
                      { backgroundColor: editConnPark === p ? SIGNAL_AMBER : colors.surfaceVariant, borderColor: colors.outline },
                    ]}
                  >
                    <Text style={{ color: editConnPark === p ? '#111827' : colors.onSurface, fontWeight: '800', fontSize: 11 }}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            <TextInput
              value={editConnNotes}
              onChangeText={setEditConnNotes}
              placeholder="Not (opsiyonel)"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ActionButton label="İptal" variant="secondary" onPress={() => setEditConn(null)} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Uygula"
                  onPress={() => {
                    if (!editConn) return;
                    const parsedSlot = parseInt(editConnSlot.trim(), 10);
                    const nextSlot = Number.isFinite(parsedSlot) && parsedSlot > 0 ? parsedSlot : null;
                    const parsedLoss = parseFloat(editConnLoss.trim().replace(',', '.'));
                    const nextLoss = Number.isFinite(parsedLoss) ? parsedLoss : null;
                    mutateWorking({
                      ...activeEnclosure,
                      connections: activeEnclosure.connections.map((c) =>
                        c.connectionGuid === editConn.connectionGuid
                          ? {
                              ...c,
                              cassetteGuid: editConnTrayGuid || c.cassetteGuid,
                              slotNumber: nextSlot,
                              estimatedLossDb: nextLoss,
                              parkStatus: c.connType === 'PARKED' ? editConnPark : c.parkStatus,
                              notes: editConnNotes.trim() || null,
                            }
                          : c,
                      ),
                    });
                    setEditConn(null);
                  }}
                />
              </View>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (!editConn) return;
                pushUndo('Bağlantı silindi', activeEnclosure.connections);
                mutateWorking({
                  ...activeEnclosure,
                  connections: activeEnclosure.connections.filter((c) => c.connectionGuid !== editConn.connectionGuid),
                });
                setHighlightedConnGuid(null);
                setEditConn(null);
              }}
              style={{ alignItems: 'center', paddingVertical: 6 }}
            >
              <Text style={{ color: SIGNAL_RED, fontWeight: '800', fontSize: 12 }}>Bağlantıyı Kopar / Sil</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Buffer / Tube Combo Box Picker Modal */}
      <Modal
        visible={tubePickerSide !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setTubePickerSide(null)}
      >
        <View style={styles.modalBackdrop}>
          {(() => {
            const isLeft = tubePickerSide === 'LEFT';
            const grp = isLeft ? leftGroup : rightGroup;
            const rows = isLeft ? leftAllRows : rightAllRows;
            const current = isLeft ? leftSelectedTube : rightSelectedTube;
            const onPick = (val: number | 'ALL') => {
              if (isLeft) setLeftSelectedTube(val);
              else setRightSelectedTube(val);
              setTubePickerSide(null);
            };
            const cable = grp?.cable;
            const tubes = cable
              ? Array.from({ length: Math.max(1, cable.tubesCount) }, (_, i) => i + 1)
              : [];
            const totalUsed = rows.filter((r) => connectionMap.has(r.key)).length;
            return (
              <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
                <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                  {isLeft ? 'Sol Ray — Tüp / Buffer Seç' : 'Sağ Ray — Tüp / Buffer Seç'}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.onSurfaceVariant }}>
                  {grp?.label ?? ''}
                </Text>
                <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => onPick('ALL')}
                    style={[
                      styles.tubeModalRow,
                      {
                        backgroundColor: current === 'ALL' ? `${colors.primary}20` : colors.surfaceVariant,
                        borderColor: current === 'ALL' ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <MaterialIcons name="layers" size={18} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: colors.onSurface }}>
                        Tümü ({rows.length} fiber)
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                        {totalUsed}/{rows.length} bağlı
                      </Text>
                    </View>
                    {current === 'ALL' ? <MaterialIcons name="check" size={18} color={colors.primary} /> : null}
                  </TouchableOpacity>

                  {tubes.map((tNo) => {
                    const tRows = rows.filter((r) => r.tubeNo === tNo);
                    if (tRows.length === 0 || !cable) return null;
                    const used = tRows.filter((r) => connectionMap.has(r.key)).length;
                    const done = used === tRows.length;
                    const pct = Math.round((used / tRows.length) * 100);
                    const tc = resolveFiberColor(fiberColorStandards, cable.colorStandardCode, tNo);
                    const selected = current === tNo;
                    return (
                      <TouchableOpacity
                        key={tNo}
                        onPress={() => onPick(tNo)}
                        style={[
                          styles.tubeModalRow,
                          {
                            backgroundColor: selected ? `${colors.primary}20` : colors.surfaceVariant,
                            borderColor: selected ? colors.primary : done ? SIGNAL_GREEN : colors.outline,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.tubeDotLg,
                            { backgroundColor: tc.hexColor, borderColor: tc.borderColor ?? colors.outline },
                          ]}
                        />
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.onSurface }}>
                              T{tNo} {tc.shortCode} ({tc.colorNameTr})
                            </Text>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: done ? SIGNAL_GREEN : colors.onSurfaceVariant }}>
                              {used}/{tRows.length}{done ? ' ✓' : ''}
                            </Text>
                          </View>
                          <View style={[styles.miniBarTrack, { backgroundColor: colors.surface }]}>
                            <View
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                backgroundColor: done ? SIGNAL_GREEN : colors.primary,
                              }}
                            />
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <ActionButton label="Kapat" variant="secondary" onPress={() => setTubePickerSide(null)} />
              </View>
            );
          })()}
        </View>
      </Modal>

      {/* Floating Tepsi Görünümü Window (with Splice Tray Background Image) */}
      <FloatingCassetteTrayModal
        visible={trayModalVisible}
        onClose={() => setTrayModalVisible(false)}
        enclosureName={activeEnclosure.name}
        cassettes={activeEnclosure.cassettes}
        activeCassetteGuid={activeCassetteGuid}
        onSelectCassette={(id) => setActiveCassetteGuid(id)}
        connections={activeEnclosure.connections}
        cables={activeEnclosure.cables}
        odfBlocks={activeEnclosure.odfBlocks}
        splitters={activeEnclosure.splitters}
        fiberColorStandards={fiberColorStandards}
        trayBackgroundImage={TRAY_BG_IMAGE}
        colors={colors}
        onEditConnection={(conn) => openEditSpliceModal(conn)}
        onDeleteConnection={(conn) => {
          pushUndo('Bağlantı silindi', activeEnclosure.connections);
          mutateWorking({
            ...activeEnclosure,
            connections: activeEnclosure.connections.filter((c) => c.connectionGuid !== conn.connectionGuid),
          });
        }}
        onAssignSlot={(conn, slotNo) => {
          mutateWorking({
            ...activeEnclosure,
            connections: activeEnclosure.connections.map((c) =>
              c.connectionGuid === conn.connectionGuid ? { ...c, slotNumber: slotNo } : c,
            ),
          });
          showStatusMessage(`Bağlantı Slot #${slotNo} yuvasına atandı.`, 'success');
        }}
      />

      {/* Shared Camera Capture Modal (reused from Harita / Record Capture) */}
      <PhotoAnnotatorModal
        visible={annotatingFiberPhoto != null}
        photoUri={annotatingFiberPhoto?.uri ?? null}
        onCancel={() => setAnnotatingFiberPhoto(null)}
        onSaved={(newUri, sizeBytes) => {
          if (annotatingFiberPhoto && activeEnclosure) {
            const old = (activeEnclosure.photos ?? []).find(
              (p) => p.photoGuid === annotatingFiberPhoto.photoGuid,
            );
            if (old?.localUri && old.localUri.startsWith('file://') && old.localUri !== newUri) {
              void deleteLocalPhoto(old.localUri);
            }
            mutateWorking({
              ...activeEnclosure,
              photos: (activeEnclosure.photos ?? []).map((p) =>
                p.photoGuid === annotatingFiberPhoto.photoGuid
                  ? { ...p, localUri: newUri, fileSizeBytes: sizeBytes || p.fileSizeBytes, uploadStatus: 'PENDING' }
                  : p,
              ),
            });
            void telemetryManager.logAnalytics({
              eventName: 'fiber_photo_annotated',
              screenName: 'FIBER',
              extras: {
                enclosureGuid: activeEnclosure.enclosureGuid,
                photoGuid: annotatingFiberPhoto.photoGuid,
                fileSizeBytes: sizeBytes,
              },
            });
            showStatusMessage('Fiber fotoğrafı düzenlendi.', 'success');
          }
          setAnnotatingFiberPhoto(null);
        }}
      />

      <CameraCaptureModal
        visible={cameraOpen}
        locationState={locationState}
        fallbackBreadcrumb={appConfig.gpsCacheFallbackEnabled ? lastGoodBreadcrumb : null}
        cacheMaxAgeMinutes={appConfig.gpsCacheMaxAgeMinutes}
        cacheMaxDistanceMeters={appConfig.gpsCacheMaxDistanceMeters}
        liveFreshnessSeconds={appConfig.gpsLiveFreshnessSeconds}
        recordGuid={activeEnclosure.enclosureGuid}
        sequenceNo={(activeEnclosure.photos?.length ?? 0) + 1}
        requiredAccuracyMeters={appConfig.gpsRequiredAccuracyMeters}
        blockOnPoorAccuracy={appConfig.gpsBlockOnPoorAccuracy}
        photoQualityLevel={appConfig.photoQualityLevel}
        onPhotoSaved={(geoPhoto: GeoPhotoRecord) => {
          const nextPhoto: FieldPhotoEntity = {
            photoGuid: geoPhoto.photoGuid,
            recordGuid: activeEnclosure.enclosureGuid,
            sequenceNo: (activeEnclosure.photos?.length ?? 0) + 1,
            fileName: geoPhoto.displayName,
            localUri: geoPhoto.uri,
            fileSizeBytes: geoPhoto.fileSizeBytes,
            latitude: geoPhoto.latitude,
            longitude: geoPhoto.longitude,
            altitudeMeters: geoPhoto.altitudeMeters,
            accuracyMeters: geoPhoto.accuracyMeters,
            locationProvider: geoPhoto.provider,
            locationSource: geoPhoto.locationSource,
            locationFixAgeSeconds: geoPhoto.locationFixAgeSeconds,
            isPrimaryLocation: (activeEnclosure.photos?.length ?? 0) === 0,
            uploadStatus: 'LOCAL_ONLY',
            capturedAtMillis: geoPhoto.timestampMillis,
          };
          mutateWorking({
            ...activeEnclosure,
            photos: [...(activeEnclosure.photos ?? []), nextPhoto],
          });
          setCameraOpen(false);
          showStatusMessage('Fiber fotoğrafı eklendi.', 'success');
        }}
        onError={(msg) => showStatusMessage(msg, 'error')}
        onDismiss={() => setCameraOpen(false)}
      />
      {renderStatusPickerModal()}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Identical Harita map overlays & FAB styles
  topLeftStack: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 64,
    gap: 6,
    alignItems: 'flex-start',
  },
  coordPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    elevation: 4,
  },
  coordPillText: { fontSize: 12, fontWeight: '700' },
  legendPill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    elevation: 3,
  },
  layerChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  layerDot: { width: 8, height: 8, borderRadius: 4 },
  layerChipText: { fontSize: 10.5, fontWeight: '700' },
  editTopCard: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    elevation: 6,
  },
  editTitle: { fontSize: 13, fontWeight: '800' },
  editCoords: { fontSize: 11, fontWeight: '600' },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  confirmBtnText: { fontSize: 12, fontWeight: '800' },
  cancelEditBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  cancelEditText: { fontSize: 12, fontWeight: '700' },
  fabStack: {
    position: 'absolute',
    right: 16,
    bottom: 20,
    gap: 10,
    alignItems: 'flex-end',
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    height: 48,
    borderRadius: 999,
    elevation: 6,
  },
  fabText: { fontSize: 14, fontWeight: '800' },
  fabSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    elevation: 5,
  },
  fabSecondaryText: { fontSize: 13, fontWeight: '800' },
  listThumbBox: {
    width: 54,
    height: 54,
    borderRadius: 11,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  listThumbImg: { width: '100%', height: '100%' },
  listThumbCount: {
    position: 'absolute',
    right: 3,
    bottom: 3,
    backgroundColor: 'rgba(15,23,42,0.82)',
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  setupPhotoCard: {
    width: 96,
    height: 106,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  setupPhotoImg: { width: '100%', height: '100%' },
  setupPhotoPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  removePhotoBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(239,68,68,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedPinCard: {
    position: 'absolute',
    left: 12,
    right: 170,
    bottom: 20,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 9,
    gap: 6,
    elevation: 7,
  },
  pinActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 32,
    borderRadius: 9,
    paddingHorizontal: 8,
  },
  pinIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapBottomBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 14,
    flexDirection: 'row',
    gap: 10,
  },
  mapFabPrimary: {
    flex: 1.15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    borderRadius: 14,
    elevation: 5,
  },
  mapFabSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    elevation: 4,
  },
  listSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '62%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    elevation: 10,
  },
  listSheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  topHeader: { padding: 10, borderBottomWidth: 1, gap: 8 },
  searchInput: { flex: 1, height: 40, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 13 },
  primaryPillBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, height: 36, borderRadius: 10 },
  headerCompactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  smChip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  smBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  encCard: { borderRadius: 14, borderWidth: 1, padding: 11, gap: 5 },
  encTitle: { fontSize: 14, fontWeight: '800' },
  wsHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 7, borderBottomWidth: 1 },
  iconBtn: { padding: 5 },
  subTabBar: { flexDirection: 'row', borderBottomWidth: 1 },
  subTabBtn: { flex: 1, alignItems: 'center', paddingVertical: 9 },
  sectionCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 13.5, fontWeight: '800' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  cassetteBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, gap: 6 },
  cassettePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  visToolbar: { paddingVertical: 5, borderBottomWidth: 1 },
  miniFilterChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  vDivider: { width: 1, height: 18, marginHorizontal: 2 },
  railHeadersRow: { flexDirection: 'row', paddingHorizontal: 4, paddingTop: 4, gap: 4 },
  railHeadBox: { flex: 1, borderRadius: 10, borderWidth: 1, overflow: 'hidden' },
  railHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, paddingVertical: 5, borderBottomWidth: 1 },
  midspanBanner: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4, borderBottomWidth: 1 },
  tubeComboRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 3,
    paddingVertical: 4,
    gap: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tubeComboBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  tubeStepBtn: { padding: 2 },
  tubeModalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  tubeDotLg: { width: 16, height: 16, borderRadius: 8, borderWidth: 1 },
  miniBarTrack: { height: 5, borderRadius: 999, overflow: 'hidden' },
  tubeDotSm: { width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
  fiberRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 9, paddingRight: 5, overflow: 'hidden', gap: 5 },
  tubeAccentBar: { width: 5, alignSelf: 'stretch', borderRightWidth: StyleSheet.hairlineWidth },
  fiberPill: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, borderWidth: 1, position: 'relative', overflow: 'hidden', minWidth: 54, alignItems: 'center' },
  stripeLine: { position: 'absolute', left: 0, right: 0, top: '48%', height: 2.5, opacity: 0.65 },
  fiberPillText: { fontSize: 11, fontWeight: '900', fontFamily: 'monospace' },
  contextBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: 2 },
  matrixRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 11, borderWidth: 1, padding: 10 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 18 },
  modalCard: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 10 },
  modalTitle: { fontSize: 15.5, fontWeight: '800' },
  input: { height: 42, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 13.5 },
  odfFloatTopRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 20,
  },
  odfFloatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    elevation: 4,
  },
  odfPhotoDrawer: {
    position: 'absolute',
    top: 50,
    left: 10,
    right: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 8,
    elevation: 7,
    zIndex: 25,
  },
  odfBottomHint: {
    position: 'absolute',
    left: 12,
    bottom: 22,
    maxWidth: '62%',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    elevation: 3,
    zIndex: 15,
  },
  odfSpeedDialWrap: {
    position: 'absolute',
    right: 14,
    bottom: 16,
    alignItems: 'flex-end',
    zIndex: 30,
  },
  speedDialPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
    elevation: 6,
  },
});
