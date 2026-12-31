import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CaptureLocationMap } from '../components/CaptureLocationMap';
import { ActionButton, PillBadge, SectionCard } from '../components/CommonUI';
import { DynamicTaskForm, isFieldVisible } from '../components/DynamicTaskForm';
import { PhotoAnnotatorModal } from '../components/PhotoAnnotatorModal';
import { getTaskIconDef } from '../constants/mapTaskIcons';
import { useApp } from '../context/AppContext';
import { telemetryManager } from '../telemetry/telemetryManager';
import {
  resolveDeviceAnchorLocation,
  validateManualLocationDistance,
} from '../utils/locationGuard';
import {
  buildMultiShapeGeoJson,
  buildShapeGeoJson,
  computeGeometryMetrics,
  DraftShape,
  LatLonPoint,
  parseGeoJsonShapes,
  summarizeShapes,
} from '../utils/geometryUtils';
import { useResponsive } from '../hooks/useResponsive';
import { evaluateNetworkQuality } from '../sync/networkQualityEvaluator';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';
import {
  DynamicFieldValueItem,
  FieldPhotoEntity,
  TaskDefinition,
  UnifiedMapRecord,
} from '../types/field';

interface FieldCaptureScreenProps {
  onOpenCamera: () => void;
}

type ActiveSheet = 'NONE' | 'CAPTURE' | 'LIST';
type ListFilter = 'ALL' | 'MINE' | 'OTHERS' | 'PENDING';

const COLOR_DB_OTHER = '#8B5CF6';
const COLOR_DB_OWN = '#06B6D4';

