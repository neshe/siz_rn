import { MaterialIcons } from '@expo/vector-icons';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { saveGeoTaggedPhoto } from '../services/geoPhotoService';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED, SKY_ACCENT } from '../theme/palettes';
import {
  GeoPhotoRecord,
  GpsBreadcrumb,
  LocationSource,
  PhotoQualityLevelName,
} from '../types/field';
import { LocationUiState } from '../types/location';

interface CameraCaptureModalProps {
  visible: boolean;
  locationState: LocationUiState;
  fallbackBreadcrumb: GpsBreadcrumb | null;
  cacheMaxAgeMinutes: number;
  cacheMaxDistanceMeters?: number;
  liveFreshnessSeconds: number;
  recordGuid: string;
  sequenceNo: number;
  requiredAccuracyMeters: number;
  blockOnPoorAccuracy: boolean;
  photoQualityLevel: PhotoQualityLevelName;
  onPhotoSaved: (photo: GeoPhotoRecord) => void;
  onError: (message: string) => void;
  onDismiss: () => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  visible,
  locationState,
  fallbackBreadcrumb,
  cacheMaxAgeMinutes,
  cacheMaxDistanceMeters = 150,
  liveFreshnessSeconds,
  recordGuid,
  sequenceNo,
  requiredAccuracyMeters,
  blockOnPoorAccuracy,
  photoQualityLevel,
  onPhotoSaved,
  onError,
  onDismiss,
}) => {
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [torch, setTorch] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const resolvedFix = useMemo(() => {
    const now = Date.now();
    const liveLat = locationState.latitude;
    const liveLon = locationState.longitude;
    const liveAcc = locationState.horizontalAccuracyMeters;
    const liveAgeSec =
      locationState.lastFixTimeMillis != null
        ? Math.max(0, Math.round((now - locationState.lastFixTimeMillis) / 1000))
        : null;

    const liveIsFresh = liveAgeSec != null && liveAgeSec <= liveFreshnessSeconds;
    const liveIsGood =
      liveLat != null &&
      liveLon != null &&
      liveIsFresh &&
      liveAcc != null &&
      liveAcc <= requiredAccuracyMeters;

    if (liveIsGood) {
      return {
        latitude: liveLat,
        longitude: liveLon,
        altitudeMeters: locationState.altitudeMeters,
        accuracyMeters: liveAcc,
        provider: locationState.provider,
        source: 'LIVE_GPS' as LocationSource,
        ageSeconds: liveAgeSec ?? 0,
        badgeText: `CANLI • ±${liveAcc!.toFixed(1)}m`,
        badgeColor: SIGNAL_GREEN,
        isPoor: false,
      };
    }

    if (fallbackBreadcrumb) {
      const crumbAgeSec = Math.max(
        0,
        Math.round((now - fallbackBreadcrumb.capturedAtMillis) / 1000),
      );
      // Distance sanity guard: never fall back to an old breadcrumb if a fresh live fix exists far away
      let withinAllowedDistance = true;
      if (liveLat != null && liveLon != null && liveIsFresh) {
        const R = 6371000;
        const dLat = ((fallbackBreadcrumb.latitude - liveLat) * Math.PI) / 180;
        const dLon = ((fallbackBreadcrumb.longitude - liveLon) * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos((liveLat * Math.PI) / 180) *
            Math.cos((fallbackBreadcrumb.latitude * Math.PI) / 180) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
        const distMeters = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const maxDist = Math.max((liveAcc ?? 0) * 2, Math.max(20, cacheMaxDistanceMeters));
        withinAllowedDistance = distMeters <= maxDist;
      }
      if (withinAllowedDistance && crumbAgeSec <= cacheMaxAgeMinutes * 60) {
        return {
          latitude: fallbackBreadcrumb.latitude,
          longitude: fallbackBreadcrumb.longitude,
          altitudeMeters: fallbackBreadcrumb.altitudeMeters,
          accuracyMeters: fallbackBreadcrumb.accuracyMeters,
          provider: fallbackBreadcrumb.provider || 'CACHED',
          source: 'CACHED_LAST_GOOD' as LocationSource,
          ageSeconds: crumbAgeSec,
          badgeText: `ÖNBELLEK GPS • ±${fallbackBreadcrumb.accuracyMeters.toFixed(1)}m (${Math.round(crumbAgeSec / 60)}dk)`,
          badgeColor: SKY_ACCENT,
          isPoor: false,
        };
      }
    }

    if (liveLat != null && liveLon != null) {
      return {
        latitude: liveLat,
        longitude: liveLon,
        altitudeMeters: locationState.altitudeMeters,
        accuracyMeters: liveAcc,
        provider: locationState.provider,
        source: 'LIVE_GPS' as LocationSource,
        ageSeconds: liveAgeSec ?? 0,
        badgeText:
          liveAcc != null
            ? `DÜŞÜK DOĞRULUK • ±${liveAcc.toFixed(1)}m`
            : 'KONUM DOĞRULUĞU BİLİNMİYOR',
        badgeColor: SIGNAL_AMBER,
        isPoor: true,
      };
    }

    return {
      latitude: null,
      longitude: null,
      altitudeMeters: null,
      accuracyMeters: null,
      provider: null,
      source: 'NONE' as LocationSource,
      ageSeconds: null,
      badgeText: 'GPS YOK (Çevrimdışı)',
      badgeColor: SIGNAL_RED,
      isPoor: true,
    };
  }, [
    locationState,
    fallbackBreadcrumb,
    cacheMaxAgeMinutes,
    cacheMaxDistanceMeters,
    liveFreshnessSeconds,
    requiredAccuracyMeters,
  ]);

  const shutterBlocked = blockOnPoorAccuracy && resolvedFix.isPoor;

  const handleCapture = async () => {
    if (!cameraRef.current || capturing || shutterBlocked) return;
    setCapturing(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({
        quality: 0.95,
        skipProcessing: false,
        shutterSound: false,
      });
      if (!pic?.uri) {
        throw new Error('Kamera görüntüsü alınamadı');
      }
      const saved = await saveGeoTaggedPhoto({
        sourceUri: pic.uri,
        width: pic.width,
        height: pic.height,
        recordGuid,
        sequenceNo,
        latitude: resolvedFix.latitude,
        longitude: resolvedFix.longitude,
        altitudeMeters: resolvedFix.altitudeMeters,
        accuracyMeters: resolvedFix.accuracyMeters,
        provider: resolvedFix.provider,
        locationSource: resolvedFix.source,
        locationFixAgeSeconds: resolvedFix.ageSeconds,
        photoQualityLevel,
      });
      onPhotoSaved(saved);
    } catch (err: any) {
      onError(`Fotoğraf çekilemedi: ${err?.message ?? 'Bilinmeyen hata'}`);
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onDismiss} statusBarTranslucent>
      <View style={styles.root}>
        {!permission?.granted ? (
          <View style={styles.permBox}>
            <MaterialIcons name="photo-camera" size={48} color="#fff" />
            <Text style={styles.permTitle}>Kamera İzni Gerekli</Text>
            <Text style={styles.permDesc}>
              Saha fotoğrafı çekebilmek için kamera erişimine izin verin.
            </Text>
            <TouchableOpacity style={styles.permBtn} onPress={() => void requestPermission()}>
              <Text style={styles.permBtnText}>İzin Ver</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={onDismiss}>
              <Text style={styles.cancelBtnText}>Vazgeç</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing={facing}
              enableTorch={torch}
              mute={true}
            />

            {/* Top HUD */}
            <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
              <TouchableOpacity style={styles.iconCircle} onPress={onDismiss}>
                <MaterialIcons name="close" size={24} color="#fff" />
              </TouchableOpacity>

              <View
                style={[
                  styles.gpsBadge,
                  { borderColor: resolvedFix.badgeColor, backgroundColor: 'rgba(11,18,32,0.82)' },
                ]}
              >
                <View style={[styles.dot, { backgroundColor: resolvedFix.badgeColor }]} />
                <Text style={styles.gpsBadgeText} numberOfLines={1}>
                  {resolvedFix.badgeText}
                </Text>
              </View>

              <View style={styles.topRightRow}>
                <TouchableOpacity
                  style={styles.iconCircle}
                  onPress={() => setTorch((t) => !t)}
                >
                  <MaterialIcons name={torch ? 'flash-on' : 'flash-off'} size={22} color="#fff" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.iconCircle}
                  onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
                >
                  <MaterialIcons name="flip-camera-ios" size={22} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>

            {/* Coordinates + Warning Footer */}
            <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 20 }]}>
              <View style={styles.coordBox}>
                <Text style={styles.coordText}>
                  {resolvedFix.latitude != null && resolvedFix.longitude != null
                    ? `${resolvedFix.latitude.toFixed(6)}, ${resolvedFix.longitude.toFixed(6)}`
                    : 'Koordinat bekleniyor...'}
                </Text>
                <Text style={styles.metaText}>
                  Foto #{sequenceNo} • Hedef: ≤{requiredAccuracyMeters.toFixed(0)}m
                </Text>
              </View>

              {shutterBlocked ? (
                <View style={styles.blockedBanner}>
                  <MaterialIcons name="warning" size={18} color={SIGNAL_RED} />
                  <Text style={styles.blockedText}>
                    Doğruluk hedefi (≤{requiredAccuracyMeters}m) sağlanmadan çekim engellendi.
                  </Text>
                </View>
              ) : null}

              <TouchableOpacity
                activeOpacity={0.75}
                disabled={capturing || shutterBlocked}
                onPress={() => void handleCapture()}
                style={[
                  styles.shutterOuter,
                  (capturing || shutterBlocked) && { opacity: 0.45 },
                ]}
              >
                <View style={styles.shutterInner}>
                  {capturing ? <ActivityIndicator color="#0B1220" /> : null}
                </View>
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  permBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  permTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  permDesc: {
    color: '#cbd5e1',
    textAlign: 'center',
    fontSize: 14,
  },
  permBtn: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 8,
  },
  permBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  cancelBtn: {
    padding: 10,
  },
  cancelBtnText: {
    color: '#94a3b8',
    fontSize: 14,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    gap: 8,
  },
  topRightRow: {
    flexDirection: 'row',
    gap: 8,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(11,18,32,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsBadge: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1.2,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  gpsBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  coordBox: {
    alignItems: 'center',
  },
  coordText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  metaText: {
    color: '#cbd5e1',
    fontSize: 11,
    marginTop: 2,
  },
  blockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(127,29,29,0.85)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  blockedText: {
    color: '#fecaca',
    fontSize: 12,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
