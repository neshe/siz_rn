import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { AuthSessionState } from '../types/field';

WebBrowser.maybeCompleteAuthSession();

const CLIENT_ID = 'rota-mobile';
const SCOPES = ['openid', 'profile', 'offline_access', 'rota_api'];

function trimBaseUrl(apiBaseUrl: string): string {
  return apiBaseUrl.trim().replace(/\/+$/, '');
}

function decodeJwtPayload(token: string): Record<string, any> | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : '';
    if (!decoded) return null;
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

export interface PkceLoginResult {
  ok: boolean;
  cancelled?: boolean;
  session?: AuthSessionState;
  error?: string;
}

export interface RefreshTokenResult {
  status: 'OK' | 'REJECTED' | 'OFFLINE_ERROR';
  session?: AuthSessionState;
}

/**
 * OAuth 2.0 Authorization Code + PKCE client for SİZ (OpenIddict + Active Directory).
 * Uses OS secure browser (Chrome Custom Tabs on Android / ASWebAuthenticationSession on iOS).
 */
export const oauthPkceService = {
  async loginWithPkce(apiBaseUrl: string, deviceId: string): Promise<PkceLoginResult> {
    const base = trimBaseUrl(apiBaseUrl);
    const discovery: AuthSession.DiscoveryDocument = {
      authorizationEndpoint: `${base}/connect/authorize`,
      tokenEndpoint: `${base}/connect/token`,
    };

    const redirectUri = AuthSession.makeRedirectUri({
      scheme: 'rota',
      path: 'callback',
    });

    const request = new AuthSession.AuthRequest({
      clientId: CLIENT_ID,
      scopes: SCOPES,
      redirectUri,
      usePKCE: true,
      responseType: AuthSession.ResponseType.Code,
      extraParams: {
        device_id: deviceId || 'unknown-device',
      },
    });

    const result = await request.promptAsync(discovery);

    if (result.type === 'cancel' || result.type === 'dismiss') {
      return { ok: false, cancelled: true, error: 'Giriş iptal edildi.' };
    }

    if (result.type !== 'success' || !result.params?.code) {
      const desc =
        (result.type === 'error' && result.params?.error_description) ||
        'Kimlik doğrulama tamamlanamadı.';
      return { ok: false, error: desc };
    }

    // Exchange authorization code + PKCE code_verifier for Access & Refresh tokens
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code: result.params.code,
      redirect_uri: redirectUri,
      code_verifier: request.codeVerifier ?? '',
    });

    let tokenResp: Response;
    try {
      tokenResp = await fetch(`${base}/connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
    } catch (fetchErr: any) {
      return {
        ok: false,
        error: `Token isteği başarısız (${base}/connect/token): ${fetchErr?.message || 'Ağ/SSL hatası'}`,
      };
    }

    const tokenJson = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenJson?.access_token) {
      return {
        ok: false,
        error:
          tokenJson?.error_description ||
          tokenJson?.error ||
          `Token alınamadı (HTTP ${tokenResp.status}).`,
      };
    }

    const accessToken = String(tokenJson.access_token);
    const refreshToken = tokenJson.refresh_token ? String(tokenJson.refresh_token) : null;
    const expiresInSec = Number(tokenJson.expires_in ?? 1800);
    const claims =
      decodeJwtPayload(tokenJson.id_token || '') ?? decodeJwtPayload(accessToken) ?? {};

    const username = String(claims.name || claims.sub || '').trim() || null;
    const sessionGuid = claims.sid ? String(claims.sid) : null;

    return {
      ok: true,
      session: {
        isAuthenticated: true,
        username,
        accessToken,
        refreshToken,
        sessionGuid,
        expiresAtMillis: Date.now() + expiresInSec * 1000,
      },
    };
  },

  async refreshAccessToken(
    apiBaseUrl: string,
    refreshToken: string,
    currentUsername: string | null,
  ): Promise<RefreshTokenResult> {
    if (!refreshToken) return { status: 'REJECTED' };
    try {
      const base = trimBaseUrl(apiBaseUrl);
      const form = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: CLIENT_ID,
        refresh_token: refreshToken,
      });

      const resp = await fetch(`${base}/connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });

      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        return { status: 'REJECTED' };
      }

      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.access_token) {
        return { status: 'OFFLINE_ERROR' };
      }

      const accessToken = String(json.access_token);
      const nextRefresh = json.refresh_token ? String(json.refresh_token) : refreshToken;
      const expiresInSec = Number(json.expires_in ?? 1800);
      const claims = decodeJwtPayload(json.id_token || '') ?? decodeJwtPayload(accessToken) ?? {};

      return {
        status: 'OK',
        session: {
          isAuthenticated: true,
          username: String(claims.name || claims.sub || currentUsername || '').trim() || null,
          accessToken,
          refreshToken: nextRefresh,
          sessionGuid: claims.sid ? String(claims.sid) : null,
          expiresAtMillis: Date.now() + expiresInSec * 1000,
        },
      };
    } catch {
      // Network unreachable / DNS / timeout -> keep stored session for offline field capture
      return { status: 'OFFLINE_ERROR' };
    }
  },

  async revokeSessionOnServer(authBaseUrl: string, accessToken: string | null): Promise<void> {
    if (!accessToken) return;
    try {
      const base = trimBaseUrl(authBaseUrl);
      await fetch(`${base}/connect/revoke-session`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      // Best-effort revocation when offline
    }
  },
};
