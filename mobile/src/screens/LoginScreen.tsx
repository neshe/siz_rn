import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionButton, PillBadge } from '../components/CommonUI';
import { useApp } from '../context/AppContext';
import { useResponsive } from '../hooks/useResponsive';
import { SIGNAL_AMBER, SIGNAL_GREEN } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';

const QUICK_TEST_USERS = [
  { username: 'TEST_USER', role: 'Admin' },
  { username: 'bolge.icanadolu', role: 'Bölge' },
  { username: 'il.ankara', role: 'İl' },
  { username: 'mud.cankaya', role: 'Müd.' },
  { username: 'saha.gizli', role: 'Gizli' },
  { username: 'denetci.marmara', role: 'Denetçi' },
];

export const LoginScreen: React.FC = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { isWideLayout } = useResponsive();
  const {
    appConfig,
    pendingOtp,
    isBusy,
    statusBanner,
    updateConfig,
    loginAsTestUser,
    startLdapLogin,
    verifySmsOtp,
  } = useApp();

  const [username, setUsername] = useState(appConfig.testUsername || 'TEST_USER');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showServerBox, setShowServerBox] = useState(false);
  const [apiUrl, setApiUrl] = useState(appConfig.apiBaseUrl);

  useEffect(() => {
    setApiUrl(appConfig.apiBaseUrl);
  }, [appConfig.apiBaseUrl]);

  const handleSignIn = () => {
    Keyboard.dismiss();
    const cleanUser = username.trim();
    if (!cleanUser) return;

    if (!appConfig.authEnabled) {
      void loginAsTestUser(cleanUser, rememberMe, apiUrl.trim());
    } else {
      updateConfig((prev) => ({
        ...prev,
        rememberMe,
        ...(apiUrl.trim() ? { apiBaseUrl: apiUrl.trim() } : {}),
      }));
      void startLdapLogin(cleanUser, password);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Pressable style={styles.centerWrap} onPress={() => Keyboard.dismiss()}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.outline,
                maxWidth: isWideLayout ? 460 : '100%',
              },
            ]}
          >
            {/* Brand Header */}
            <View style={styles.brandHeader}>
              <View style={[styles.logoBox, { borderColor: colors.primary }]}>
                <Image
                  source={require('../../assets/siz-icon-dark.jpeg')}
                  style={styles.logoImg}
                  resizeMode="cover"
                />
              </View>
              <Text style={[styles.appName, { color: colors.onSurface }]}>SİZ — Sahanın İzi</Text>
              <Text style={[styles.appSub, { color: colors.onSurfaceVariant }]}>
                Saha Veri Toplama ve Konum Sistemi
              </Text>
              <View style={{ marginTop: 6 }}>
                <PillBadge
                  label={
                    appConfig.authEnabled
                      ? 'LDAP + SMS Doğrulama Aktif'
                      : 'Test / Geliştirme Giriş Modu (Şifresiz)'
                  }
                  color={appConfig.authEnabled ? SIGNAL_GREEN : SIGNAL_AMBER}
                />
              </View>
            </View>

            {/* Unified Username Input (Test User + Future LDAP Username) */}
            <View style={styles.fieldBlock}>
              <Text style={[styles.label, { color: colors.onSurfaceVariant }]}>
                {appConfig.authEnabled ? 'LDAP Kullanıcı Adı' : 'Kullanıcı Adı (Rol & Yetki Testi)'}
              </Text>
              <View
                style={[
                  styles.inputWrap,
                  { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
                ]}
              >
                <MaterialIcons name="person" size={20} color={colors.primary} />
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  placeholder="Örn: TEST_USER, il.ankara, saha.gizli"
                  placeholderTextColor={colors.onSurfaceVariant}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType={appConfig.authEnabled ? 'next' : 'go'}
                  onSubmitEditing={() => {
                    if (!appConfig.authEnabled) handleSignIn();
                  }}
                  style={[styles.input, { color: colors.onSurface }]}
                />
                {username.length > 0 ? (
                  <TouchableOpacity onPress={() => setUsername('')}>
                    <MaterialIcons name="close" size={18} color={colors.onSurfaceVariant} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Quick Test Personas when authEnabled = false */}
            {!appConfig.authEnabled ? (
              <View style={styles.quickBlock}>
                <Text style={[styles.quickLabel, { color: colors.onSurfaceVariant }]}>
                  Hızlı Test Kullanıcıları
                </Text>
                <View style={styles.chipRow}>
                  {QUICK_TEST_USERS.map((u) => {
                    const active = username.trim().toLowerCase() === u.username.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={u.username}
                        activeOpacity={0.75}
                        onPress={() => setUsername(u.username)}
                        style={[
                          styles.userChip,
                          {
                            backgroundColor: active ? colors.primary : colors.surfaceVariant,
                            borderColor: active ? colors.primary : colors.outline,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.userChipText,
                            { color: active ? colors.onPrimary : colors.onSurface },
                          ]}
                        >
                          {u.username}
                        </Text>
                        <Text
                          style={[
                            styles.userChipRole,
                            { color: active ? `${colors.onPrimary}CC` : colors.onSurfaceVariant },
                          ]}
                        >
                          {u.role}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Password & SMS OTP (ONLY shown when authEnabled = true) */}
            {appConfig.authEnabled ? (
              <View style={styles.fieldBlock}>
                <Text style={[styles.label, { color: colors.onSurfaceVariant }]}>Şifre</Text>
                <View
                  style={[
                    styles.inputWrap,
                    { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
                  ]}
                >
                  <MaterialIcons name="lock" size={20} color={colors.primary} />
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="LDAP Şifreniz"
                    placeholderTextColor={colors.onSurfaceVariant}
                    secureTextEntry
                    returnKeyType="go"
                    onSubmitEditing={handleSignIn}
                    style={[styles.input, { color: colors.onSurface }]}
                  />
                </View>
              </View>
            ) : null}

            {/* Remember Me */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setRememberMe((v) => !v)}
              style={[
                styles.rememberRow,
                { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <MaterialIcons
                  name={rememberMe ? 'check-box' : 'check-box-outline-blank'}
                  size={20}
                  color={rememberMe ? colors.primary : colors.onSurfaceVariant}
                />
                <View>
                  <Text style={[styles.rememberTitle, { color: colors.onSurface }]}>
                    Beni Hatırla
                  </Text>
                  <Text style={[styles.rememberSub, { color: colors.onSurfaceVariant }]}>
                    Uygulama tekrar açıldığında otomatik giriş yap
                  </Text>
                </View>
              </View>
              <Switch value={rememberMe} onValueChange={setRememberMe} />
            </TouchableOpacity>

            {/* Primary Sign In Button */}
            <ActionButton
              label={
                isBusy
                  ? 'Giriş yapılıyor...'
                  : appConfig.authEnabled
                    ? '1. Adım: LDAP Giriş & SMS Gönder'
                    : 'Giriş Yap ve Yetkileri Çek'
              }
              disabled={
                isBusy ||
                !username.trim() ||
                (appConfig.authEnabled && password.length === 0)
              }
              onPress={handleSignIn}
              icon={
                isBusy ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <MaterialIcons name="login" size={19} color={colors.onPrimary} />
                )
              }
            />

            {/* Step 2 SMS OTP Box (only when authEnabled = true & OTP sent) */}
            {appConfig.authEnabled && pendingOtp ? (
              <View
                style={[
                  styles.otpBox,
                  { backgroundColor: colors.surfaceVariant, borderColor: colors.primary },
                ]}
              >
                <Text style={[styles.otpHint, { color: colors.primary }]}>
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
                    styles.otpInput,
                    {
                      backgroundColor: colors.surface,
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

            {/* Inline Status Banner */}
            {statusBanner ? (
              <Text style={[styles.statusText, { color: colors.onSurfaceVariant }]}>
                {statusBanner}
              </Text>
            ) : null}

            {/* Collapsible Server URL Setting */}
            <TouchableOpacity
              style={styles.serverToggle}
              onPress={() => setShowServerBox((v) => !v)}
            >
              <MaterialIcons name="dns" size={15} color={colors.onSurfaceVariant} />
              <Text style={[styles.serverToggleText, { color: colors.onSurfaceVariant }]}>
                Sunucu: {apiUrl}
              </Text>
              <MaterialIcons
                name={showServerBox ? 'expand-less' : 'expand-more'}
                size={18}
                color={colors.onSurfaceVariant}
              />
            </TouchableOpacity>

            {showServerBox ? (
              <View style={{ gap: 6 }}>
                <TextInput
                  value={apiUrl}
                  onChangeText={setApiUrl}
                  placeholder="http://192.168.1.107:5000"
                  placeholderTextColor={colors.onSurfaceVariant}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.otpInput,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderColor: colors.outline,
                      color: colors.onSurface,
                    },
                  ]}
                />
              </View>
            ) : null}
          </View>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 24,
  },
  centerWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 8,
  },
  brandHeader: {
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  logoBox: {
    width: 68,
    height: 68,
    borderRadius: 18,
    borderWidth: 2,
    overflow: 'hidden',
    marginBottom: 6,
  },
  logoImg: { width: '100%', height: '100%' },
  appName: { fontSize: 20, fontWeight: '800' },
  appSub: { fontSize: 12.5 },
  fieldBlock: { gap: 6 },
  label: { fontSize: 12, fontWeight: '700' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 46,
  },
  input: { flex: 1, fontSize: 14, fontWeight: '600' },
  quickBlock: { gap: 6 },
  quickLabel: { fontSize: 11, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  userChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  userChipText: { fontSize: 11.5, fontWeight: '700' },
  userChipRole: { fontSize: 10, fontWeight: '600' },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  rememberTitle: { fontSize: 13, fontWeight: '700' },
  rememberSub: { fontSize: 10.5 },
  otpBox: {
    borderRadius: 12,
    borderWidth: 1.5,
    padding: 12,
    gap: 8,
  },
  otpHint: { fontSize: 12, fontWeight: '700' },
  otpInput: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
  },
  statusText: { fontSize: 11.5, textAlign: 'center' },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 4,
  },
  serverToggleText: { fontSize: 11, fontWeight: '600' },
});
