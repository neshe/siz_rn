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

      {!sessionValid ? (
        <View style={{ gap: 6, marginTop: 6 }}>
          <Text style={[styles.subLabel, { color: colors.onSurfaceVariant }]}>
            Test Kullanıcısı (Girişsiz Rol & Yetki Testi)
          </Text>
          <TextInput
            value={testUserInput}
            onChangeText={setTestUserInput}
            placeholder="TEST_USER veya ahmet.yilmaz"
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
          <ActionButton
            label="Kullanıcıyı Uygula ve Yetkileri Çek"
            variant="secondary"
            disabled={isBusy || !testUserInput.trim()}
            onPress={() => {
              const nextUser = testUserInput.trim();
              const applyUser = () => {
                updateConfig((prev) => ({
                  ...prev,
                  apiBaseUrl: apiUrlInput.trim(),
                  testUsername: nextUser,
                }));
                void refreshFromOracleApi();
              };
              if (nextUser.toUpperCase() !== currentUsername.toUpperCase()) {
                confirmPendingBeforeUserLeave('Yine de Değiştir', applyUser);
              } else {
                applyUser();
              }
            }}
          />
        </View>
      ) : null}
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
      title="LDAP + SMS Doğrulama"
      subtitle={`Oturum geçerlilik süresi: ${appConfig.authSessionValidityHours} saat`}
      rightAction={
        sessionValid ? <PillBadge label="OTURUM AÇIK" color={SIGNAL_GREEN} /> : undefined
      }
    >
      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: colors.onSurface }]}>
          Kimlik Doğrulama Zorunlu
        </Text>
        <Switch
          value={appConfig.authEnabled}
          onValueChange={(v) => updateConfig((prev) => ({ ...prev, authEnabled: v }))}
        />
      </View>

      {sessionValid ? (
        <View style={{ gap: 8 }}>
          <Text style={[styles.infoLine, { color: colors.onSurface }]}>
            Kullanıcı: {authSession.username}
          </Text>
          {authSession.expiresAtMillis ? (
            <Text style={[styles.infoLine, { color: colors.onSurfaceVariant }]}>
              Bitiş: {new Date(authSession.expiresAtMillis).toLocaleString('tr-TR')}
            </Text>
          ) : null}
          <ActionButton
            label="Oturumu Kapat"
            variant="danger"
            onPress={() =>
              confirmPendingBeforeUserLeave('Yine de Çıkış Yap', () => void logout())
            }
          />
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <TextInput
            value={username}
            onChangeText={setUsername}
            placeholder="LDAP Kullanıcı Adı"
            placeholderTextColor={colors.onSurfaceVariant}
            autoCapitalize="none"
            style={[
              styles.input,
              {
                backgroundColor: colors.surfaceVariant,
                borderColor: colors.outline,
                color: colors.onSurface,
              },
            ]}
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Şifre"
            placeholderTextColor={colors.onSurfaceVariant}
            secureTextEntry
            style={[
              styles.input,
              {
                backgroundColor: colors.surfaceVariant,
                borderColor: colors.outline,
                color: colors.onSurface,
              },
            ]}
          />
          <ActionButton
            label="1. Adım: LDAP Giriş & SMS Gönder"
            disabled={isBusy || !username.trim() || !password}
            onPress={() => void startLdapLogin(username.trim(), password)}
          />

          {pendingOtp ? (
            <View style={{ gap: 8, marginTop: 6 }}>
              <Text style={[styles.infoLine, { color: colors.primary }]}>
                {pendingOtp.maskedPhone} numarasına kod gönderildi
                {pendingOtp.debugOtpCode ? ` (Test: ${pendingOtp.debugOtpCode})` : ''}
              </Text>
              <TextInput
                value={otpCode}
                onChangeText={setOtpCode}
                placeholder="6 Haneli SMS Kodu"
                placeholderTextColor={colors.onSurfaceVariant}
                keyboardType="number-pad"
                maxLength={6}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceVariant,
                    borderColor: colors.outline,
                    color: colors.onSurface,
                  },
                ]}
              />
              <ActionButton
                label="2. Adım: SMS Kodu Doğrula"
                variant="secondary"
                disabled={isBusy || otpCode.trim().length < 4}
                onPress={() => void verifySmsOtp(username.trim(), otpCode.trim())}
              />
            </View>
          ) : null}
        </View>
      )}
    </SectionCard>
  );

  const aboutCard = (
    <SectionCard title="Uygulama Bilgisi">
      <PolicyRow label="Uygulama" value="SİZ — Sahanın İzi (React Native)" />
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
                {apiCard}
                {aboutCard}
              </View>
              <View style={styles.col}>
                {policiesCard}
                {authCard}
              </View>
            </View>
          ) : (
            <View style={styles.col}>
              {appearanceCard}
              {apiCard}
              {policiesCard}
              {authCard}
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