function formatDistance(meters: number | null): string | null {
  if (meters == null) return null;
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function originBadge(record: UnifiedMapRecord): { label: string; color: string } {
  switch (record.origin) {
    case 'DB_OTHER':
      return { label: `DB • ${record.createdBy}`, color: COLOR_DB_OTHER };
    case 'DB_OWN':
      return { label: 'AKTARILDI (DB)', color: COLOR_DB_OWN };
    case 'LOCAL_FAILED':
      return { label: 'HATA', color: SIGNAL_RED };
    default:
      return { label: 'BEKLİYOR', color: SIGNAL_AMBER };
  }
}

function parseDynamicValues(json?: string | null): DynamicFieldValueItem[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const FieldCaptureScreen: React.FC<FieldCaptureScreenProps> = ({ onOpenCamera }) => {
  const { colors } = useTheme();
  const { isWideLayout, height: windowHeight } = useResponsive();
  const {
    draft,
    locationState,
    lastGoodBreadcrumb,
    networkState,
    appConfig,
    showStatusMessage,
    taskTypes,
    tasks,
    recordStatuses,
    userAccess,
    activeTask,
    unifiedRecords,
    isBusy,
    isLoadingNearby,
    selectTask,
    updateDynamicField,
    childrenForParent,
    updateDraftPhoto,
    removeDraftPhoto,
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
    saveCurrentFieldRecord,
    clearDraft,
    syncPendingRecords,
    refreshFromOracleApi,
    refreshNearbyRecords,
    deleteUnifiedRecord,
    updateUnifiedRecordStatus,
    loadRemotePhotosForRecord,
    loadingPhotosRecordGuid,
  } = useApp();

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('NONE');
  const [editLocationMode, setEditLocationMode] = useState(false);
  const [pendingManual, setPendingManual] = useState<{ lat: number; lon: number } | null>(null);
  const [drawMode, setDrawMode] = useState<'POINT' | 'LINESTRING' | 'POLYGON'>('POINT');
  const [draftVertices, setDraftVertices] = useState<LatLonPoint[]>([]);
  const [draftShapes, setDraftShapes] = useState<DraftShape[]>([]);
  const [selectedRecordGuid, setSelectedRecordGuid] = useState<string | null>(null);
  const [expandedRecordGuid, setExpandedRecordGuid] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [listFilter, setListFilter] = useState<ListFilter>('ALL');
  const [showLiveLayer, setShowLiveLayer] = useState(true);
  const [showOwnDbLayer, setShowOwnDbLayer] = useState(true);
  const [showOtherDbLayer, setShowOtherDbLayer] = useState(true);
  const [showPendingLayer, setShowPendingLayer] = useState(true);
  const [previewPhoto, setPreviewPhoto] = useState<FieldPhotoEntity | null>(null);
  const [annotatingPhoto, setAnnotatingPhoto] = useState<{ photoGuid: string; uri: string } | null>(null);
  const [taskModalVisible, setTaskModalVisible] = useState(false);
  const [showTaskDesc, setShowTaskDesc] = useState(false);
  const [listSearchOpen, setListSearchOpen] = useState(false);
  const [statusPickerRecord, setStatusPickerRecord] = useState<UnifiedMapRecord | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const slideAnim = useRef(new Animated.Value(0)).current;
  const listRef = useRef<FlatList<UnifiedMapRecord> | null>(null);
  const captureScrollRef = useRef<any>(null);
  const captureScrollYRef = useRef(0);
  const focusedInputRef = useRef<any>(null);
  const keyboardHeightRef = useRef(0);

  const scrollFocusedInputIntoView = (target: any, kbHeight: number) => {
    if (!target || typeof target.measureInWindow !== 'function') return;
    if (kbHeight <= 0) return;
    target.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      if (typeof y !== 'number' || typeof h !== 'number') return;
      const inputBottom = y + h;
      const visibleBottom = windowHeight - kbHeight - 28;
      if (inputBottom > visibleBottom) {
        const delta = inputBottom - visibleBottom;
        captureScrollRef.current?.scrollTo({
          y: Math.max(0, captureScrollYRef.current + delta),
          animated: true,
        });
      }
    });
  };

  const handleCaptureInputFocus = (target: any) => {
    focusedInputRef.current = target;
    setTimeout(() => {
      scrollFocusedInputIntoView(target, keyboardHeightRef.current || 300);
    }, 160);
  };

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e.endCoordinates?.height ?? 0;
      keyboardHeightRef.current = h;
      setKeyboardHeight(h);
      if (focusedInputRef.current) {
        setTimeout(() => {
          scrollFocusedInputIntoView(focusedInputRef.current, h);
        }, 100);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardHeightRef.current = 0;
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [windowHeight]);

  // Keep capture sheet open automatically once a photo is captured
  useEffect(() => {
    if (draft.photos.length > 0 && !editLocationMode) {
      setActiveSheet('CAPTURE');
    }
  }, [draft.photos.length, editLocationMode]);

  const sheetOpen = activeSheet !== 'NONE' && !editLocationMode;

  useEffect(() => {
    Animated.timing(slideAnim, {
      toValue: sheetOpen ? 1 : 0,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [sheetOpen, slideAnim]);

  const primaryPhoto = draft.photos[0] ?? null;
  const hasManual = draft.manualLatitude != null && draft.manualLongitude != null;
  const minPhotoCount = activeTask?.minPhotoCount ?? 1;
  const hasEnoughPhotos = draft.photos.length >= minPhotoCount;

  const missingRequiredField = useMemo(() => {
    if (!activeTask) return draft.selectedChain.length === 0 ? 'Katman' : null;
    const visible = [...activeTask.fields]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter((f) => isFieldVisible(f, activeTask.fields, draft.dynamicValues, draft.selectedChain));
    for (const f of visible) {
      if (!f.isRequired) continue;
      if (f.fieldType === 'CASCADING_DROPDOWN') {
        if (draft.selectedChain.length === 0) return f.label;
      } else {
        const val = (draft.dynamicValues[f.code] ?? f.defaultValue ?? '').trim();
        if (val.length === 0) return f.label;
      }
    }
    return null;
  }, [activeTask, draft.dynamicValues, draft.selectedChain]);

  const canSave = hasEnoughPhotos && missingRequiredField == null;

  const deviceAnchor = useMemo(
    () => resolveDeviceAnchorLocation(locationState, lastGoodBreadcrumb, appConfig),
    [locationState, lastGoodBreadcrumb, appConfig],
  );

  const pendingManualCheck = useMemo(() => {
    if (!pendingManual) return null;
    return validateManualLocationDistance(
      pendingManual.lat,
      pendingManual.lon,
      deviceAnchor,
      appConfig.maxManualLocationDistanceMeters,
    );
  }, [pendingManual, deviceAnchor, appConfig.maxManualLocationDistanceMeters]);

  const allowMultiGeometry = Boolean(activeTask?.allowMultiGeometry);

  const allowedGeometries = useMemo<('POINT' | 'LINESTRING' | 'POLYGON')[]>(() => {
    const list: ('POINT' | 'LINESTRING' | 'POLYGON')[] = [];
    if (activeTask?.allowGeomPoint !== false) list.push('POINT');
    if (activeTask?.allowGeomLineString) list.push('LINESTRING');
    if (activeTask?.allowGeomPolygon) list.push('POLYGON');
    return list.length > 0 ? list : ['POINT'];
  }, [activeTask]);

  useEffect(() => {
    if (!allowedGeometries.includes(drawMode)) {
      setDrawMode(allowedGeometries[0]);
      setDraftVertices([]);
    }
  }, [allowedGeometries, drawMode]);

  useEffect(() => {
    if (!allowMultiGeometry && draftShapes.length > 0) {
      setDraftShapes([]);
    }
  }, [allowMultiGeometry, draftShapes.length]);

  const shapeMetrics = useMemo(
    () => computeGeometryMetrics(drawMode, draftVertices),
    [drawMode, draftVertices],
  );

  const hasValidActiveVertexShape =
    (drawMode === 'LINESTRING' && draftVertices.length >= 2) ||
    (drawMode === 'POLYGON' && draftVertices.length >= 3);

  const canConfirmShape = allowMultiGeometry
    ? draftShapes.length > 0 || hasValidActiveVertexShape
    : drawMode === 'POINT'
      ? Boolean(pendingManual && (!pendingManualCheck || pendingManualCheck.ok))
      : hasValidActiveVertexShape;

  const commitActiveShapeToMulti = () => {
    if (!allowMultiGeometry || !hasValidActiveVertexShape) return;
    setDraftShapes((prev) => [...prev, { type: drawMode, vertices: draftVertices }]);
    setDraftVertices([]);
  };

  const handleFieldManualPick = (lat: number, lon: number) => {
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
        eventName: 'field_manual_location_limit_exceeded',
        message: check.errorMessage,
        extras: {
          drawMode,
          distanceMeters: check.distanceMeters,
          maxDistanceMeters: check.maxDistanceMeters,
          anchorSource: check.anchor?.source ?? 'NONE',
        },
      });
      if (drawMode === 'POINT' && !allowMultiGeometry) {
        setPendingManual({ lat, lon });
      }
      return;
    }
    if (drawMode === 'POINT') {
      if (allowMultiGeometry) {
        setDraftShapes((prev) => [...prev, { type: 'POINT', vertices: [{ lat, lon }] }]);
      } else {
        setPendingManual({ lat, lon });
      }
    } else {
      setDraftVertices((prev) => [...prev, { lat, lon }]);
    }
  };

  const displayManualLat =
    editLocationMode && pendingManual ? pendingManual.lat : draft.manualLatitude;
  const displayManualLon =
    editLocationMode && pendingManual ? pendingManual.lon : draft.manualLongitude;

  // Keep expanded/selected GUID clean if a record was deleted
  useEffect(() => {
    if (selectedRecordGuid && !unifiedRecords.some((r) => r.recordGuid === selectedRecordGuid)) {
      setSelectedRecordGuid(null);
      if (expandedRecordGuid === selectedRecordGuid) setExpandedRecordGuid(null);
    }
  }, [unifiedRecords, selectedRecordGuid, expandedRecordGuid]);

  const eligibility = useMemo(
    () => evaluateNetworkQuality(networkState, appConfig),
    [networkState, appConfig],
  );

  const pendingCount = useMemo(
    () => unifiedRecords.filter((r) => r.syncStatus !== 'SYNCED').length,
    [unifiedRecords],
  );

  const visibleMapRecords = useMemo(
    () =>
      unifiedRecords.filter((r) => {
        if (r.origin === 'DB_OWN') return showOwnDbLayer;
        if (r.origin === 'DB_OTHER') return showOtherDbLayer;
        return showPendingLayer;
      }),
    [unifiedRecords, showOwnDbLayer, showOtherDbLayer, showPendingLayer],
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedRecords.filter((r) => {
      if (listFilter === 'MINE' && !r.canDelete) return false;
      if (listFilter === 'OTHERS' && r.origin !== 'DB_OTHER') return false;
      if (listFilter === 'PENDING' && r.syncStatus === 'SYNCED') return false;
      if (!q) return true;
      return (
        r.dropdownPathLabel.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q) ||
        r.createdBy.toLowerCase().includes(q) ||
        r.recordGuid.toLowerCase().includes(q) ||
        r.photos.some((p) => p.fileName.toLowerCase().includes(q))
      );
    });
  }, [unifiedRecords, searchQuery, listFilter]);

  const groupedTasks = useMemo(() => {
    const map = new Map<
      string,
      { typeName: string; colorHex: string; iconCode?: string; items: TaskDefinition[] }
    >();
    for (const t of tasks) {
      const key = t.taskTypeCode || 'OTHER';
      if (!map.has(key)) {
        const tt = taskTypes.find((x) => x.code.toUpperCase() === key.toUpperCase());
        map.set(key, {
          typeName: t.taskTypeName || 'Görevler',
          colorHex: t.taskTypeColorHex || '#0284C7',
          iconCode: t.taskTypeIconCode || tt?.iconCode,
          items: [],
        });
      }
      map.get(key)!.items.push(t);
    }
    return Array.from(map.entries()).map(([code, g]) => ({ code, ...g }));
  }, [tasks, taskTypes]);

  const confirmDelete = (record: UnifiedMapRecord) => {
    if (!record.canDelete) {
      Alert.alert('Yetki Yok', 'Bu kaydı yalnızca oluşturan kullanıcı silebilir.');
      return;
    }
    Alert.alert(
      'Kaydı Sil',
      `"${record.dropdownPathLabel}" kaydı${
        record.syncStatus === 'SYNCED' ? ' (Oracle veritabanı dahil)' : ''
      } silinsin mi?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Sil',
          style: 'destructive',
          onPress: () => {
            void deleteUnifiedRecord(record);
            if (selectedRecordGuid === record.recordGuid) {
              setSelectedRecordGuid(null);
              setExpandedRecordGuid(null);
            }
          },
        },
      ],
    );
  };

  // Top-left floating coordinates badge
  const acc = locationState.horizontalAccuracyMeters;
  const dotColor =
    acc == null
      ? SIGNAL_RED
      : acc <= appConfig.gpsRequiredAccuracyMeters
        ? SIGNAL_GREEN
        : SIGNAL_AMBER;

  const coordBadgeText = hasManual
    ? `Düzeltilmiş: ${draft.manualLatitude!.toFixed(5)}, ${draft.manualLongitude!.toFixed(5)}`
    : primaryPhoto?.latitude != null && primaryPhoto?.longitude != null
      ? `Foto #1: ${primaryPhoto.latitude.toFixed(5)}, ${primaryPhoto.longitude.toFixed(5)}`
      : locationState.latitude != null && locationState.longitude != null
        ? `${locationState.latitude.toFixed(5)}, ${locationState.longitude.toFixed(5)}`
        : 'Konum aranıyor...';

  const sheetHeightFraction = 0.68;

  const focusRecordInList = (guid: string) => {
    setSelectedRecordGuid(guid);
    setExpandedRecordGuid(guid);
    setSearchQuery('');
    setListFilter('ALL');
    setActiveSheet('LIST');
    const idx = unifiedRecords.findIndex((r) => r.recordGuid === guid);
    if (idx >= 0) {
      setTimeout(() => {
        listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.15 });
      }, 280);
    }
  };

  const sheetTranslateY = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [windowHeight * 0.72, 0],
  });

  // --- Sheet 1: CAPTURE ("Ekle") ---
  const renderCaptureSheet = () => (
    <View style={{ flex: 1 }}>
      <Pressable style={styles.sheetHeader} onPress={() => Keyboard.dismiss()}>
        <View style={[styles.dragHandle, { backgroundColor: `${colors.outline}99` }]} />
        <View style={styles.sheetTitleRow}>
          <Text style={[styles.sheetTitle, { color: colors.onSurface }]}>Yeni Saha Kaydı</Text>
          <View style={styles.sheetHeaderActions}>
            {Boolean(activeTask?.canEditLocation || userAccess.canEditLocation) ? (
              <TouchableOpacity
                style={styles.headerTextBtn}
                onPress={() => {
                  Keyboard.dismiss();
                  setEditLocationMode(true);
                  setPendingManual(
                    draft.manualLatitude != null && draft.manualLongitude != null
                      ? { lat: draft.manualLatitude, lon: draft.manualLongitude }
                      : null,
                  );
                  setActiveSheet('NONE');
                }}
              >
                <MaterialIcons name="edit-location-alt" size={16} color={colors.primary} />
                <Text style={[styles.headerTextBtnLabel, { color: colors.primary }]}>
                  Konumu Düzelt
                </Text>
              </TouchableOpacity>
            ) : null}
            {hasManual ? (
              <TouchableOpacity style={styles.headerIconBtn} onPress={clearManualLocation}>
                <MaterialIcons name="restore" size={19} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => {
                Keyboard.dismiss();
                setActiveSheet('NONE');
              }}
            >
              <MaterialIcons
                name="keyboard-arrow-down"
                size={24}
                color={colors.onSurfaceVariant}
              />
            </TouchableOpacity>
          </View>
        </View>
      </Pressable>

      <ScrollView
        ref={captureScrollRef}
        style={{ flex: 1 }}
        onScroll={(e) => {
          captureScrollYRef.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.sheetScroll,
          keyboardHeight > 0 && { paddingBottom: keyboardHeight + 80 },
        ]}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {/* Active Task Selector Banner (remembered across repeated entries) */}
        {activeTask ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setTaskModalVisible(true)}
            style={[
              styles.taskSelectorCard,
              {
                backgroundColor: colors.surfaceVariant,
                borderColor: activeTask.taskTypeColorHex || colors.primary,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <MaterialIcons
                  name={getTaskIconDef(activeTask.taskTypeIconCode, activeTask.taskTypeCode).materialIcon as any}
                  size={16}
                  color={activeTask.taskTypeColorHex || colors.primary}
                />
                <PillBadge
                  label={activeTask.taskTypeName || activeTask.taskTypeCode}
                  color={activeTask.taskTypeColorHex || colors.primary}
                />
                <PillBadge
                  label={`Min ${minPhotoCount} Foto`}
                  color={hasEnoughPhotos ? SIGNAL_GREEN : SIGNAL_AMBER}
                />
              </View>
              <View style={styles.taskNameRow}>
                <Text style={[styles.taskSelectorName, { color: colors.onSurface, flex: 1 }]}>
                  {activeTask.name}
                </Text>
                {activeTask.description ? (
                  <TouchableOpacity
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    onPress={(e) => {
                      e.stopPropagation();
                      setShowTaskDesc((v) => !v);
                    }}
                    style={[
                      styles.taskInfoBtn,
                      {
                        backgroundColor: showTaskDesc
                          ? `${colors.primary}22`
                          : 'transparent',
                      },
                    ]}
                  >
                    <MaterialIcons
                      name={showTaskDesc ? 'info' : 'info-outline'}
                      size={20}
                      color={colors.primary}
                    />
                  </TouchableOpacity>
                ) : null}
              </View>
              {showTaskDesc && activeTask.description ? (
                <Text
                  style={[
                    styles.taskDescBox,
                    {
                      color: colors.onSurfaceVariant,
                      backgroundColor: colors.surface,
                      borderColor: colors.outline,
                    },
                  ]}
                >
                  {activeTask.description}
                </Text>
              ) : null}
            </View>
            <View style={styles.changeTaskBadge}>
              <MaterialIcons name="swap-horiz" size={18} color={colors.primary} />
              <Text style={[styles.changeTaskText, { color: colors.primary }]}>Değiştir</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {/* Dedicated Shape Drawing Tool Card (shown whenever task permits LINESTRING, POLYGON, or MULTI_GEOMETRY) */}
        {activeTask && (activeTask.allowGeomLineString || activeTask.allowGeomPolygon || activeTask.allowMultiGeometry) ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: `${colors.primary}55`,
              backgroundColor: `${colors.primaryContainer}55`,
              marginBottom: 10,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.onSurface }}>
                Harita Çizim Aracı ({allowedGeometries.map((g) => (g === 'POINT' ? 'Nokta' : g === 'LINESTRING' ? 'Çizgi' : 'Alan')).join(' / ')}
                {activeTask.allowMultiGeometry ? ' • Çoklu' : ''})
              </Text>
              <Text style={{ fontSize: 11.5, color: colors.onSurfaceVariant, marginTop: 2 }}>
                {draft.manualGeometryWkt && draft.manualGeometryType && (draft.manualGeometryType !== 'POINT' || activeTask.allowMultiGeometry)
                  ? draft.manualGeometryType === 'GEOMETRYCOLLECTION'
                    ? `Çizildi: Çoklu Geometri (${summarizeShapes(parseGeoJsonShapes(draft.manualGeometryWkt))})`
                    : `Çizildi: ${
                        draft.manualGeometryType === 'LINESTRING'
                          ? 'Çizgi (LINESTRING)'
                          : draft.manualGeometryType === 'POLYGON'
                            ? 'Alan (POLYGON)'
                            : 'Nokta (POINT)'
                      }`
                  : activeTask.allowMultiGeometry
                    ? 'Tek kayıtta birden fazla şekil (ör. çizgi + noktalar) çizebilirsiniz.'
                    : 'Harita üzerinde şekil çizmek için butona dokunun.'}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                const preferred =
                  activeTask.allowGeomLineString && !activeTask.allowGeomPolygon
                    ? 'LINESTRING'
                    : activeTask.allowGeomPolygon && !activeTask.allowGeomLineString
                      ? 'POLYGON'
                      : allowedGeometries.includes('LINESTRING')
                        ? 'LINESTRING'
                        : allowedGeometries[0];
                setDrawMode(preferred);
                setDraftVertices([]);
                setDraftShapes(
                  activeTask.allowMultiGeometry && draft.manualGeometryWkt
                    ? parseGeoJsonShapes(draft.manualGeometryWkt)
                    : [],
                );
                setPendingManual(null);
                setEditLocationMode(true);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 13,
                paddingVertical: 9,
                borderRadius: 10,
                backgroundColor: colors.primary,
              }}
            >
              <MaterialIcons name="polyline" size={17} color={colors.onPrimary} />
              <Text style={{ color: colors.onPrimary, fontSize: 12.5, fontWeight: '800' }}>
                Haritada Çiz
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 1. Saha Fotoğrafları (Always Shown; minPhotoCount configurable per task, default 1) */}
        <SectionCard
          title={`1. Saha Fotoğrafları (${draft.photos.length}/${minPhotoCount})`}
          subtitle={
            minPhotoCount > 0
              ? `Bu görev için en az ${minPhotoCount} fotoğraf gerekli. İlk fotoğraf ana konumu belirler.`
              : 'İsteğe bağlı fotoğraf ekleyebilirsiniz.'
          }
        >
          {draft.photos.length === 0 ? (
            <ActionButton
              label="İlk Konumlu Fotoğrafı Çek"
              onPress={onOpenCamera}
              icon={<MaterialIcons name="photo-camera" size={20} color={colors.onPrimary} />}
            />
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.photoStrip}
            >
              {draft.photos.map((photo, idx) => (
                <View
                  key={photo.photoGuid}
                  style={[
                    styles.photoCard,
                    {
                      borderColor: idx === 0 ? SIGNAL_GREEN : colors.outline,
                      borderWidth: idx === 0 ? 2 : 1,
                    },
                  ]}
                >
                  <Image source={{ uri: photo.uri }} style={styles.photoThumb} />
                  {idx === 0 ? (
                    <View style={styles.primaryBadge}>
                      <Text style={styles.primaryBadgeText}>ANA KONUM</Text>
                    </View>
                  ) : null}
                  <TouchableOpacity
                    style={styles.removePhotoBtn}
                    onPress={() => removeDraftPhoto(photo.photoGuid)}
                  >
                    <MaterialIcons name="close" size={14} color="#fff" />
                  </TouchableOpacity>
                  {activeTask?.canDrawOnPhoto ? (
                    <TouchableOpacity
                      style={[
                        styles.removePhotoBtn,
                        { top: 34, backgroundColor: 'rgba(2,132,199,0.92)' },
                      ]}
                      onPress={() => setAnnotatingPhoto({ photoGuid: photo.photoGuid, uri: photo.uri })}
                    >
                      <MaterialIcons name="edit" size={14} color="#fff" />
                    </TouchableOpacity>
                  ) : null}
                  <View style={styles.photoFooterOverlay}>
                    <Text
                      style={[
                        styles.photoAccText,
                        photo.locationSource === 'CACHED_LAST_GOOD' && { color: '#BAE6FD' },
                      ]}
                      numberOfLines={1}
                    >
                      #{photo.sequenceNo} •{' '}
                      {photo.locationSource === 'CACHED_LAST_GOOD'
                        ? `ÖNBELLEK ${photo.locationFixAgeSeconds ?? 0}sn`
                        : photo.accuracyMeters != null
                          ? `±${photo.accuracyMeters.toFixed(1)}m`
                          : 'GPS Yok'}
                    </Text>
                    <Text style={styles.photoNameText} numberOfLines={1}>
                      {photo.displayName.slice(-14)}
                    </Text>
                  </View>
                </View>
              ))}

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onOpenCamera}
                style={[
                  styles.addPhotoTile,
                  {
                    backgroundColor: `${colors.primaryContainer}88`,
                    borderColor: `${colors.primary}88`,
                  },
                ]}
              >
                <MaterialIcons name="add-a-photo" size={26} color={colors.primary} />
                <Text style={[styles.addPhotoLabel, { color: colors.primary }]}>
                  Fotoğraf Ekle
                </Text>
              </TouchableOpacity>
            </ScrollView>
          )}
        </SectionCard>

        {/* 2. Dynamic Task Form Fields (Cascading Dropdowns, Text, Number, Date, Radio, Checkbox, Conditional) */}
        {activeTask ? (
          <SectionCard
            title={`2. ${activeTask.name}`}
            subtitle="Zorunlu alanlar (*) ile işaretlenmiştir."
          >
            <DynamicTaskForm
              task={activeTask}
              dynamicValues={draft.dynamicValues}
              selectedChain={draft.selectedChain}
              childrenForParent={childrenForParent}
              onChangeValue={updateDynamicField}
              onSelectCascading={selectDropdownAtLevel}
              onClearCascadingFromLevel={clearDropdownFromLevel}
              onInputFocus={handleCaptureInputFocus}
            />
          </SectionCard>
        ) : null}

        {/* 3. Notlar (Always Shown) + Optional Miktar/Maliyet */}
        <SectionCard
          title={activeTask?.showAmountCost === false ? '3. Notlar' : '3. Notlar, Miktar ve Maliyet'}
          subtitle={
            activeTask?.showAmountCost === false
              ? 'Saha gözlemlerinizi ve ek açıklamalarınızı girin.'
              : draft.costAutoFilledFrom
                ? `Maliyet '${draft.costAutoFilledFrom}' × ${draft.amount} üzerinden önerildi`
                : 'Gözlem notunu, miktarı ve tahmini maliyeti girin.'
          }
        >
          {activeTask?.showAmountCost === false ? (
            <TextInput
              value={draft.notes}
              onChangeText={updateNotes}
              onFocus={(e) => handleCaptureInputFocus(e.target)}
              placeholder="Durum, saha gözlemi, ek açıklama..."
              placeholderTextColor={colors.onSurfaceVariant}
              multiline
              numberOfLines={3}
              style={[
                styles.notesInput,
                {
                  minHeight: 82,
                  backgroundColor: colors.surfaceVariant,
                  borderColor: colors.outline,
                  color: colors.onSurface,
                },
              ]}
            />
          ) : (
            <View style={styles.detailsRow}>
              <View style={{ flex: 1.3 }}>
                <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>Notlar</Text>
                <TextInput
                  value={draft.notes}
                  onChangeText={updateNotes}
                  onFocus={(e) => handleCaptureInputFocus(e.target)}
                  placeholder="Durum, konum detayı..."
                  placeholderTextColor={colors.onSurfaceVariant}
                  multiline
                  numberOfLines={4}
                  style={[
                    styles.notesInput,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderColor: colors.outline,
                      color: colors.onSurface,
                    },
                  ]}
                />
              </View>
              <View style={{ flex: 1, gap: 8 }}>
                <View
                  style={[
                    styles.amountBox,
                    { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
                  ]}
                >
                  <Text style={[styles.amountTitle, { color: colors.onSurfaceVariant }]}>Miktar</Text>
                  <View style={styles.stepperRow}>
                    <TouchableOpacity
                      disabled={draft.amount <= 1}
                      onPress={decrementAmount}
                      style={[
                        styles.stepBtn,
                        {
                          backgroundColor: colors.primaryContainer,
                          opacity: draft.amount <= 1 ? 0.4 : 1,
                        },
                      ]}
                    >
                      <MaterialIcons name="remove" size={16} color={colors.onPrimaryContainer} />
                    </TouchableOpacity>
                    <TextInput
                      value={draft.amountText}
                      onChangeText={updateAmountText}
                      onFocus={(e) => handleCaptureInputFocus(e.target)}
                      keyboardType="number-pad"
                      style={[styles.amountTextInput, { color: colors.onSurface }]}
                    />
                    <TouchableOpacity
                      onPress={incrementAmount}
                      style={[styles.stepBtn, { backgroundColor: colors.primaryContainer }]}
                    >
                      <MaterialIcons name="add" size={16} color={colors.onPrimaryContainer} />
                    </TouchableOpacity>
                  </View>
                </View>
                <View>
                  <Text style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>
                    Maliyet ({draft.selectedChain[draft.selectedChain.length - 1]?.currencyCode || 'USD'})
                  </Text>
                  <TextInput
                    value={draft.estimatedCostText}
                    onChangeText={updateEstimatedCost}
                    onFocus={(e) => handleCaptureInputFocus(e.target)}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={[
                      styles.costInput,
                      {
                        backgroundColor: colors.surfaceVariant,
                        borderColor: colors.outline,
                        color: colors.onSurface,
                      },
                    ]}
                  />
                </View>
              </View>
            </View>
          )}
        </SectionCard>

        <View style={styles.footerButtons}>
          <ActionButton
            label="Temizle"
            variant="outline"
            onPress={() => {
              clearDraft();
              setActiveSheet('NONE');
            }}
            style={{ flex: 0.36 }}
            icon={<MaterialIcons name="refresh" size={18} color={colors.primary} />}
          />
          <ActionButton
            label={
              canSave
                ? `Kaydet (${draft.photos.length} Foto)`
                : !hasEnoughPhotos
                  ? `En Az ${minPhotoCount} Foto Gerekli (${draft.photos.length}/${minPhotoCount})`
                  : `Eksik: ${missingRequiredField}`
            }
            variant="primary"
            disabled={!canSave}
            onPress={() => {
              void saveCurrentFieldRecord();
              setActiveSheet('NONE');
            }}
            style={{ flex: 0.64 }}
            icon={<MaterialIcons name="save" size={18} color={colors.onPrimary} />}
          />
        </View>
      </ScrollView>
    </View>
  );

  // --- Sheet 2: LIST ("Listele") — Compact Toolbar Layout ---
  const renderListSheet = () => (
    <View style={{ flex: 1 }}>
      <Pressable style={styles.sheetHeader} onPress={() => Keyboard.dismiss()}>
        <View style={[styles.dragHandle, { backgroundColor: `${colors.outline}99` }]} />
        <View style={styles.sheetTitleRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.sheetTitle, { color: colors.onSurface }]}>
              Kayıtlar ({filteredRecords.length})
            </Text>
            <Text style={[styles.sheetSub, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
              {appConfig.mapNearbyRadiusMeters}m
              {appConfig.mapNearbyDaysWindow > 0 ? ` • Son ${appConfig.mapNearbyDaysWindow} gün` : ''}
            </Text>
          </View>
          <View style={styles.sheetHeaderActions}>
            {pendingCount > 0 ? (
              <TouchableOpacity
                disabled={isBusy}
                onPress={() => {
                  if (!eligibility.isEligible) {
                    Alert.alert(
                      'Ağ Koşulları Yetersiz',
                      `${eligibility.reason}\n\nYine de ${pendingCount} bekleyen kaydı zorla aktarmak ister misiniz?`,
                      [
                        { text: 'Vazgeç', style: 'cancel' },
                        { text: 'Zorla Aktar', onPress: () => void syncPendingRecords(true) },
                      ],
                    );
                  } else {
                    void syncPendingRecords(false);
                  }
                }}
                style={[styles.headerSyncPill, { backgroundColor: colors.primary }]}
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <MaterialIcons name="cloud-upload" size={14} color={colors.onPrimary} />
                )}
                <Text style={[styles.headerSyncPillText, { color: colors.onPrimary }]}>
                  Aktar ({pendingCount})
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[
                styles.headerIconBtn,
                listSearchOpen && { backgroundColor: `${colors.primary}22`, borderRadius: 8 },
              ]}
              onPress={() => {
                setListSearchOpen((v) => {
                  if (v) setSearchQuery('');
                  return !v;
                });
              }}
            >
              <MaterialIcons
                name={listSearchOpen ? 'search-off' : 'search'}
                size={20}
                color={listSearchOpen ? colors.primary : colors.onSurfaceVariant}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerIconBtn}
              disabled={isLoadingNearby}
              onPress={() => void refreshNearbyRecords(false)}
            >
              {isLoadingNearby ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialIcons name="refresh" size={20} color={colors.primary} />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => {
                Keyboard.dismiss();
                setActiveSheet('NONE');
              }}
            >
              <MaterialIcons
                name="keyboard-arrow-down"
                size={24}
                color={colors.onSurfaceVariant}
              />
            </TouchableOpacity>
          </View>
        </View>
      </Pressable>

      {/* Compact Toolbar: Collapsible Search + Single-Line Filter Chips */}
      <View style={styles.listToolbar}>
        {listSearchOpen || searchQuery.length > 0 ? (
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
            ]}
          >
            <MaterialIcons name="search" size={17} color={colors.onSurfaceVariant} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus={listSearchOpen}
              placeholder="Kategori, not, oluşturan, GUID ara..."
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.searchInput, { color: colors.onSurface }]}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <MaterialIcons name="close" size={17} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {(
            [
              { id: 'ALL', label: 'Tümü' },
              { id: 'MINE', label: 'Benim' },
              { id: 'OTHERS', label: 'Diğer' },
              { id: 'PENDING', label: `Bekleyen (${pendingCount})` },
            ] as { id: ListFilter; label: string }[]
          ).map((f) => {
            const active = listFilter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.primary : colors.surfaceVariant,
                    borderColor: active ? colors.primary : colors.outline,
                  },
                ]}
                onPress={() => setListFilter(f.id)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? colors.onPrimary : colors.onSurface },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        ref={listRef}
        data={filteredRecords}
        keyExtractor={(item) => item.recordGuid}
        onScrollToIndexFailed={() => {}}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <MaterialIcons name="inbox" size={36} color={colors.onSurfaceVariant} />
            <Text style={[styles.emptyText, { color: colors.onSurfaceVariant }]}>
              Gösterilecek kayıt bulunamadı.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const badge = originBadge(item);
          const distLabel = formatDistance(item.distanceMeters);
          const isSelected = item.recordGuid === selectedRecordGuid;
          const isExpanded = item.recordGuid === expandedRecordGuid;
          const firstPhoto = item.photos[0] ?? null;
          const dynItems = isExpanded ? parseDynamicValues(item.dynamicValuesJson) : [];
          const matchedTaskType = item.taskTypeCode
            ? taskTypes.find((tt) => tt.code.toUpperCase() === item.taskTypeCode!.toUpperCase())
            : undefined;
          const taskIcon = getTaskIconDef(matchedTaskType?.iconCode, item.taskTypeCode);
          const statusDef =
            recordStatuses.find((s) => s.code.toUpperCase() === (item.recordStatus || 'ACIK').toUpperCase()) ??
            recordStatuses[0] ?? { code: 'ACIK', name: 'Açık', colorHex: '#0284C7', includeInMobileSync: true, sortOrder: 10 };
          const canEditStatus = Boolean(userAccess.canChangeRecordStatus);

          return (
            <View
              style={[
                styles.recordCard,
                {
                  backgroundColor: colors.surfaceVariant,
                  borderColor: isSelected ? colors.primary : colors.outline,
                  borderWidth: isSelected ? 1.8 : 1,
                },
              ]}
            >
              {/* Compact Horizontal Row: Photo on left, Info on right (tap header to expand/collapse) */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  setSelectedRecordGuid(item.recordGuid);
                  setExpandedRecordGuid((prev) =>
                    prev === item.recordGuid ? null : item.recordGuid,
                  );
                }}
                style={styles.compactRow}
              >
                {firstPhoto ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setPreviewPhoto(firstPhoto)}
                    style={styles.compactThumbWrap}
                  >
                    <Image source={{ uri: firstPhoto.localUri }} style={styles.compactThumb} />
                    {item.photoCount > 1 ? (
                      <View style={styles.photoCountChip}>
                        <Text style={styles.photoCountChipText}>+{item.photoCount - 1}</Text>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                ) : (
                  <View
                    style={[
                      styles.compactThumbPlaceholder,
                      { backgroundColor: colors.surface, borderColor: colors.outline },
                    ]}
                  >
                    <MaterialIcons
                      name={taskIcon.materialIcon as any}
                      size={22}
                      color={badge.color}
                    />
                    {item.photoCount > 0 ? (
                      <Text style={[styles.compactThumbCount, { color: colors.onSurfaceVariant }]}>
                        {item.photoCount} foto
                      </Text>
                    ) : null}
                  </View>
                )}

                <View style={styles.compactInfo}>
                  <View style={styles.compactHeaderLine}>
                    <Text style={[styles.recordTitle, { color: colors.onSurface, flex: 1 }]}>
                      {item.dropdownPathLabel}
                    </Text>
                    <MaterialIcons
                      name={isExpanded ? 'expand-less' : 'expand-more'}
                      size={20}
                      color={colors.onSurfaceVariant}
                    />
                  </View>

                  <View style={styles.compactMetaLine}>
                    <PillBadge label={badge.label} color={badge.color} />
                    <PillBadge label={statusDef.name} color={statusDef.colorHex} />
                    <Text
                      style={[styles.recordSub, { color: colors.onSurfaceVariant, flex: 1 }]}
                      numberOfLines={1}
                    >
                      {item.createdBy}
                      {distLabel ? ` • ${distLabel}` : ''}
                    </Text>
                  </View>

                  <Text
                    style={[styles.recordSub, { color: colors.onSurfaceVariant }]}
                    numberOfLines={1}
                  >
                    {new Date(item.capturedAtMillis).toLocaleString('tr-TR')} • Miktar: {item.amount}
                    {item.estimatedCost != null
                      ? ` • ${item.estimatedCost.toFixed(2)} ${item.currencyCode}`
                      : ''}
                  </Text>
                </View>
              </TouchableOpacity>

              {/* Inline Expandable Detail Section (unified for both map tap & list tap) */}
              {isExpanded ? (
                <View style={[styles.expandedBox, { borderTopColor: colors.outline }]}>
                  {item.notes ? (
                    <View style={styles.expandedBlock}>
                      <Text style={[styles.detailStatLabel, { color: colors.onSurfaceVariant }]}>
                        Notlar
                      </Text>
                      <Text style={[styles.recordNotes, { color: colors.onSurface }]}>
                        {item.notes}
                      </Text>
                    </View>
                  ) : null}

                  {dynItems.length > 0 ? (
                    <View style={styles.expandedBlock}>
                      <Text style={[styles.detailStatLabel, { color: colors.onSurfaceVariant }]}>
                        {item.taskName ? `${item.taskName} • Alanlar` : 'Form Alanları'}
                      </Text>
                      {dynItems.map((dv, idx) => (
                        <View key={`${dv.fieldCode}-${idx}`} style={styles.dynRow}>
                          <Text style={[styles.dynLabel, { color: colors.onSurfaceVariant }]}>
                            {dv.fieldLabel}:
                          </Text>
                          <Text style={[styles.dynVal, { color: colors.onSurface }]}>
                            {dv.fieldType === 'CHECKBOX'
                              ? dv.valueText === 'true'
                                ? 'Evet'
                                : 'Hayır'
                              : dv.valueText ?? (dv.valueNum != null ? String(dv.valueNum) : '—')}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {/* Business Record Status Dropdown (Editable for permitted roles like ADMIN; Read-Only for others) */}
                  <View style={styles.expandedBlock}>
                    <Text style={[styles.detailStatLabel, { color: colors.onSurfaceVariant }]}>
                      Kayıt Durumu {!canEditStatus ? '(Salt Okunur)' : ''}
                    </Text>
                    <TouchableOpacity
                      disabled={!canEditStatus || isBusy}
                      activeOpacity={0.75}
                      onPress={() => setStatusPickerRecord(item)}
                      style={[
                        styles.statusDropdownTrigger,
                        {
                          backgroundColor: colors.surface,
                          borderColor: canEditStatus ? statusDef.colorHex : colors.outline,
                          opacity: canEditStatus ? 1 : 0.72,
                        },
                      ]}
                    >
                      <View style={[styles.legendCircle, { backgroundColor: statusDef.colorHex }]} />
                      <Text style={[styles.statusDropdownText, { color: colors.onSurface, flex: 1 }]}>
                        {statusDef.name} ({statusDef.code})
                      </Text>
                      <MaterialIcons
                        name={canEditStatus ? 'arrow-drop-down' : 'lock-outline'}
                        size={18}
                        color={canEditStatus ? colors.primary : colors.onSurfaceVariant}
                      />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.expandedBlock}>
                    <Text style={[styles.detailStatLabel, { color: colors.onSurfaceVariant }]}>
                      Konum (GeoJSON • {item.geometryType || 'POINT'})
                    </Text>
                    <Text selectable style={[styles.coordMono, { color: colors.onSurface }]}>
                      {item.geometryWkt
                        ? item.geometryWkt
                        : item.latitude != null && item.longitude != null
                          ? `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}`
                          : 'Konum bilgisi yok'}
                      {item.accuracyMeters != null
                        ? ` (±${item.accuracyMeters.toFixed(1)}m)`
                        : ''}
                      {` • ${item.locationSource}`}
                    </Text>
                    {item.recoveryLatitude != null && item.recoveryLongitude != null ? (
                      <Text style={[styles.coordMono, { color: SIGNAL_GREEN }]}>
                        Çıkış GPS: {item.recoveryLatitude.toFixed(5)},{' '}
                        {item.recoveryLongitude.toFixed(5)} (±
                        {item.recoveryAccuracyMeters?.toFixed(0)}m)
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.expandedBlock}>
                    <Text style={[styles.detailStatLabel, { color: colors.onSurfaceVariant }]}>
                      Kayıt GUID
                    </Text>
                    <Text selectable style={[styles.coordMono, { color: colors.onSurface }]}>
                      {item.recordGuid}
                    </Text>
                  </View>

                  {item.photos.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.thumbRow}
                    >
                      {item.photos.map((p) => (
                        <TouchableOpacity key={p.photoGuid} onPress={() => setPreviewPhoto(p)}>
                          <Image source={{ uri: p.localUri }} style={styles.thumb} />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  ) : item.photoCount > 0 ? (
                    <TouchableOpacity
                      disabled={loadingPhotosRecordGuid === item.recordGuid}
                      activeOpacity={0.8}
                      onPress={() => void loadRemotePhotosForRecord(item.recordGuid)}
                      style={[
                        styles.statusDropdownTrigger,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.primary,
                          justifyContent: 'center',
                          gap: 8,
                        },
                      ]}
                    >
                      {loadingPhotosRecordGuid === item.recordGuid ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <MaterialIcons name="cloud-download" size={18} color={colors.primary} />
                      )}
                      <Text style={[styles.statusDropdownText, { color: colors.primary }]}>
                        {loadingPhotosRecordGuid === item.recordGuid
                          ? 'Fotoğraflar indiriliyor...'
                          : `Fotoğrafları İndir (${item.photoCount})`}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.expandedFooter}>
                    {!item.canDelete ? (
                      <View style={[styles.inlineReadOnly, { flex: 1 }]}>
                        <MaterialIcons
                          name="lock-outline"
                          size={14}
                          color={colors.onSurfaceVariant}
                        />
                        <Text
                          style={[styles.recordMeta, { color: colors.onSurfaceVariant, flex: 1 }]}
                          numberOfLines={2}
                        >
                          Yalnızca oluşturan ({item.createdBy}) veya yetkili yönetici silebilir
                        </Text>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      disabled={!item.canDelete}
                      style={[
                        styles.smallBtn,
                        {
                          backgroundColor: item.canDelete
                            ? colors.errorContainer
                            : colors.surface,
                          borderColor: colors.outline,
                          borderWidth: item.canDelete ? 0 : 1,
                          opacity: item.canDelete ? 1 : 0.45,
                        },
                      ]}
                      onPress={() => confirmDelete(item)}
                    >
                      <MaterialIcons
                        name="delete-outline"
                        size={15}
                        color={
                          item.canDelete
                            ? colors.onErrorContainer
                            : colors.onSurfaceVariant
                        }
                      />
                      <Text
                        style={[
                          styles.smallBtnText,
                          {
                            color: item.canDelete
                              ? colors.onErrorContainer
                              : colors.onSurfaceVariant,
                          },
                        ]}
                      >
                        Kaydı Sil
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );

  return (
    <View style={styles.root}>
      {/* 1. Unified Full-Screen Interactive Basemap (Live GPS + Draft Pins + All Nearby DB Records) */}
      <CaptureLocationMap
        tileUrlTemplate={appConfig.mapTileUrlTemplate}
        defaultCenterLat={appConfig.mapDefaultCenterLat}
        defaultCenterLon={appConfig.mapDefaultCenterLon}
        liveLatitude={locationState.latitude}
        liveLongitude={locationState.longitude}
        liveAccuracyMeters={locationState.horizontalAccuracyMeters}
        showLiveLocation={showLiveLayer}
        photos={draft.photos}
        manualLatitude={!allowMultiGeometry && drawMode === 'POINT' ? displayManualLat : null}
        manualLongitude={!allowMultiGeometry && drawMode === 'POINT' ? displayManualLon : null}
        anchorLatitude={deviceAnchor?.latitude ?? null}
        anchorLongitude={deviceAnchor?.longitude ?? null}
        maxManualDistanceMeters={appConfig.maxManualLocationDistanceMeters}
        drawMode={drawMode}
        draftVertices={editLocationMode ? draftVertices : []}
        draftShapes={
          editLocationMode
            ? draftShapes
            : draft.manualGeometryWkt && draft.manualGeometryType && draft.manualGeometryType !== 'POINT'
              ? parseGeoJsonShapes(draft.manualGeometryWkt)
              : []
        }
        records={visibleMapRecords}
        taskTypes={taskTypes}
        selectedRecordGuid={selectedRecordGuid}
        editMode={editLocationMode}
        bottomOcclusionFraction={sheetOpen ? sheetHeightFraction : 0}
        rightOcclusionPx={0}
        zoomButtonsBottomOffset={sheetOpen ? windowHeight * sheetHeightFraction + 12 : 20}
        onFetchNearby={() => void refreshNearbyRecords(false)}
        isFetchingNearby={isLoadingNearby}
        onManualLocationPicked={handleFieldManualPick}
        onSelectRecord={focusRecordInList}
      />

      {/* Tap anywhere outside open sheet (phone & tablet): dismiss keyboard first, else close sheet */}
      {sheetOpen ? (
        <Pressable
          style={styles.outsideDismissBackdrop}
          onPress={() => {
            if (keyboardHeightRef.current > 0) {
              Keyboard.dismiss();
            } else {
              setActiveSheet('NONE');
            }
          }}
        />
      ) : null}

      {/* 2. Top Floating Bar: Manual Pin Confirm OR Coordinates + Legend Pill */}
      {editLocationMode ? (
        <View
          style={[
            styles.editTopCard,
            {
              backgroundColor: `${colors.surface}F2`,
              borderColor: `${SIGNAL_RED}B3`,
              maxWidth: isWideLayout ? 560 : undefined,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.editTitle, { color: colors.onSurface }]}>
              {allowMultiGeometry
                ? drawMode === 'POINT'
                  ? `Çoklu Çizim • Nokta Ekle`
                  : drawMode === 'LINESTRING'
                    ? `Çoklu Çizim • Çizgi (${draftVertices.length} nokta • ${shapeMetrics.lengthMeters}m)`
                    : `Çoklu Çizim • Alan (${draftVertices.length} köşe • ${shapeMetrics.areaSqMeters} m²)`
                : drawMode === 'POINT'
                  ? 'Haritadan Konum Seçin'
                  : drawMode === 'LINESTRING'
                    ? `Çizgi Çizin (${draftVertices.length} nokta • ${shapeMetrics.lengthMeters}m)`
                    : `Alan Çizin (${draftVertices.length} köşe • ${shapeMetrics.areaSqMeters} m²)`}
            </Text>
            {allowedGeometries.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6, marginBottom: 4 }}>
                {allowedGeometries.map((g) => {
                  const active = drawMode === g;
                  const lbl = g === 'POINT' ? 'Nokta' : g === 'LINESTRING' ? 'Çizgi' : 'Alan';
                  return (
                    <TouchableOpacity
                      key={g}
                      onPress={() => {
                        if (allowMultiGeometry && hasValidActiveVertexShape) {
                          commitActiveShapeToMulti();
                        } else {
                          setDraftVertices([]);
                        }
                        setDrawMode(g);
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
                {allowMultiGeometry && hasValidActiveVertexShape ? (
                  <TouchableOpacity
                    onPress={commitActiveShapeToMulti}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: '#10B981',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>
                      + Şekli Ekle
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : allowMultiGeometry && hasValidActiveVertexShape ? (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, marginBottom: 4 }}>
                <TouchableOpacity
                  onPress={commitActiveShapeToMulti}
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    borderRadius: 999,
                    backgroundColor: '#10B981',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>
                    + Şekli Ekle
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
            <Text style={[styles.editCoords, { color: !allowMultiGeometry && drawMode === 'POINT' && pendingManualCheck && !pendingManualCheck.ok ? SIGNAL_RED : colors.onSurfaceVariant }]}>
              {allowMultiGeometry
                ? draftShapes.length > 0
                  ? `Eklenen: ${summarizeShapes(draftShapes)}${
                      drawMode === 'POINT'
                        ? ' • Yeni nokta için haritaya dokunun'
                        : ' • Yeni şekil çizin veya Tamam deyin'
                    }`
                  : drawMode === 'POINT'
                    ? 'Nokta eklemek için haritaya dokunun (birden fazla ekleyebilirsiniz)'
                    : drawMode === 'LINESTRING'
                      ? 'En az 2 nokta ekleyin, sonra "+ Şekli Ekle" veya "Tamam" deyin'
                      : 'En az 3 köşe ekleyin, sonra "+ Şekli Ekle" veya "Tamam" deyin'
                : drawMode === 'POINT'
                  ? pendingManual
                    ? `${pendingManual.lat.toFixed(5)}, ${pendingManual.lon.toFixed(5)}${
                        pendingManualCheck?.distanceMeters != null
                          ? ` • ${pendingManualCheck.distanceMeters}m${appConfig.maxManualLocationDistanceMeters > 0 ? ` / maks. ${appConfig.maxManualLocationDistanceMeters}m` : ''}`
                          : ''
                      }`
                    : appConfig.maxManualLocationDistanceMeters > 0
                      ? `Mevcut konumdan maks. ${appConfig.maxManualLocationDistanceMeters}m içinde dokunun`
                      : 'İstediğiniz noktaya dokunun'
                  : drawMode === 'LINESTRING'
                    ? `En az 2 nokta ekleyin${appConfig.maxManualLocationDistanceMeters > 0 ? ` (her nokta ≤ ${appConfig.maxManualLocationDistanceMeters}m)` : ''}`
                    : `En az 3 köşe ekleyin${appConfig.maxManualLocationDistanceMeters > 0 ? ` (her köşe ≤ ${appConfig.maxManualLocationDistanceMeters}m)` : ''}`}
            </Text>
          </View>
          {((drawMode !== 'POINT' && draftVertices.length > 0) || (allowMultiGeometry && draftShapes.length > 0)) ? (
            <TouchableOpacity
              style={[styles.cancelEditBtn, { borderColor: colors.outline, paddingHorizontal: 8 }]}
              onPress={() => {
                if (draftVertices.length > 0) {
                  setDraftVertices((prev) => prev.slice(0, -1));
                } else if (allowMultiGeometry && draftShapes.length > 0) {
                  setDraftShapes((prev) => prev.slice(0, -1));
                }
              }}
            >
              <MaterialIcons name="undo" size={16} color={colors.onSurface} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            disabled={!canConfirmShape}
            style={[
              styles.confirmBtn,
              {
                backgroundColor: colors.primary,
                opacity: canConfirmShape ? 1 : 0.45,
              },
            ]}
            onPress={() => {
              if (allowMultiGeometry) {
                const finalShapes: DraftShape[] = hasValidActiveVertexShape
                  ? [...draftShapes, { type: drawMode, vertices: draftVertices }]
                  : [...draftShapes];
                const built = buildMultiShapeGeoJson(finalShapes);
                if (built) {
                  setManualGeometry(
                    built.geometryType,
                    built.geoJson,
                    built.centroid.lat,
                    built.centroid.lon,
                  );
                }
              } else if (drawMode === 'POINT') {
                if (pendingManual) {
                  const check = validateManualLocationDistance(
                    pendingManual.lat,
                    pendingManual.lon,
                    deviceAnchor,
                    appConfig.maxManualLocationDistanceMeters,
                  );
                  if (!check.ok) {
                    showStatusMessage(check.errorMessage || 'Konum limiti aşıldı.', 'warning');
                    return;
                  }
                  setManualLocation(pendingManual.lat, pendingManual.lon);
                }
              } else {
                const wkt = buildShapeGeoJson(drawMode, draftVertices);
                const c = shapeMetrics.centroid;
                if (wkt && c) {
                  setManualGeometry(drawMode, wkt, c.lat, c.lon);
                }
              }
              setPendingManual(null);
              setDraftVertices([]);
              setDraftShapes([]);
              setEditLocationMode(false);
              setActiveSheet('CAPTURE');
            }}
          >
            <MaterialIcons name="check" size={16} color={colors.onPrimary} />
            <Text style={[styles.confirmBtnText, { color: colors.onPrimary }]}>Tamam</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.cancelEditBtn, { borderColor: colors.outline }]}
            onPress={() => {
              setPendingManual(null);
              setDraftVertices([]);
              setDraftShapes([]);
              setEditLocationMode(false);
              setActiveSheet('CAPTURE');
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
            <MaterialIcons name="location-on" size={16} color={dotColor} />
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
            <LayerToggleChip
              color="#0284C7"
              label="Konumum"
              active={showLiveLayer}
              onPress={() => setShowLiveLayer((v) => !v)}
            />
            <LayerToggleChip
              color={COLOR_DB_OWN}
              label="Benim"
              active={showOwnDbLayer}
              onPress={() => setShowOwnDbLayer((v) => !v)}
            />
            <LayerToggleChip
              color={COLOR_DB_OTHER}
              label="Diğer DB"
              active={showOtherDbLayer}
              onPress={() => setShowOtherDbLayer((v) => !v)}
            />
            <LayerToggleChip
              color={SIGNAL_AMBER}
              label="Bekleyen"
              active={showPendingLayer}
              onPress={() => setShowPendingLayer((v) => !v)}
            />
          </View>
        </View>
      )}

      {/* 3. Bottom-Right Floating Buttons: "+ Ekle" and "Bilgi Getir" / "Listele" underneath */}
      {!sheetOpen && !editLocationMode ? (
        <View style={styles.fabStack}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setActiveSheet('CAPTURE')}
            style={[styles.fab, { backgroundColor: colors.primary }]}
          >
            <MaterialIcons name="add" size={22} color={colors.onPrimary} />
            <Text style={[styles.fabText, { color: colors.onPrimary }]}>
              {draft.photos.length > 0 || draft.selectedChain.length > 0
                ? `Taslak (${draft.photos.length} Foto)`
                : 'Ekle'}
            </Text>
          </TouchableOpacity>

          {unifiedRecords.length === 0 ? (
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={isLoadingNearby}
              onPress={() => void refreshNearbyRecords(false)}
              style={[
                styles.fabSecondary,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.outline,
                  opacity: isLoadingNearby ? 0.7 : 1,
                },
              ]}
            >
              {isLoadingNearby ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialIcons name="cloud-download" size={20} color={colors.primary} />
              )}
              <Text style={[styles.fabSecondaryText, { color: colors.onSurface }]}>
                Konumundakileri Getir
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setActiveSheet('LIST')}
              style={[
                styles.fabSecondary,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.outline,
                },
              ]}
            >
              <MaterialIcons name="list-alt" size={20} color={colors.primary} />
              <Text style={[styles.fabSecondaryText, { color: colors.onSurface }]}>
                Listele ({unifiedRecords.length})
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : null}

      {/* 4. Active Floating Sheet (unified bottom sheet on both phone & tablet) */}
      {sheetOpen ? (
        <Animated.View
          style={[
            styles.phoneSheet,
            isWideLayout && styles.tabletBottomSheet,
            {
              height: keyboardHeight > 0 ? '92%' : `${Math.round(sheetHeightFraction * 100)}%`,
              backgroundColor: `${colors.surface}F7`,
              borderColor: `${colors.outline}88`,
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          {activeSheet === 'CAPTURE' ? renderCaptureSheet() : renderListSheet()}
        </Animated.View>
      ) : null}

      {/* Task Selector Modal (grouped by Task Type: İş Emri / Bilgi / ...) */}
      <Modal
        visible={taskModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setTaskModalVisible(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setTaskModalVisible(false)}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.outline,
                maxWidth: isWideLayout ? 520 : '100%',
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                Görev Türü Seçin
              </Text>
              <TouchableOpacity onPress={() => setTaskModalVisible(false)}>
                <MaterialIcons name="close" size={22} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
              {groupedTasks.map((group) => (
                <View key={group.code}>
                  <View
                    style={[
                      styles.taskGroupHeader,
                      { backgroundColor: colors.surfaceVariant },
                    ]}
                  >
                    <MaterialIcons
                      name={getTaskIconDef(group.iconCode, group.code).materialIcon as any}
                      size={16}
                      color={group.colorHex}
                    />
                    <Text style={[styles.taskGroupTitle, { color: colors.onSurface }]}>
                      {group.typeName}
                    </Text>
                  </View>
                  {group.items.map((t) => {
                    const selected = activeTask?.id === t.id;
                    return (
                      <TouchableOpacity
                        key={t.id}
                        style={[
                          styles.optionItem,
                          {
                            borderBottomColor: colors.outline,
                            backgroundColor: selected
                              ? `${colors.primaryContainer}66`
                              : 'transparent',
                          },
                        ]}
                        onPress={() => {
                          selectTask(t.id);
                          setShowTaskDesc(false);
                          setTaskModalVisible(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.optionName, { color: colors.onSurface }]}>
                            {t.name}
                          </Text>
                          {t.description ? (
                            <Text style={[styles.optionDesc, { color: colors.onSurfaceVariant }]}>
                              {t.description}
                            </Text>
                          ) : null}
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <PillBadge
                            label={`Min ${t.minPhotoCount} Foto`}
                            color={group.colorHex}
                          />
                          {selected ? (
                            <MaterialIcons name="check-circle" size={18} color={colors.primary} />
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Record Business Status Picker Modal (for permitted roles, e.g. ADMIN) */}
      <Modal
        visible={statusPickerRecord != null}
        transparent
        animationType="fade"
        onRequestClose={() => setStatusPickerRecord(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setStatusPickerRecord(null)}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.outline,
                maxWidth: isWideLayout ? 420 : '100%',
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
                Kayıt Durumu Seçin
              </Text>
              <TouchableOpacity onPress={() => setStatusPickerRecord(null)}>
                <MaterialIcons name="close" size={22} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
              {recordStatuses.map((st) => {
                const selected =
                  (statusPickerRecord?.recordStatus || 'ACIK').toUpperCase() ===
                  st.code.toUpperCase();
                return (
                  <TouchableOpacity
                    key={st.code}
                    style={[
                      styles.optionItem,
                      {
                        borderBottomColor: colors.outline,
                        backgroundColor: selected ? `${st.colorHex}1F` : 'transparent',
                      },
                    ]}
                    onPress={() => {
                      const target = statusPickerRecord;
                      setStatusPickerRecord(null);
                      if (target) {
                        void updateUnifiedRecordStatus(target, st.code);
                      }
                    }}
                  >
                    <View style={[styles.legendCircle, { backgroundColor: st.colorHex }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionName, { color: colors.onSurface }]}>
                        {st.name}
                      </Text>
                      <Text style={[styles.optionDesc, { color: colors.onSurfaceVariant }]}>
                        {st.code}
                        {!st.includeInMobileSync ? ' • Mobil listeden gizlenir' : ''}
                      </Text>
                    </View>
                    {selected ? (
                      <MaterialIcons name="check-circle" size={18} color={st.colorHex} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Fullscreen Photo Preview Lightbox */}
      <PhotoAnnotatorModal
        visible={annotatingPhoto != null}
        photoUri={annotatingPhoto?.uri ?? null}
        onCancel={() => setAnnotatingPhoto(null)}
        onSaved={(newUri, sizeBytes) => {
          if (annotatingPhoto) {
            updateDraftPhoto(annotatingPhoto.photoGuid, newUri, sizeBytes);
            showStatusMessage('Fotoğraf düzenlemesi kaydedildi.', 'success');
          }
          setAnnotatingPhoto(null);
        }}
      />

      <Modal
        visible={previewPhoto != null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewPhoto(null)}
      >
        <View style={styles.lightboxRoot}>
          <TouchableOpacity
            style={styles.lightboxClose}
            onPress={() => setPreviewPhoto(null)}
          >
            <MaterialIcons name="close" size={26} color="#fff" />
          </TouchableOpacity>
          {previewPhoto ? (
            <>
              <Image
                source={{ uri: previewPhoto.localUri }}
                style={styles.lightboxImg}
                resizeMode="contain"
              />
              <View style={styles.lightboxMeta}>
                <Text style={styles.lightboxTitle}>{previewPhoto.fileName}</Text>
                <Text style={styles.lightboxSub}>
                  {previewPhoto.latitude != null && previewPhoto.longitude != null
                    ? `${previewPhoto.latitude.toFixed(6)}, ${previewPhoto.longitude.toFixed(6)} • ±${
                        previewPhoto.accuracyMeters?.toFixed(1) ?? '?'
                      }m • ${previewPhoto.locationSource}`
                    : 'Konum bilgisi yok'}
                </Text>
              </View>
            </>
          ) : null}
        </View>
      </Modal>
    </View>
  );
};

const LayerToggleChip: React.FC<{
  color: string;
  label: string;
  active: boolean;
  onPress: () => void;
}> = ({ color, label, active, onPress }) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={[
        styles.legendItem,
        styles.layerChip,
        {
          backgroundColor: active ? `${color}22` : 'transparent',
          borderColor: active ? `${color}88` : `${colors.outline}66`,
          opacity: active ? 1 : 0.48,
        },
      ]}
    >
      <View
        style={[
          styles.legendCircle,
          { backgroundColor: active ? color : colors.onSurfaceVariant },
        ]}
      />
      <Text
        style={[
          styles.legendLabel,
          {
            color: active ? colors.onSurface : colors.onSurfaceVariant,
            textDecorationLine: active ? 'none' : 'line-through',
          },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, position: 'relative' },
  outsideDismissBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.14)',
  },
  topLeftStack: {
    position: 'absolute',
    top: 12,
    left: 12,
    maxWidth: '84%',
    gap: 6,
  },
  coordPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6,
    alignSelf: 'flex-start',
    elevation: 4,
  },
  coordPillText: {
    fontSize: 12,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  legendPill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 5,
    alignSelf: 'flex-start',
    elevation: 4,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  layerChip: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  legendCircle: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { fontSize: 10, fontWeight: '700' },
  editTopCard: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    elevation: 6,
  },
  editTitle: { fontSize: 13, fontWeight: '700' },
  editCoords: {
    fontSize: 11,
    marginTop: 2,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  confirmBtnText: { fontSize: 12, fontWeight: '700' },
  cancelEditBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  cancelEditText: { fontSize: 12, fontWeight: '600' },
  fabStack: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    alignItems: 'flex-end',
    gap: 10,
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
  },
  fabText: { fontSize: 15, fontWeight: '700' },
  fabSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 6,
  },
  fabSecondaryText: { fontSize: 13, fontWeight: '700' },
  phoneSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 14,
    overflow: 'hidden',
  },
  tabletBottomSheet: {
    left: '6%',
    right: '6%',
  },
  sheetHeader: {
    paddingTop: 8,
    paddingHorizontal: 16,
    paddingBottom: 6,
    alignItems: 'center',
  },
  dragHandle: { width: 38, height: 4, borderRadius: 2, marginBottom: 6 },
  sheetTitleRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sheetTitle: { fontSize: 16, fontWeight: '700' },
  sheetSub: { fontSize: 11, marginTop: 2 },
  sheetHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerTextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  headerTextBtnLabel: { fontSize: 12, fontWeight: '700' },
  headerIconBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSyncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
  },
  headerSyncPillText: { fontSize: 11, fontWeight: '700' },
  statusDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  statusDropdownText: { fontSize: 12.5, fontWeight: '700' },
  sheetScroll: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 24,
    gap: 12,
  },
  photoStrip: { gap: 10, alignItems: 'center' },
  photoCard: {
    width: 122,
    height: 138,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  photoThumb: { width: '100%', height: '100%' },
  primaryBadge: {
    position: 'absolute',
    top: 0,
    left: 0,
    backgroundColor: 'rgba(52,211,153,0.92)',
    borderBottomRightRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  primaryBadgeText: { color: '#052E16', fontSize: 9, fontWeight: '800' },
  removePhotoBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoFooterOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  photoAccText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  photoNameText: { color: 'rgba(255,255,255,0.75)', fontSize: 9 },
  addPhotoTile: {
    width: 106,
    height: 138,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addPhotoLabel: { fontSize: 12, fontWeight: '700' },
  dropdownRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dropdownTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  dropdownLabel: { fontSize: 11, fontWeight: '600' },
  dropdownValue: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  clearLvlBtn: {
    width: 42,
    height: 46,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  fieldLabel: { fontSize: 11, fontWeight: '600', marginBottom: 4 },
  notesInput: {
    borderRadius: 11,
    borderWidth: 1,
    padding: 10,
    minHeight: 112,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  amountBox: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
    gap: 4,
  },
  amountTitle: { fontSize: 11, fontWeight: '600' },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountTextInput: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 0,
  },
  costInput: {
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 14,
    fontWeight: '600',
  },
  footerButtons: { flexDirection: 'row', gap: 10 },
  // List sheet styles
  listToolbar: { paddingHorizontal: 14, gap: 8, paddingBottom: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 40,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 13 },
  syncRow: { flexDirection: 'row', gap: 8 },
  filterRow: { gap: 6, paddingVertical: 2 },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  filterChipText: { fontSize: 11, fontWeight: '700' },
  listContent: { paddingHorizontal: 14, paddingBottom: 24, gap: 10 },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, gap: 8 },
  emptyText: { fontSize: 13 },
  recordCard: { borderRadius: 12, padding: 9, gap: 6 },
  compactRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  compactThumbWrap: { width: 58, height: 58, borderRadius: 9, overflow: 'hidden', position: 'relative' },
  compactThumb: { width: '100%', height: '100%' },
  photoCountChip: {
    position: 'absolute',
    right: 3,
    bottom: 3,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  photoCountChipText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  compactThumbPlaceholder: {
    width: 58,
    height: 58,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  compactThumbCount: { fontSize: 10, fontWeight: '700' },
  compactInfo: { flex: 1, gap: 3 },
  compactHeaderLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  compactMetaLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  expandedBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    marginTop: 2,
    gap: 8,
  },
  expandedBlock: { gap: 3 },
  expandedFooter: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  inlineReadOnly: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  recordTitle: { fontSize: 13, fontWeight: '700' },
  recordSub: { fontSize: 11, marginTop: 2 },
  recordNotes: { fontSize: 13 },
  recordMeta: { fontSize: 11 },
  thumbRow: { gap: 8 },
  thumb: { width: 58, height: 58, borderRadius: 8 },
  detailThumb: { width: 84, height: 84, borderRadius: 10 },
  recordFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  recordActions: { flexDirection: 'row', gap: 6 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },
  smallBtnText: { fontSize: 11, fontWeight: '700' },
  // Detail sheet styles
  detailStatsRow: { flexDirection: 'row', gap: 8 },
  detailStatBox: { flex: 1, borderRadius: 10, borderWidth: 1, padding: 10, gap: 3 },
  detailStatLabel: { fontSize: 11, fontWeight: '600' },
  detailStatVal: { fontSize: 13, fontWeight: '700' },
  detailNoteBox: { borderRadius: 10, borderWidth: 1, padding: 10, gap: 4 },
  coordMono: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  readOnlyNote: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  // Modals
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalSheet: {
    width: '100%',
    maxHeight: '75%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionName: { fontSize: 14, fontWeight: '600' },
  optionDesc: { fontSize: 12, marginTop: 2 },
  taskSelectorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
  },
  taskNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  taskSelectorName: { fontSize: 18, fontWeight: '800' },
  taskInfoBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskDescBox: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  changeTaskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  changeTaskText: { fontSize: 12, fontWeight: '700' },
  taskGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  taskGroupTitle: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  dynRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 2,
  },
  dynLabel: { fontSize: 12, fontWeight: '600' },
  dynVal: { fontSize: 12, fontWeight: '700', flex: 1, textAlign: 'right' },
  lightboxRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 10,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxImg: { width: '94%', height: '72%' },
  lightboxMeta: {
    position: 'absolute',
    bottom: 36,
    left: 20,
    right: 20,
    alignItems: 'center',
    gap: 4,
  },
  lightboxTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  lightboxSub: { color: '#cbd5e1', fontSize: 12 },
});
