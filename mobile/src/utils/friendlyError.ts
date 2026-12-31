import { ROTA_ERR, RotaErrorCode, withErrorCode } from './errorCodes';

export function formatFriendlyError(
  err: unknown,
  fallback = 'İşlem sırasında bir hata oluştu.',
  fallbackCode: RotaErrorCode = ROTA_ERR.API_UNKNOWN,
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('timed out')) {
    return withErrorCode(
      ROTA_ERR.SYNC_TIMEOUT,
      'Sunucu yanıt vermedi (zaman aşımı). İnternet bağlantınızı kontrol edin.',
    );
  }
  if (
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('cleartext') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('unreachable') ||
    lower.includes('socket')
  ) {
    return withErrorCode(
      ROTA_ERR.SYNC_UNREACHABLE,
      'Sunucuya bağlanılamadı. Wi-Fi/mobil bağlantınızı kontrol edin.',
    );
  }
  if (lower.includes('http 401') || lower.includes('kimlik doğrulama gerekli')) {
    return withErrorCode(
      ROTA_ERR.AUTH_SESSION_EXPIRED,
      'Oturum süreniz doldu veya başka bir cihazdan giriş yapıldı. Lütfen çıkış yapıp tekrar giriş yapın.',
    );
  }
  if (lower.includes('http 403')) {
    return withErrorCode(ROTA_ERR.AUTH_FORBIDDEN, 'Bu işlem için yetkiniz bulunmuyor.');
  }
  if (lower.includes('http 404')) {
    return withErrorCode(
      ROTA_ERR.API_NOT_FOUND,
      'İstenen sunucu servisi bulunamadı. Lütfen yönetici ile iletişime geçin.',
    );
  }
  if (/http 5\d\d/.test(lower)) {
    return withErrorCode(
      ROTA_ERR.API_SERVER_ERROR,
      'Sunucuda geçici bir sorun oluştu. Lütfen kısa süre sonra tekrar deneyin.',
    );
  }
  if (lower.includes('http 429')) {
    return withErrorCode(
      ROTA_ERR.API_SERVER_ERROR,
      'Çok fazla istek gönderildi (HTTP 429). Lütfen kısa süre sonra tekrar deneyin.',
    );
  }
  if (lower.includes('http 413')) {
    return withErrorCode(
      ROTA_ERR.API_BAD_REQUEST,
      'Gönderilen veri boyutu sunucu sınırını aşıyor (HTTP 413).',
    );
  }
  if (lower.includes('ssl') || lower.includes('certificate') || lower.includes('trust anchor')) {
    return withErrorCode(
      ROTA_ERR.SYNC_UNREACHABLE,
      'Güvenli bağlantı (SSL sertifika) doğrulanamadı.',
    );
  }
  if (lower.includes('http 400')) {
    return withErrorCode(
      ROTA_ERR.API_BAD_REQUEST,
      'Gönderilen veriler sunucu tarafından doğrulanamadı. Lütfen alanları kontrol edin.',
    );
  }
  if (lower.includes('json')) {
    return withErrorCode(
      ROTA_ERR.SYNC_BAD_RESPONSE,
      'Sunucudan beklenmeyen bir yanıt alındı.',
    );
  }
  const detail = raw.trim().replace(/\s+/g, ' ').slice(0, 120);
  return withErrorCode(fallbackCode, detail ? `${fallback} (${detail})` : fallback);
}
