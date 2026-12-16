import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraCaptureModal } from './src/components/CameraCaptureModal';
import { StatusSnackbar } from './src/components/CommonUI';
import { AppProvider, useApp } from './src/context/AppContext';
import { useResponsive } from './src/hooks/useResponsive';
import { FieldCaptureScreen } from './src/screens/FieldCaptureScreen';
import { LocationScreen } from './src/screens/LocationScreen';
import { NetworkScreen } from './src/screens/NetworkScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { telemetryManager } from './src/telemetry/telemetryManager';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from './src/theme/palettes';
import { SizThemeProvider, useTheme } from './src/theme/ThemeContext';

type AppTabId = 'CAPTURE' | 'GNSS' | 'NETWORK' | 'SETTINGS';

interface TabDef {
  id: AppTabId;
  titleTr: string;
  navLabelTr: string;
  icon: keyof typeof MaterialIcons.glyphMap;
}

const ALL_TABS: TabDef[] = [
  { id: 'CAPTURE', titleTr: 'Harita ve Kayıtlar', navLabelTr: 'Harita', icon: 'map' },
  { id: 'GNSS', titleTr: 'GNSS Telemetri (Test)', navLabelTr: 'GNSS', icon: 'satellite-alt' },
  { id: 'NETWORK', titleTr: 'Ağ Kalitesi (Test)', navLabelTr: 'Ağ', icon: 'network-check' },
  { id: 'SETTINGS', titleTr: 'Ayarlar ve Giriş', navLabelTr: 'Ayarlar', icon: 'tune' },
];

