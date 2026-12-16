import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActionButton, PillBadge, SectionCard, TelemetryTile } from '../components/CommonUI';
import { useApp } from '../context/AppContext';
import { useResponsive } from '../hooks/useResponsive';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';

interface LocationScreenProps {
  onOpenCamera: () => void;
}

export const LocationScreen: React.FC<LocationScreenProps> = ({ onOpenCamera }) => {
  const { colors } = useTheme();
  const { isWideLayout, horizontalPadding } = useResponsive();
  const {
    locationState,
    appConfig,
    hasLocationPermission,
    toggleLocationTracking,
    requestLocationPermissionAndStart,
  } = useApp();

  const acc = locationState.horizontalAccuracyMeters;
  const accColor =
    acc == null
      ? SIGNAL_RED
      : acc <= appConfig.gpsRequiredAccuracyMeters
        ? SIGNAL_GREEN
        : SIGNAL_AMBER;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingHorizontal: horizontalPadding },
      ]}
    >
      <SectionCard
        title="GNSS Konum Takibi (Test)"
        subtitle={locationState.statusMessage}
        rightAction={
          <PillBadge
            label={locationState.isTracking ? 'AKTİF' : 'DURDU'}
            color={locationState.isTracking ? SIGNAL_GREEN : SIGNAL_AMBER}
          />
        }
      >
        <View style={styles.btnRow}>
          {hasLocationPermission ? (
            <ActionButton
              label={locationState.isTracking ? 'Takibi Durdur' : 'Takibi Başlat'}
              variant={locationState.isTracking ? 'outline' : 'primary'}
              onPress={toggleLocationTracking}
              style={{ flex: 1 }}
              icon={
                <MaterialIcons
                  name={locationState.isTracking ? 'pause' : 'play-arrow'}
                  size={18}
                  color={locationState.isTracking ? colors.primary : colors.onPrimary}
                />
              }
            />
          ) : (
            <ActionButton
              label="Konum İzni İste"
              onPress={() => void requestLocationPermissionAndStart()}
              style={{ flex: 1 }}
            />
          )}
          <ActionButton
            label="Fotoğraf Çek"
            variant="secondary"
            onPress={onOpenCamera}
            style={{ flex: 1 }}
            icon={<MaterialIcons name="photo-camera" size={18} color={colors.onPrimaryContainer} />}
          />
        </View>
      </SectionCard>

      <View style={isWideLayout ? styles.tabletGrid : styles.colGap}>
        <SectionCard title="Koordinat ve Doğruluk" style={isWideLayout ? { flex: 1 } : undefined}>
          <View style={styles.tileRow}>
            <TelemetryTile
              label="Enlem (Lat)"
              value={locationState.latitude != null ? locationState.latitude.toFixed(6) : '—'}
            />
            <TelemetryTile
              label="Boylam (Lon)"
              value={locationState.longitude != null ? locationState.longitude.toFixed(6) : '—'}
            />
          </View>
          <View style={styles.tileRow}>
            <TelemetryTile
              label="Yatay Doğruluk"
              value={acc != null ? `±${acc.toFixed(1)} m` : '—'}
              sublabel={`Hedef ≤${appConfig.gpsRequiredAccuracyMeters}m`}
              accentColor={accColor}
            />
            <TelemetryTile
              label="Dikey Doğruluk"
              value={
                locationState.verticalAccuracyMeters != null
                  ? `±${locationState.verticalAccuracyMeters.toFixed(1)} m`
                  : '—'
              }
            />
          </View>
          <View style={styles.tileRow}>
            <TelemetryTile
              label="Yükseklik"
              value={
                locationState.altitudeMeters != null
                  ? `${locationState.altitudeMeters.toFixed(1)} m`
                  : '—'
              }
            />
            <TelemetryTile
              label="Hız / Yön"
              value={
                locationState.speedMps != null
                  ? `${(locationState.speedMps * 3.6).toFixed(1)} km/s`
                  : '—'
              }
              sublabel={
                locationState.bearingDeg != null
                  ? `Yön: ${locationState.bearingDeg.toFixed(0)}°`
                  : undefined
              }
            />
          </View>
        </SectionCard>

        <SectionCard
          title="Uydu ve Takımyıldız Telemetrisi"
          subtitle={`Sağlayıcı: ${locationState.provider || '—'}`}
          style={isWideLayout ? { flex: 1 } : undefined}
        >
          <View style={styles.tileRow}>
            <TelemetryTile
              label="Kullanılan / Toplam Uydu"
              value={`${locationState.usedSatelliteCount} / ${locationState.totalSatelliteCount}`}
            />
            <TelemetryTile
              label="GPS / Ağ Servisi"
              value={`${locationState.gpsProviderEnabled ? 'Açık' : 'Kapalı'} / ${
                locationState.networkProviderEnabled ? 'Açık' : 'Kapalı'
              }`}
            />
          </View>

          {!locationState.supportsRawSatellites ? (
            <View
              style={[
                styles.platformNote,
                { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
              ]}
            >
              <MaterialIcons name="info-outline" size={18} color={colors.primary} />
              <Text style={[styles.platformNoteText, { color: colors.onSurfaceVariant }]}>
                {Platform.OS === 'ios'
                  ? 'iOS CoreLocation, ham uydu listesi (C/N0 ve takımyıldız dağılımı) verisini gizlilik kısıtlamaları nedeniyle uygulamalara açmaz. Yatay/dikey doğruluk ve canlı konum tam doğrulukla takip edilmektedir.'
                  : 'Ham uydu (GnssStatus C/N0) listesi için özel Android Expo Native Modülü etkinleştirilebilir. Canlı GPS koordinatları, doğruluk ve önbellek kurtarma aktif çalışmaktadır.'}
              </Text>
            </View>
          ) : null}
        </SectionCard>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingVertical: 12,
    paddingBottom: 28,
    gap: 12,
  },
  tabletGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  colGap: { gap: 12 },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tileRow: {
    flexDirection: 'row',
    gap: 8,
  },
  platformNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  platformNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
});
