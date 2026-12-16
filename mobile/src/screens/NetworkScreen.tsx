import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { PillBadge, SectionCard, SignalBars, TelemetryTile } from '../components/CommonUI';
import { useApp } from '../context/AppContext';
import { useResponsive } from '../hooks/useResponsive';
import { evaluateNetworkQuality } from '../sync/networkQualityEvaluator';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED, SKY_ACCENT } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';
import { CONNECTION_TRANSPORT_LABELS } from '../types/network';

export const NetworkScreen: React.FC = () => {
  const { colors } = useTheme();
  const { isWideLayout, horizontalPadding } = useResponsive();
  const { networkState, appConfig } = useApp();

  const eligibility = useMemo(
    () => evaluateNetworkQuality(networkState, appConfig),
    [networkState, appConfig],
  );

  const signalBars =
    networkState.transport === 'WIFI'
      ? networkState.wifiSignalLevel
      : networkState.transport === 'CELLULAR'
        ? networkState.cellularLevel
        : networkState.isConnected
          ? 4
          : 0;

  const maxSpeed = useMemo(() => {
    const vals = networkState.speedHistory.map((s) => Math.max(s.rxKbps, s.txKbps));
    return Math.max(1000, ...vals);
  }, [networkState.speedHistory]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingHorizontal: horizontalPadding },
      ]}
    >
      <SectionCard
        title="Ağ Durumu ve Senkronizasyon Uygunluğu"
        subtitle={networkState.transportDetails}
        rightAction={<SignalBars level={signalBars} />}
      >
        <View style={styles.badgeRow}>
          <PillBadge
            label={networkState.isConnected ? 'BAĞLI' : 'ÇEVRİMDIŞI'}
            color={networkState.isConnected ? SIGNAL_GREEN : SIGNAL_RED}
          />
          <PillBadge
            label={networkState.isValidated ? 'Doğrulanmış İnternet' : 'Doğrulanmadı'}
            color={networkState.isValidated ? SIGNAL_GREEN : SIGNAL_AMBER}
          />
          <PillBadge
            label={networkState.isMetered ? 'Ölçülü Bağlantı' : 'Ölçüsüz'}
            color={networkState.isMetered ? SIGNAL_AMBER : SKY_ACCENT}
          />
        </View>
        <PillBadge
          label={eligibility.reason}
          color={eligibility.isEligible ? SIGNAL_GREEN : SIGNAL_AMBER}
        />
      </SectionCard>

      <View style={isWideLayout ? styles.tabletGrid : styles.colGap}>
        <SectionCard title="Bağlantı ve Sinyal Detayları" style={isWideLayout ? { flex: 1 } : undefined}>
          <View style={styles.tileRow}>
            <TelemetryTile
              label="Taşıyıcı"
              value={CONNECTION_TRANSPORT_LABELS[networkState.transport]}
              sublabel={networkState.cellularQualityLabel}
            />
            <TelemetryTile
              label="Hücresel / Operatör"
              value={networkState.cellularNetworkType}
              sublabel={networkState.carrierName}
            />
          </View>
          <View style={styles.tileRow}>
            <TelemetryTile
              label="İndirme Kapasitesi"
              value={`${networkState.downstreamBandwidthKbps} Kbps`}
              sublabel={`Min: ${appConfig.syncMinDownstreamKbps} Kbps`}
            />
            <TelemetryTile
              label="Yükleme Kapasitesi"
              value={`${networkState.upstreamBandwidthKbps} Kbps`}
              sublabel={`Min: ${appConfig.syncMinUpstreamKbps} Kbps`}
            />
          </View>
          <View style={styles.tileRow}>
            <TelemetryTile
              label="Wi-Fi RSSI"
              value={networkState.wifiRssiDbm != null ? `${networkState.wifiRssiDbm} dBm` : '—'}
              sublabel={
                networkState.wifiFrequencyMhz != null
                  ? `${networkState.wifiFrequencyMhz} MHz`
                  : undefined
              }
            />
            <TelemetryTile
              label="Wi-Fi Bağlantı Hızı"
              value={
                networkState.wifiLinkSpeedMbps != null
                  ? `${networkState.wifiLinkSpeedMbps} Mbps`
                  : '—'
              }
            />
          </View>
        </SectionCard>

        <SectionCard
          title="Canlı Kapasite Geçmişi (RX / TX)"
          subtitle={`Son ${networkState.speedHistory.length} örnek`}
          style={isWideLayout ? { flex: 1 } : undefined}
        >
          <View
            style={[
              styles.chartBox,
              { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
            ]}
          >
            {networkState.speedHistory.length === 0 ? (
              <Text style={{ color: colors.onSurfaceVariant, fontSize: 12 }}>
                Örnek bekleniyor...
              </Text>
            ) : (
              <View style={styles.barsContainer}>
                {networkState.speedHistory.map((sample, idx) => {
                  const rxPct = Math.max(4, Math.min(100, (sample.rxKbps / maxSpeed) * 100));
                  const txPct = Math.max(4, Math.min(100, (sample.txKbps / maxSpeed) * 100));
                  return (
                    <View key={idx} style={styles.barPair}>
                      <View
                        style={[
                          styles.bar,
                          { height: `${rxPct}%`, backgroundColor: SIGNAL_GREEN },
                        ]}
                      />
                      <View
                        style={[
                          styles.bar,
                          { height: `${txPct}%`, backgroundColor: SKY_ACCENT },
                        ]}
                      />
                    </View>
                  );
                })}
              </View>
            )}
          </View>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: SIGNAL_GREEN }]} />
              <Text style={[styles.legendText, { color: colors.onSurfaceVariant }]}>
                RX: {Math.round(networkState.instantRxKbps)} Kbps
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: SKY_ACCENT }]} />
              <Text style={[styles.legendText, { color: colors.onSurfaceVariant }]}>
                TX: {Math.round(networkState.instantTxKbps)} Kbps
              </Text>
            </View>
          </View>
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
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tileRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chartBox: {
    height: 150,
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    justifyContent: 'center',
  },
  barsContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 2,
  },
  barPair: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 1,
  },
  bar: {
    flex: 1,
    borderRadius: 2,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 16,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
