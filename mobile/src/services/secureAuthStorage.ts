import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AuthSessionState } from '../types/field';

const SECURE_AUTH_SESSION_KEY = 'siz_secure_auth_session_v1';
const SECURE_SQLITE_KEY = 'siz_sqlite_enc_key_v1';
const LEGACY_ASYNC_AUTH_KEY = 'siz_auth_session_v1';

const EMPTY_SESSION: AuthSessionState = {
  isAuthenticated: false,
  username: null,
  accessToken: null,
  refreshToken: null,
  sessionGuid: null,
  expiresAtMillis: null,
};

const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Hardware-backed secure storage (Android Keystore / iOS Keychain) for:
 *  - OAuth 2.0 Access & Refresh tokens
 *  - 256-bit SQLCipher database encryption key
 */
export const secureAuthStorage = {
  async getAuthSession(): Promise<AuthSessionState> {
    try {
      const raw = await SecureStore.getItemAsync(SECURE_AUTH_SESSION_KEY, SECURE_OPTIONS);
      if (raw) {
        const parsed = JSON.parse(raw) as AuthSessionState;
        return { ...EMPTY_SESSION, ...parsed };
      }

      // One-time cleanup/migration of any legacy plaintext AsyncStorage session
      const legacy = await AsyncStorage.getItem(LEGACY_ASYNC_AUTH_KEY);
      if (legacy) {
        await AsyncStorage.removeItem(LEGACY_ASYNC_AUTH_KEY);
        const parsed = JSON.parse(legacy) as AuthSessionState;
        const migrated: AuthSessionState = { ...EMPTY_SESSION, ...parsed };
        await SecureStore.setItemAsync(
          SECURE_AUTH_SESSION_KEY,
          JSON.stringify(migrated),
          SECURE_OPTIONS,
        );
        return migrated;
      }
    } catch {
      // Fallback safely on web or simulator without keychain
    }
    return { ...EMPTY_SESSION };
  },

  async saveAuthSession(session: AuthSessionState): Promise<void> {
    try {
      await SecureStore.setItemAsync(
        SECURE_AUTH_SESSION_KEY,
        JSON.stringify(session),
        SECURE_OPTIONS,
      );
      await AsyncStorage.removeItem(LEGACY_ASYNC_AUTH_KEY);
    } catch {
      // No-op if SecureStore is unavailable on non-native targets
    }
  },

  async clearAuthSession(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(SECURE_AUTH_SESSION_KEY, SECURE_OPTIONS);
    } catch {
      // Ignore
    }
    try {
      await AsyncStorage.removeItem(LEGACY_ASYNC_AUTH_KEY);
    } catch {
      // Ignore
    }
  },

  /**
   * Returns a persistent 256-bit hex key for SQLCipher (`PRAGMA key`).
   * Stored exclusively inside Android Keystore / iOS Keychain (never in AsyncStorage or logs).
   */
  async getOrCreateDbEncryptionKey(): Promise<string | null> {
    try {
      const existing = await SecureStore.getItemAsync(SECURE_SQLITE_KEY, SECURE_OPTIONS);
      if (existing && existing.length === 64) {
        return existing;
      }
      const randomBytes = await Crypto.getRandomBytesAsync(32);
      const hexKey = bytesToHex(randomBytes);
      await SecureStore.setItemAsync(SECURE_SQLITE_KEY, hexKey, SECURE_OPTIONS);
      return hexKey;
    } catch {
      return null;
    }
  },
};
