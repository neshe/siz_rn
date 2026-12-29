import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { getAppVersionLabel, getDeviceIdLabel, getOsVersionLabel } from '../api/infoTrackApiClient';
import { ActionButton, PillBadge, SectionCard } from '../components/CommonUI';
import { useApp } from '../context/AppContext';
import { useResponsive } from '../hooks/useResponsive';
import { SIGNAL_GREEN } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';
import {
  APP_COLOR_SCHEMES,
  BUILD_ENFORCES_AUTH,
  isAuthSessionValid,
  PHOTO_QUALITY_PRESETS,
  PhotoQualityLevelName,
  THEME_MODES,
} from '../types/field';

export const SettingsScreen: React.FC = () => {
  const { colors } = useTheme();
  const { isWideLayout, isTablet, width, height, horizontalPadding } = useResponsive();
  const {
    appConfig,
    userAccess,
    tasks,
    savedRecords,
    currentUsername,
    authSession,
    pendingOtp,
    isBusy,
    updateConfig,
    refreshFromOracleApi,
    syncPendingRecords,
    runPhotoRetentionCleanupNow,
    startLdapLogin,
    verifySmsOtp,
    logout,
    showStatusMessage,
  } = useApp();

  const [apiUrlInput, setApiUrlInput] = useState(appConfig.apiBaseUrl);
  const [testUserInput, setTestUserInput] = useState(appConfig.testUsername || 'TEST_USER');
  const [username, setUsername] = useState(authSession.username || '');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');

  useEffect(() => {
    setApiUrlInput(appConfig.apiBaseUrl);
  }, [appConfig.apiBaseUrl]);

  useEffect(() => {
    setTestUserInput(appConfig.testUsername || 'TEST_USER');
  }, [appConfig.testUsername]);

  const sessionValid = isAuthSessionValid(authSession);

  const ownPendingCount = savedRecords.filter(
    (r) =>
      r.syncStatus !== 'SYNCED' &&
      (r.createdBy || currentUsername).toUpperCase() === currentUsername.toUpperCase(),
  ).length;

  const confirmPendingBeforeUserLeave = (
    confirmBtnLabel: string,
    onProceed: () => void,
  ) => {
    if (ownPendingCount <= 0) {
      onProceed();
      return;
    }
    Alert.alert(
      'Bekleyen Kayıtlar Var',
      `Senkronizasyon bekleyen ${ownPendingCount} adet kaydınız bulunuyor. Çıkış yaparsanız, aynı kullanıcı (${currentUsername}) ile tekrar giriş yapana kadar bu kayıtların aktarımı durdurulacaktır. Yine de devam etmek istiyor musunuz?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Önce Aktar',
          onPress: () => void syncPendingRecords(true),
        },
        {
          text: confirmBtnLabel,
          style: 'destructive',
          onPress: onProceed,
        },
      ],
    );
  };

  const appearanceCard = (
    <SectionCard
      title="Görünüm ve Tema Ayarları"
      subtitle="Tema modu ve renk paleti cihazda saklanır"
    >
      <Text style={[styles.subLabel, { color: colors.onSurfaceVariant }]}>Tema Modu</Text>
      <View style={styles.chipRow}>
        {THEME_MODES.map((m) => {
          const selected = appConfig.themeMode === m.value;
          return (
            <TouchableOpacity
              key={m.value}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.primary : colors.surfaceVariant,
                  borderColor: selected ? colors.primary : colors.outline,
                },
              ]}
              onPress={() => updateConfig((prev) => ({ ...prev, themeMode: m.value }))}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: selected ? colors.onPrimary : colors.onSurface },
                ]}
              >
                {m.labelTr}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[styles.subLabel, { color: colors.onSurfaceVariant }]}>Renk Paleti</Text>
      <View style={styles.chipRow}>
        {APP_COLOR_SCHEMES.map((scheme) => {
          const selected = appConfig.colorScheme === scheme.value;
          return (
            <TouchableOpacity
              key={scheme.value}
              style={[
                styles.paletteChip,
                {
                  backgroundColor: selected ? colors.primaryContainer : colors.surfaceVariant,
                  borderColor: selected ? colors.primary : colors.outline,
                },
              ]}
              onPress={() => updateConfig((prev) => ({ ...prev, colorScheme: scheme.value }))}
            >
              <View style={[styles.colorDot, { backgroundColor: scheme.previewHex }]} />
              <Text style={[styles.chipText, { color: colors.onSurface }]}>{scheme.labelTr}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SectionCard>
  );

  const apiCard = (
    <SectionCard
      title="Oracle REST API (.NET 10)"
      subtitle={
        appConfig.lastBootstrapSyncMillis
          ? `Son senkronizasyon: ${new Date(appConfig.lastBootstrapSyncMillis).toLocaleString('tr-TR')}`
          : 'Henüz sunucudan ayar çekilmedi'
      }
    >
      <TextInput
        value={apiUrlInput}
        onChangeText={setApiUrlInput}
        placeholder="http://192.168.1.107:5000"
        placeholderTextColor={colors.onSurfaceVariant}
        autoCapitalize="none"
        autoCorrect={false}
        style={[
          styles.input,
          {
            backgroundColor: colors.surfaceVariant,
            borderColor: colors.outline,
            color: colors.onSurface,
          },
        ]}
      />
      <View style={styles.btnRow}>
        <ActionButton
          label="Adresi Kaydet"
          variant="outline"
          style={{ flex: 1 }}
          onPress={() => {
            updateConfig((prev) => ({ ...prev, apiBaseUrl: apiUrlInput.trim() }));
            showStatusMessage('API adresi kaydedildi.');
          }}
        />
        <ActionButton
          label="Ayarları Çek"
          disabled={isBusy}
          style={{ flex: 1 }}
          onPress={() => {
            updateConfig((prev) => ({ ...prev, apiBaseUrl: apiUrlInput.trim() }));
            void refreshFromOracleApi();
          }}
        />
      </View>
    </SectionCard>
  );

  const policiesCard = (
    <SectionCard
      title="Saha, GPS ve Senkronizasyon Politikaları"
      subtitle="Oracle IT_APP_CONFIG üzerinden yönetilir"
    >
      <View style={styles.policyList}>
        <PolicyRow label="Hedef GPS Doğruluğu" value={`≤ ${appConfig.gpsRequiredAccuracyMeters} m`} />
        <PolicyRow
          label="Yakın DB Kayıt Yarıçapı"
          value={`${appConfig.mapNearbyRadiusMeters} m (maks ${appConfig.mapNearbyMaxRecords})`}
        />
        <PolicyRow label="Fotoğraf Saklama Süresi" value={`${appConfig.photoRetentionDays} gün`} />
        <PolicyRow label="Minimum Ağ Türü" value={appConfig.syncMinNetworkType} />
        <PolicyRow
          label="Min. İndirme / Yükleme"
          value={`${appConfig.syncMinDownstreamKbps} / ${appConfig.syncMinUpstreamKbps} Kbps`}
        />
        <PolicyRow
          label="Kapalı Alan GPS Önbelleği"
          value={
            appConfig.gpsCacheFallbackEnabled
              ? `Açık (maks ${appConfig.gpsCacheMaxAgeMinutes} dk)`
              : 'Kapalı'
          }
        />
        <PolicyRow
          label="Çıkış GPS Kurtarma"
          value={
            appConfig.gpsRecoveryEnabled
              ? `Açık (${appConfig.gpsRecoveryWindowMinutes} dk pencere)`
              : 'Kapalı'
          }
        />
      </View>

      <Text style={[styles.subLabel, { color: colors.onSurfaceVariant }]}>Fotoğraf Kalitesi</Text>
      <View style={styles.chipRow}>
        {(Object.keys(PHOTO_QUALITY_PRESETS) as PhotoQualityLevelName[]).map((key) => {
          const preset = PHOTO_QUALITY_PRESETS[key];
          const selected = appConfig.photoQualityLevel === key;
          return (
            <TouchableOpacity
              key={key}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.primary : colors.surfaceVariant,
                  borderColor: selected ? colors.primary : colors.outline,
                },
              ]}
              onPress={() => updateConfig((prev) => ({ ...prev, photoQualityLevel: key }))}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: selected ? colors.onPrimary : colors.onSurface },
                ]}
              >
                {preset.labelTr}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: colors.onSurface }]}>
          Düşük GPS Doğruluğunda Çekimi Engelle
        </Text>
        <Switch
          value={appConfig.gpsBlockOnPoorAccuracy}
          onValueChange={(v) => updateConfig((prev) => ({ ...prev, gpsBlockOnPoorAccuracy: v }))}
        />
      </View>

      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: colors.onSurface }]}>
          GNSS & Ağ Test Sekmelerini Göster
        </Text>
        <Switch
          value={appConfig.showDebugTabs}
          onValueChange={(v) => updateConfig((prev) => ({ ...prev, showDebugTabs: v }))}
        />
      </View>

      <ActionButton
        label="Eski Fotoğrafları Şimdi Temizle"
        variant="secondary"
        onPress={() => void runPhotoRetentionCleanupNow()}
        icon={<MaterialIcons name="cleaning-services" size={16} color={colors.onPrimaryContainer} />}
      />
    </SectionCard>
  );

  const authCard = (
    <SectionCard
      title="Oturum ve Kimlik Doğrulama"
      subtitle={`Aktif Kullanıcı: ${currentUsername} • ${userAccess.roleName}`}
      rightAction={
        <PillBadge
          label={appConfig.authEnabled ? 'AD • PKCE' : 'TEST MODU'}
          color={SIGNAL_GREEN}
        />
      }
    >
      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.switchLabel, { color: colors.onSurface }]}>
            Kimlik Doğrulama Zorunlu (Active Directory • PKCE)
          </Text>
          {BUILD_ENFORCES_AUTH ? (
            <Text style={[styles.infoLine, { color: colors.onSurfaceVariant, marginTop: 2 }]}>
              Üretim derlemesinde zorunlu — kapatılamaz
            </Text>
          ) : null}
        </View>
        <Switch
          value={appConfig.authEnabled}
          disabled={BUILD_ENFORCES_AUTH}
          onValueChange={(v) => updateConfig((prev) => ({ ...prev, authEnabled: v }))}
        />
      </View>

      <View style={{ gap: 6 }}>
        <Text style={[styles.infoLine, { color: colors.onSurface }]}>
          Kullanıcı: {currentUsername}
        </Text>
        <Text style={[styles.infoLine, { color: colors.onSurfaceVariant }]}>
          Konum Kapsamı: {userAccess.orgUnitName} ({userAccess.orgUnitScopeType})
        </Text>
        {sessionValid && authSession.expiresAtMillis ? (
          <Text style={[styles.infoLine, { color: colors.onSurfaceVariant }]}>
            Oturum Bitiş: {new Date(authSession.expiresAtMillis).toLocaleString('tr-TR')}
          </Text>
        ) : null}
        <ActionButton
          label="Oturumu Kapat (Kullanıcı Değiştir)"
          variant="danger"
          onPress={() =>
            confirmPendingBeforeUserLeave('Yine de Çıkış Yap', () => void logout())
          }
        />
      </View>
    </SectionCard>
  );

  const aboutCard = (
    <SectionCard title="Uygulama Bilgisi">
      <PolicyRow label="Uygulama" value="ROTA (React Native)" />
      <PolicyRow label="Rol / Yetki" value={`${userAccess.roleName} (${userAccess.roleCode})`} />
      <PolicyRow
        label="Konum Kapsamı"
        value={`${userAccess.orgUnitName} (${userAccess.orgUnitScopeType})`}
      />
      <PolicyRow label="Atanan Görev Sayısı" value={`${tasks.length} görev`} />
      <PolicyRow label="Sürüm" value={getAppVersionLabel()} />
      <PolicyRow label="Platform / OS" value={`${Platform.OS.toUpperCase()} • ${getOsVersionLabel()}`} />
      <PolicyRow label="Cihaz" value={getDeviceIdLabel()} />
      <PolicyRow
        label="Ekran Düzeni"
        value={`${isTablet ? 'Tablet' : 'Telefon'} (${Math.round(width)}×${Math.round(height)})`}
      />
    </SectionCard>
  );

  const isAdminUser = (userAccess.roleCode || '').toUpperCase() === 'ADMIN';
  const showAdminSections = !appConfig.authEnabled || isAdminUser;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: horizontalPadding },
        ]}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Pressable onPress={() => Keyboard.dismiss()}>
          {isWideLayout ? (
            <View style={styles.tabletColumns}>
              <View style={styles.col}>
                {appearanceCard}
                {showAdminSections ? apiCard : null}
                {showAdminSections ? aboutCard : null}
              </View>
              <View style={styles.col}>
                {showAdminSections ? policiesCard : aboutCard}
                {showAdminSections ? authCard : null}
              </View>
            </View>
          ) : (
            <View style={styles.col}>
              {appearanceCard}
              {showAdminSections ? apiCard : null}
              {showAdminSections ? policiesCard : null}
              {showAdminSections ? authCard : null}
              {aboutCard}
            </View>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const PolicyRow: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.policyRow}>
      <Text style={[styles.policyLabel, { color: colors.onSurfaceVariant }]}>{label}</Text>
      <Text style={[styles.policyValue, { color: colors.onSurface }]}>{value}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingVertical: 12,
    paddingBottom: 32,
  },
  tabletColumns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  col: {
    flex: 1,
    gap: 12,
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  paletteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  colorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  policyList: {
    gap: 6,
  },
  policyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  policyLabel: {
    fontSize: 12,
  },
  policyValue: {
    fontSize: 12,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  infoLine: {
    fontSize: 13,
    fontWeight: '500',
  },
});
