import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraCaptureModal } from './src/components/CameraCaptureModal';
import { AppProvider, NotificationSeverity, useApp } from './src/context/AppContext';
import { useResponsive } from './src/hooks/useResponsive';
import { FiberSpliceScreen } from './src/screens/FiberSpliceScreen';
import { FieldCaptureScreen } from './src/screens/FieldCaptureScreen';
import { LocationScreen } from './src/screens/LocationScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { NetworkScreen } from './src/screens/NetworkScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { telemetryManager } from './src/telemetry/telemetryManager';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from './src/theme/palettes';
import { SizThemeProvider, useTheme } from './src/theme/ThemeContext';

type AppTabId = 'CAPTURE' | 'FIBER' | 'GNSS' | 'NETWORK' | 'SETTINGS';

interface TabDef {
  id: AppTabId;
  titleTr: string;
  navLabelTr: string;
  icon: keyof typeof MaterialIcons.glyphMap;
}

const ALL_TABS: TabDef[] = [
  { id: 'CAPTURE', titleTr: 'Harita ve Kayıtlar', navLabelTr: 'Harita', icon: 'map' },
  { id: 'FIBER', titleTr: 'Fiber Ek & ODF Yönetimi', navLabelTr: 'Fiber', icon: 'cable' },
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
    isUpdateRequired,
    installedAppVersion,
    locationState,
    draft,
    savedRecords,
    currentUsername,
    userAccess,
    lastGoodBreadcrumb,
    activeProgressText,
    notifications,
    clearNotifications,
    showStatusMessage,
    addCapturedPhoto,
    requestLocationPermissionAndStart,
    syncPendingRecords,
    logout,
  } = useApp();

  const [selectedTab, setSelectedTab] = useState<AppTabId>('CAPTURE');
  const [cameraVisible, setCameraVisible] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [logoMenuOpen, setLogoMenuOpen] = useState(false);

  const ownPendingCount = useMemo(
    () =>
      savedRecords.filter(
        (r) =>
          r.syncStatus !== 'SYNCED' &&
          (r.createdBy || currentUsername).toUpperCase() === currentUsername.toUpperCase(),
      ).length,
    [savedRecords, currentUsername],
  );

  const handleLogoutPress = () => {
    setLogoMenuOpen(false);
    if (ownPendingCount > 0) {
      Alert.alert(
        'Bekleyen Kayıtlar Var',
        `Senkronizasyon bekleyen ${ownPendingCount} adet kaydınız bulunuyor. Çıkış yaparsanız, aynı kullanıcı (${currentUsername}) ile tekrar giriş yapana kadar bu kayıtların aktarımı durdurulacaktır. Yine de çıkış yapmak istiyor musunuz?`,
        [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Önce Aktar', onPress: () => void syncPendingRecords(true) },
          { text: 'Yine de Çıkış Yap', style: 'destructive', onPress: () => void logout() },
        ],
      );
      return;
    }
    void logout();
  };

  const visibleTabs = useMemo(
    () =>
      ALL_TABS.filter((t) => {
        if (!appConfig.showDebugTabs && (t.id === 'GNSS' || t.id === 'NETWORK')) return false;
        if (t.id === 'FIBER' && !userAccess.canAccessFiber) return false;
        return true;
      }),
    [appConfig.showDebugTabs, userAccess.canAccessFiber],
  );

  useEffect(() => {
    if (!appConfig.showDebugTabs && (selectedTab === 'GNSS' || selectedTab === 'NETWORK')) {
      setSelectedTab('CAPTURE');
    } else if (selectedTab === 'FIBER' && !userAccess.canAccessFiber) {
      setSelectedTab('CAPTURE');
    }
  }, [appConfig.showDebugTabs, userAccess.canAccessFiber, selectedTab]);

  useEffect(() => {
    telemetryManager.setCurrentScreen(selectedTab);
    void telemetryManager.logAnalytics({ eventName: 'screen_view', screenName: selectedTab });
  }, [selectedTab]);

  const severityColor = (sev: NotificationSeverity) => {
    switch (sev) {
      case 'success':
        return SIGNAL_GREEN;
      case 'warning':
        return SIGNAL_AMBER;
      case 'error':
        return SIGNAL_RED;
      default:
        return colors.primary;
    }
  };

  const latestNotif = notifications[0] ?? null;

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
      case 'FIBER':
        return <FiberSpliceScreen />;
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
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setLogoMenuOpen(true)}
          style={styles.brandRow}
        >
          <View style={[styles.logoFrame, { borderColor: colors.primary }]}>
            <Image
              source={require('./assets/siz-icon-dark.jpeg')}
              style={styles.logoImg}
              resizeMode="cover"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.onSurface }]} numberOfLines={1}>
              ROTA • {currentTabDef.titleTr}
            </Text>
            <Text style={[styles.headerSub, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
              {currentUsername} • {userAccess.orgUnitName}
            </Text>
          </View>
        </TouchableOpacity>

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

      {/* Persistent App Version Warning Banner (when installed version < APP_MIN_REQUIRED_VERSION) */}
      {isUpdateRequired ? (
        <View style={styles.updateBanner}>
          <MaterialIcons name="system-update" size={16} color="#78350F" />
          <Text style={styles.updateBannerText} numberOfLines={2}>
            Güncelleme gerekli (v{installedAppVersion} → v{appConfig.appMinRequiredVersion}):{' '}
            {appConfig.appUpdateMessage}
          </Text>
          {appConfig.appUpdateUrl?.trim() ? (
            <TouchableOpacity
              style={styles.updateBannerBtn}
              onPress={() => void Linking.openURL(appConfig.appUpdateUrl.trim())}
            >
              <Text style={styles.updateBannerBtnText}>Güncelle</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Persistent Notification & Progress Bar directly under Top App Bar (10-min history) */}
      <View
        style={[
          styles.notifBarWrapper,
          {
            backgroundColor: colors.surfaceVariant,
            borderBottomColor: colors.outline,
          },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setNotifOpen((v) => !v)}
          style={styles.notifBarRow}
        >
          {activeProgressText ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <View
              style={[
                styles.notifDot,
                {
                  backgroundColor: latestNotif
                    ? severityColor(latestNotif.severity)
                    : colors.onSurfaceVariant,
                },
              ]}
            />
          )}
          <Text
            style={[styles.notifBarText, { color: colors.onSurface }]}
            numberOfLines={1}
          >
            {activeProgressText
              ? activeProgressText
              : latestNotif
                ? latestNotif.message
                : 'Hazır • Son 10 dk bildirim yok'}
          </Text>
          <View style={styles.notifRight}>
            {notifications.length > 0 ? (
              <View style={[styles.notifCountBadge, { backgroundColor: `${colors.primary}22` }]}>
                <Text style={[styles.notifCountText, { color: colors.primary }]}>
                  {notifications.length}
                </Text>
              </View>
            ) : null}
            <MaterialIcons
              name={notifOpen ? 'expand-less' : 'expand-more'}
              size={18}
              color={colors.onSurfaceVariant}
            />
          </View>
        </TouchableOpacity>

        {notifOpen ? (
          <View
            style={[
              styles.notifHistoryBox,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.outline,
              },
            ]}
          >
            <View style={styles.notifHistoryHeader}>
              <Text style={[styles.notifHistoryTitle, { color: colors.onSurfaceVariant }]}>
                Bildirim Geçmişi (Son 10 dk)
              </Text>
              {notifications.length > 0 ? (
                <TouchableOpacity onPress={clearNotifications}>
                  <Text style={[styles.notifClearText, { color: colors.primary }]}>Temizle</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {notifications.length === 0 ? (
              <Text style={[styles.notifEmptyText, { color: colors.onSurfaceVariant }]}>
                Son 10 dakikada bildirim kaydı bulunmuyor.
              </Text>
            ) : (
              <ScrollView style={styles.notifHistoryScroll} nestedScrollEnabled>
                {notifications.map((n) => (
                  <View
                    key={n.id}
                    style={[styles.notifHistoryRow, { borderBottomColor: colors.outline }]}
                  >
                    <View
                      style={[
                        styles.notifDot,
                        { backgroundColor: severityColor(n.severity), marginTop: 4 },
                      ]}
                    />
                    <Text style={[styles.notifHistoryMsg, { color: colors.onSurface }]}>
                      {n.message}
                    </Text>
                    <Text style={[styles.notifHistoryTime, { color: colors.onSurfaceVariant }]}>
                      {new Date(n.timestampMillis).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        ) : null}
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

      {/* App Logo Account & Logout Menu */}
      <Modal
        visible={logoMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLogoMenuOpen(false)}
      >
        <Pressable style={styles.logoMenuBackdrop} onPress={() => setLogoMenuOpen(false)}>
          <Pressable
            style={[
              styles.logoMenuCard,
              {
                marginTop: insets.top + 56,
                backgroundColor: colors.surface,
                borderColor: colors.outline,
              },
            ]}
            onPress={() => {}}
          >
            <View style={styles.logoMenuHeader}>
              <View style={[styles.logoFrame, { borderColor: colors.primary }]}>
                <Image
                  source={require('./assets/siz-icon-dark.jpeg')}
                  style={styles.logoImg}
                  resizeMode="cover"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.logoMenuUser, { color: colors.onSurface }]}>
                  {currentUsername}
                </Text>
                <Text style={[styles.logoMenuMeta, { color: colors.onSurfaceVariant }]}>
                  {userAccess.roleName} • {userAccess.orgUnitName}
                </Text>
              </View>
            </View>
            {ownPendingCount > 0 ? (
              <Text style={[styles.logoMenuPending, { color: SIGNAL_AMBER }]}>
                Senkronizasyon bekleyen {ownPendingCount} kayıt var.
              </Text>
            ) : null}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleLogoutPress}
              style={[styles.logoLogoutBtn, { backgroundColor: `${SIGNAL_RED}1A`, borderColor: `${SIGNAL_RED}66` }]}
            >
              <MaterialIcons name="logout" size={18} color={SIGNAL_RED} />
              <Text style={[styles.logoLogoutText, { color: SIGNAL_RED }]}>
                Oturumu Kapat (Çıkış Yap)
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Blocking Force-Update Modal (only when APP_FORCE_UPDATE = true and version is outdated) */}
      <Modal visible={isUpdateRequired && appConfig.appForceUpdate} transparent animationType="fade">
        <View style={styles.forceUpdateBackdrop}>
          <View
            style={[
              styles.forceUpdateCard,
              { backgroundColor: colors.surface, borderColor: colors.outline },
            ]}
          >
            <MaterialIcons name="system-update" size={42} color={SIGNAL_AMBER} />
            <Text style={[styles.forceUpdateTitle, { color: colors.onSurface }]}>
              Zorunlu Uygulama Güncellemesi
            </Text>
            <Text style={[styles.forceUpdateMsg, { color: colors.onSurfaceVariant }]}>
              {appConfig.appUpdateMessage}
            </Text>
            <Text style={[styles.forceUpdateMeta, { color: colors.onSurface }]}>
              Yüklü: v{installedAppVersion} • Gerekli: v{appConfig.appMinRequiredVersion}
            </Text>
            {appConfig.appUpdateUrl?.trim() ? (
              <TouchableOpacity
                style={[styles.forceUpdateBtn, { backgroundColor: colors.primary }]}
                onPress={() => void Linking.openURL(appConfig.appUpdateUrl.trim())}
              >
                <Text style={[styles.forceUpdateBtnText, { color: colors.onPrimary }]}>
                  Şimdi Güncelle
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>

      <CameraCaptureModal
        visible={cameraVisible}
        locationState={locationState}
        fallbackBreadcrumb={appConfig.gpsCacheFallbackEnabled ? lastGoodBreadcrumb : null}
        cacheMaxAgeMinutes={appConfig.gpsCacheMaxAgeMinutes}
        cacheMaxDistanceMeters={appConfig.gpsCacheMaxDistanceMeters}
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
  const { appConfig, isLoggedIn, isHydrated } = useApp();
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
        {isHydrated ? (isLoggedIn ? <SizShell /> : <LoginScreen />) : null}
        {showSplash ? (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.splashOverlay,
              { opacity: fadeAnim, backgroundColor: '#0B1220' },
            ]}
          >
            <Image
              source={require('./assets/siz-splash.jpeg')}
              style={styles.splashImg}
              resizeMode="contain"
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
    fontSize: 15,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 10.5,
    marginTop: 1,
  },
  splashOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashImg: {
    width: '100%',
    height: '100%',
  },
  logoMenuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'flex-start',
    paddingHorizontal: 14,
  },
  logoMenuCard: {
    width: 280,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 10,
  },
  logoMenuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoMenuUser: {
    fontSize: 14,
    fontWeight: '800',
  },
  logoMenuMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  logoMenuPending: {
    fontSize: 11,
    fontWeight: '600',
  },
  logoLogoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  logoLogoutText: {
    fontSize: 13,
    fontWeight: '700',
  },
  updateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#FDE68A',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D97706',
  },
  updateBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#78350F',
  },
  updateBannerBtn: {
    backgroundColor: '#B45309',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
  },
  updateBannerBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  forceUpdateBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  forceUpdateCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 18,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  forceUpdateTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  forceUpdateMsg: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  forceUpdateMeta: { fontSize: 12, fontWeight: '700' },
  forceUpdateBtn: {
    marginTop: 6,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 11,
  },
  forceUpdateBtnText: { fontSize: 14, fontWeight: '700' },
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
  notifBarWrapper: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 40,
  },
  notifBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
    minHeight: 32,
  },
  notifDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  notifBarText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  notifRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  notifCountBadge: {
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  notifCountText: {
    fontSize: 10,
    fontWeight: '700',
  },
  notifHistoryBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxHeight: 200,
  },
  notifHistoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  notifHistoryTitle: {
    fontSize: 11,
    fontWeight: '700',
  },
  notifClearText: {
    fontSize: 11,
    fontWeight: '700',
  },
  notifEmptyText: {
    fontSize: 12,
    paddingVertical: 6,
  },
  notifHistoryScroll: {
    maxHeight: 155,
  },
  notifHistoryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  notifHistoryMsg: {
    flex: 1,
    fontSize: 12,
  },
  notifHistoryTime: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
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