const SizShell: React.FC = () => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { isWideLayout, isExtraWide } = useResponsive();
  const {
    appConfig,
    locationState,
    draft,
    lastGoodBreadcrumb,
    statusBanner,
    clearStatusBanner,
    showStatusMessage,
    addCapturedPhoto,
    requestLocationPermissionAndStart,
  } = useApp();

  const [selectedTab, setSelectedTab] = useState<AppTabId>('CAPTURE');
  const [cameraVisible, setCameraVisible] = useState(false);

  const visibleTabs = useMemo(
    () =>
      appConfig.showDebugTabs
        ? ALL_TABS
        : ALL_TABS.filter((t) => t.id !== 'GNSS' && t.id !== 'NETWORK'),
    [appConfig.showDebugTabs],
  );

  useEffect(() => {
    if (!appConfig.showDebugTabs && (selectedTab === 'GNSS' || selectedTab === 'NETWORK')) {
      setSelectedTab('CAPTURE');
    }
  }, [appConfig.showDebugTabs, selectedTab]);

  useEffect(() => {
    telemetryManager.setCurrentScreen(selectedTab);
    void telemetryManager.logAnalytics({ eventName: 'screen_view', screenName: selectedTab });
  }, [selectedTab]);

  useEffect(() => {
    if (!statusBanner) return;
    const timer = setTimeout(() => clearStatusBanner(), 4500);
    return () => clearTimeout(timer);
  }, [statusBanner, clearStatusBanner]);

  const currentTabDef = ALL_TABS.find((t) => t.id === selectedTab) ?? ALL_TABS[0];
  const liveAcc = locationState.horizontalAccuracyMeters;
  const gnssColor =
    liveAcc == null
      ? SIGNAL_RED
      : liveAcc <= appConfig.gpsRequiredAccuracyMeters
        ? SIGNAL_GREEN
        : SIGNAL_AMBER;

  const renderScreen = () => {
    switch (selectedTab) {
      case 'CAPTURE':
        return <FieldCaptureScreen onOpenCamera={() => setCameraVisible(true)} />;
      case 'GNSS':
        return <LocationScreen onOpenCamera={() => setCameraVisible(true)} />;
      case 'NETWORK':
        return <NetworkScreen />;
      case 'SETTINGS':
        return <SettingsScreen />;
    }
  };

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Top App Bar */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + 8,
            backgroundColor: colors.surface,
            borderBottomColor: colors.outline,
          },
        ]}
      >
        <View style={styles.brandRow}>
          <View style={[styles.logoFrame, { borderColor: colors.primary }]}>
            <Image
              source={require('./assets/siz-icon-dark.jpeg')}
              style={styles.logoImg}
              resizeMode="cover"
            />
          </View>
          <Text style={[styles.headerTitle, { color: colors.onSurface }]} numberOfLines={1}>
            SİZ • {currentTabDef.titleTr}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => {
            void requestLocationPermissionAndStart().then((ok) => {
              if (ok) {
                showStatusMessage(locationState.statusMessage || 'GNSS yenileniyor...');
              }
            });
          }}
          style={[
            styles.gnssPill,
            {
              backgroundColor: colors.surfaceVariant,
              borderColor: `${gnssColor}88`,
            },
          ]}
        >
          <View style={[styles.gnssDot, { backgroundColor: gnssColor }]} />
          <View>
            <Text style={[styles.gnssAccText, { color: colors.onSurface }]}>
              {liveAcc != null ? `±${liveAcc.toFixed(1)}m` : 'GPS Yok'}
            </Text>
            <Text style={[styles.gnssSatText, { color: colors.onSurfaceVariant }]}>
              {locationState.provider ? locationState.provider : 'Dokun: Yenile'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Body: Tablet = Left Navigation Rail + Content; Phone = Content + Bottom Nav Bar */}
      <View style={styles.bodyRow}>
        {isWideLayout ? (
          <View
            style={[
              styles.navRail,
              {
                width: isExtraWide ? 184 : 86,
                backgroundColor: colors.surface,
                borderRightColor: colors.outline,
                paddingBottom: insets.bottom + 12,
              },
            ]}
          >
            {visibleTabs.map((tab) => {
              const active = tab.id === selectedTab;
              return (
                <TouchableOpacity
                  key={tab.id}
                  activeOpacity={0.75}
                  onPress={() => setSelectedTab(tab.id)}
                  style={[
                    styles.railItem,
                    isExtraWide && styles.railItemWide,
                    active && { backgroundColor: colors.primaryContainer },
                  ]}
                >
                  <MaterialIcons
                    name={tab.icon}
                    size={22}
                    color={active ? colors.onPrimaryContainer : colors.onSurfaceVariant}
                  />
                  <Text
                    style={[
                      styles.railLabel,
                      {
                        color: active ? colors.onPrimaryContainer : colors.onSurfaceVariant,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {tab.navLabelTr}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        <View style={[styles.screenHost, isWideLayout && { paddingBottom: insets.bottom }]}>
          {renderScreen()}
          <StatusSnackbar message={statusBanner} onDismiss={clearStatusBanner} />
        </View>
      </View>

      {!isWideLayout ? (
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.outline,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          {visibleTabs.map((tab) => {
            const active = tab.id === selectedTab;
            return (
              <TouchableOpacity
                key={tab.id}
                activeOpacity={0.75}
                onPress={() => setSelectedTab(tab.id)}
                style={styles.bottomItem}
              >
                <View
                  style={[
                    styles.bottomIconPill,
                    active && { backgroundColor: colors.primaryContainer },
                  ]}
                >
                  <MaterialIcons
                    name={tab.icon}
                    size={21}
                    color={active ? colors.onPrimaryContainer : colors.onSurfaceVariant}
                  />
                </View>
                <Text
                  style={[
                    styles.bottomLabel,
                    { color: active ? colors.primary : colors.onSurfaceVariant },
                  ]}
                  numberOfLines={1}
                >
                  {tab.navLabelTr}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <CameraCaptureModal
        visible={cameraVisible}
        locationState={locationState}
        fallbackBreadcrumb={appConfig.gpsCacheFallbackEnabled ? lastGoodBreadcrumb : null}
        cacheMaxAgeMinutes={appConfig.gpsCacheMaxAgeMinutes}
        liveFreshnessSeconds={appConfig.gpsLiveFreshnessSeconds}
        recordGuid={draft.recordGuid}
        sequenceNo={draft.nextPhotoSequence}
        requiredAccuracyMeters={appConfig.gpsRequiredAccuracyMeters}
        blockOnPoorAccuracy={appConfig.gpsBlockOnPoorAccuracy}
        photoQualityLevel={appConfig.photoQualityLevel}
        onPhotoSaved={(photo) => {
          addCapturedPhoto(photo);
          setCameraVisible(false);
          showStatusMessage(`Fotoğraf çekildi: ${photo.displayName}`);
        }}
        onError={(err) => showStatusMessage(err)}
        onDismiss={() => setCameraVisible(false)}
      />
    </View>
  );
};

const RootWithThemeAndSplash: React.FC = () => {
  const { appConfig } = useApp();
  const [showSplash, setShowSplash] = useState(true);
  const fadeAnim = useState(() => new Animated.Value(1))[0];

  useEffect(() => {
    const timer = setTimeout(() => {
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 320,
        useNativeDriver: true,
      }).start(() => setShowSplash(false));
    }, 900);
    return () => clearTimeout(timer);
  }, [fadeAnim]);

  return (
    <SizThemeProvider themeMode={appConfig.themeMode} colorScheme={appConfig.colorScheme}>
      <View style={styles.root}>
        <SizShell />
        {showSplash ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { opacity: fadeAnim, backgroundColor: '#0B1220' }]}
          >
            <Image
              source={require('./assets/siz-splash.jpeg')}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
          </Animated.View>
        ) : null}
      </View>
    </SizThemeProvider>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <RootWithThemeAndSplash />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  logoFrame: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1.6,
    overflow: 'hidden',
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
  },
  gnssPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  gnssDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  gnssAccText: {
    fontSize: 11,
    fontWeight: '700',
  },
  gnssSatText: {
    fontSize: 10,
  },
  bodyRow: {
    flex: 1,
    flexDirection: 'row',
  },
  navRail: {
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingHorizontal: 8,
    gap: 6,
  },
  railItem: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    gap: 4,
  },
  railItemWide: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingHorizontal: 12,
    gap: 10,
  },
  railLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  screenHost: {
    flex: 1,
  },
  bottomBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  bottomItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  bottomIconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  bottomLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
});
