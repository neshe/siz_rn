import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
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
  View,
} from 'react-native';
import { ActionButton, PillBadge } from '../components/CommonUI';
import { RecordsBasemap } from '../components/RecordsBasemap';
import { useApp } from '../context/AppContext';
import { useResponsive } from '../hooks/useResponsive';
import { evaluateNetworkQuality } from '../sync/networkQualityEvaluator';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';
import { FieldPhotoEntity, FieldRecordEntity } from '../types/field';

type ViewMode = 'LIST' | 'SPLIT' | 'MAP';

export const RecordsScreen: React.FC = () => {
  const { colors } = useTheme();
  const { isWideLayout, horizontalPadding } = useResponsive();
  const {
    savedRecords,
    networkState,
    appConfig,
    isBusy,
    syncPendingRecords,
    refreshFromOracleApi,
    deleteSavedRecord,
  } = useApp();

  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('SPLIT');
  const [selectedGuid, setSelectedGuid] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<FieldPhotoEntity | null>(null);

  const eligibility = useMemo(
    () => evaluateNetworkQuality(networkState, appConfig),
    [networkState, appConfig],
  );

  const pendingCount = useMemo(
    () => savedRecords.filter((r) => r.syncStatus !== 'SYNCED').length,
    [savedRecords],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return savedRecords;
    return savedRecords.filter((r) => {
      if (r.dropdownPathLabel.toLowerCase().includes(q)) return true;
      if (r.notes.toLowerCase().includes(q)) return true;
      if (r.recordGuid.toLowerCase().includes(q)) return true;
      if (r.syncStatus.toLowerCase().includes(q)) return true;
      if (r.photos.some((p) => p.fileName.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [query, savedRecords]);

  const confirmDelete = (record: FieldRecordEntity) => {
    Alert.alert(
      'Kaydı Sil',
      `"${record.dropdownPathLabel}" kaydı ve ${record.photos.length} fotoğrafı cihazdan${
        record.syncStatus === 'SYNCED' ? ' (ve Oracle sunucusundan)' : ''
      } silinsin mi?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Sil',
          style: 'destructive',
          onPress: () => void deleteSavedRecord(record),
        },
      ],
    );
  };

  const renderRecordCard = ({ item }: { item: FieldRecordEntity }) => {
    const isSelected = item.recordGuid === selectedGuid;
    const statusColor =
      item.syncStatus === 'SYNCED'
        ? SIGNAL_GREEN
        : item.syncStatus === 'FAILED'
          ? SIGNAL_RED
          : SIGNAL_AMBER;
    const statusLabel =
      item.syncStatus === 'SYNCED'
        ? 'Aktarıldı'
        : item.syncStatus === 'FAILED'
          ? 'Hata'
          : 'Bekliyor';

    return (
      <View
        style={[
          styles.recordCard,
          {
            backgroundColor: colors.surface,
            borderColor: isSelected ? colors.primary : colors.outline,
            borderWidth: isSelected ? 2 : 1,
          },
        ]}
      >
        <View style={styles.cardTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.onSurface }]} numberOfLines={2}>
              {item.dropdownPathLabel}
            </Text>
            <Text style={[styles.cardDate, { color: colors.onSurfaceVariant }]}>
              {new Date(item.capturedAtMillis).toLocaleString('tr-TR')} • Miktar: {item.amount}
              {item.estimatedCost != null
                ? ` • ${item.estimatedCost.toFixed(2)} ${item.currencyCode}`
                : ''}
            </Text>
          </View>
          <PillBadge label={statusLabel} color={statusColor} />
        </View>

        {item.notes ? (
          <Text style={[styles.cardNotes, { color: colors.onSurface }]}>{item.notes}</Text>
        ) : null}

        <Text style={[styles.cardCoords, { color: colors.onSurfaceVariant }]}>
          {item.latitude != null && item.longitude != null
            ? `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)} (${item.locationSource}${
                item.accuracyMeters != null ? ` ±${item.accuracyMeters.toFixed(1)}m` : ''
              })`
            : 'Konum bilgisi yok'}
        </Text>

        {item.recoveryLatitude != null && item.recoveryLongitude != null ? (
          <Text style={[styles.recoveryNote, { color: colors.primary }]}>
            Çıkış GPS: {item.recoveryLatitude.toFixed(5)}, {item.recoveryLongitude.toFixed(5)} (±
            {item.recoveryAccuracyMeters?.toFixed(0)}m)
          </Text>
        ) : null}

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
        ) : null}

        <View style={styles.cardFooter}>
          <TouchableOpacity
            style={[styles.smallBtn, { backgroundColor: colors.surfaceVariant }]}
            onPress={() => {
              setSelectedGuid(item.recordGuid);
              if (!isWideLayout && viewMode === 'LIST') setViewMode('SPLIT');
            }}
          >
            <MaterialIcons name="map" size={16} color={colors.primary} />
            <Text style={[styles.smallBtnText, { color: colors.primary }]}>Haritada Gör</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.smallBtn, { backgroundColor: colors.errorContainer }]}
            onPress={() => confirmDelete(item)}
          >
            <MaterialIcons name="delete-outline" size={16} color={colors.onErrorContainer} />
            <Text style={[styles.smallBtnText, { color: colors.onErrorContainer }]}>Sil</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const listPane = (
    <FlatList
      data={filtered}
      keyExtractor={(r) => r.recordGuid}
      renderItem={renderRecordCard}
      contentContainerStyle={styles.listContent}
      ListEmptyComponent={
        <View style={styles.emptyBox}>
          <MaterialIcons name="inbox" size={40} color={colors.onSurfaceVariant} />
          <Text style={[styles.emptyText, { color: colors.onSurfaceVariant }]}>
            {query ? 'Aramanızla eşleşen kayıt bulunamadı.' : 'Henüz saha kaydı yok.'}
          </Text>
        </View>
      }
    />
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top Toolbar */}
      <View style={[styles.toolbar, { paddingHorizontal: horizontalPadding }]}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.outline },
          ]}
        >
          <MaterialIcons name="search" size={20} color={colors.onSurfaceVariant} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Kategori, not, GUID veya dosya ara..."
            placeholderTextColor={colors.onSurfaceVariant}
            style={[styles.searchInput, { color: colors.onSurface }]}
          />
          {query.length > 0 ? (
            <TouchableOpacity onPress={() => setQuery('')}>
              <MaterialIcons name="close" size={18} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          <ActionButton
            label={`Aktar (${pendingCount})`}
            disabled={isBusy || pendingCount === 0}
            onPress={() => void syncPendingRecords(false)}
            style={{ flex: 1 }}
            icon={
              isBusy ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <MaterialIcons name="cloud-upload" size={16} color={colors.onPrimary} />
              )
            }
          />
          <ActionButton
            label="Tanımları Çek"
            variant="secondary"
            disabled={isBusy}
            onPress={() => void refreshFromOracleApi()}
            style={{ flex: 1 }}
            icon={<MaterialIcons name="sync" size={16} color={colors.onPrimaryContainer} />}
          />
          {pendingCount > 0 && !eligibility.isEligible ? (
            <ActionButton
              label="Zorla Aktar"
              variant="outline"
              disabled={isBusy}
              onPress={() => void syncPendingRecords(true)}
            />
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <PillBadge
            label={eligibility.reason}
            color={eligibility.isEligible ? SIGNAL_GREEN : SIGNAL_AMBER}
          />

          {!isWideLayout ? (
            <View style={[styles.segmented, { borderColor: colors.outline }]}>
              {(
                [
                  { id: 'LIST', label: 'Liste' },
                  { id: 'SPLIT', label: 'Harita+Liste' },
                  { id: 'MAP', label: 'Tam Harita' },
                ] as { id: ViewMode; label: string }[]
              ).map((m) => {
                const active = viewMode === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    style={[
                      styles.segBtn,
                      active && { backgroundColor: colors.primary },
                    ]}
                    onPress={() => setViewMode(m.id)}
                  >
                    <Text
                      style={[
                        styles.segText,
                        { color: active ? colors.onPrimary : colors.onSurfaceVariant },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
        </View>
      </View>

      {/* Main Content: Tablet = Persistent Side-by-Side Split; Phone = Selected ViewMode */}
      {isWideLayout ? (
        <View style={[styles.tabletBody, { paddingHorizontal: horizontalPadding }]}>
          <View style={{ flex: 1 }}>
            <RecordsBasemap
              tileUrlTemplate={appConfig.mapTileUrlTemplate}
              defaultCenterLat={appConfig.mapDefaultCenterLat}
              defaultCenterLon={appConfig.mapDefaultCenterLon}
              records={filtered}
              selectedRecordGuid={selectedGuid}
              onSelectRecord={setSelectedGuid}
            />
          </View>
          <View style={{ flex: 1 }}>{listPane}</View>
        </View>
      ) : (
        <View style={[styles.phoneBody, { paddingHorizontal: horizontalPadding }]}>
          {viewMode === 'MAP' ? (
            <RecordsBasemap
              tileUrlTemplate={appConfig.mapTileUrlTemplate}
              defaultCenterLat={appConfig.mapDefaultCenterLat}
              defaultCenterLon={appConfig.mapDefaultCenterLon}
              records={filtered}
              selectedRecordGuid={selectedGuid}
              onSelectRecord={setSelectedGuid}
            />
          ) : viewMode === 'SPLIT' ? (
            <>
              <RecordsBasemap
                tileUrlTemplate={appConfig.mapTileUrlTemplate}
                defaultCenterLat={appConfig.mapDefaultCenterLat}
                defaultCenterLon={appConfig.mapDefaultCenterLon}
                records={filtered}
                selectedRecordGuid={selectedGuid}
                onSelectRecord={setSelectedGuid}
                height={220}
              />
              <View style={{ flex: 1, marginTop: 10 }}>{listPane}</View>
            </>
          ) : (
            listPane
          )}
        </View>
      )}

      {/* Fullscreen Photo Preview Lightbox */}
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

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    paddingTop: 10,
    paddingBottom: 8,
    gap: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 42,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 9,
    borderWidth: 1,
    overflow: 'hidden',
  },
  segBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  segText: {
    fontSize: 11,
    fontWeight: '700',
  },
  tabletBody: {
    flex: 1,
    flexDirection: 'row',
    gap: 14,
    paddingBottom: 12,
  },
  phoneBody: {
    flex: 1,
    paddingBottom: 12,
  },
  listContent: {
    gap: 10,
    paddingBottom: 24,
  },
  recordCard: {
    borderRadius: 13,
    padding: 12,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  cardDate: {
    fontSize: 11,
    marginTop: 2,
  },
  cardNotes: {
    fontSize: 13,
  },
  cardCoords: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  recoveryNote: {
    fontSize: 11,
    fontWeight: '600',
  },
  thumbRow: {
    gap: 8,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 8,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 2,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
  },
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
  lightboxImg: {
    width: '94%',
    height: '72%',
  },
  lightboxMeta: {
    position: 'absolute',
    bottom: 36,
    left: 20,
    right: 20,
    alignItems: 'center',
    gap: 4,
  },
  lightboxTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  lightboxSub: {
    color: '#cbd5e1',
    fontSize: 12,
  },
});
