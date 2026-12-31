/**
 * Centralized unique error codes for ROTA mobile app.
 * Every user-facing error appends `[ROTA-XXX-NNN]` so user reports/screenshots
 * can be traced immediately to the exact validation or network failure.
 * Keep in sync with `docs/ERROR_CODES.md`.
 */
export const ROTA_ERR = {
  // AUTH (1xx)
  AUTH_SESSION_EXPIRED: 'ROTA-AUTH-101',
  AUTH_FORBIDDEN: 'ROTA-AUTH-102',
  AUTH_STATUS_FORBIDDEN: 'ROTA-AUTH-103',

  // SYNC / NETWORK (2xx)
  SYNC_TIMEOUT: 'ROTA-SYNC-201',
  SYNC_UNREACHABLE: 'ROTA-SYNC-202',
  SYNC_BAD_RESPONSE: 'ROTA-SYNC-203',

  // FIBER / ODF (3xx)
  FBR_ODF_NO_RAF: 'ROTA-FBR-301',
  FBR_OFEB_NO_CASSETTE: 'ROTA-FBR-302',
  FBR_OFBB_NO_PORT: 'ROTA-FBR-303',
  FBR_OFSB_EMPTY: 'ROTA-FBR-304',
  FBR_MIN_PHOTO: 'ROTA-FBR-305',
  FBR_STATUS_UPDATE_FAIL: 'ROTA-FBR-306',

  // LOCATION (4xx)
  LOC_SAVED_EDIT_FORBIDDEN: 'ROTA-LOC-401',

  // API / SERVER (5xx)
  API_BAD_REQUEST: 'ROTA-API-500',
  API_NOT_FOUND: 'ROTA-API-504',
  API_SERVER_ERROR: 'ROTA-API-505',
  API_UNKNOWN: 'ROTA-API-599',
} as const;

export type RotaErrorCode = (typeof ROTA_ERR)[keyof typeof ROTA_ERR];

export function withErrorCode(code: RotaErrorCode, message: string): string {
  return `${message} [${code}]`;
}
