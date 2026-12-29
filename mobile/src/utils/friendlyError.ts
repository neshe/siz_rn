export function formatFriendlyError(err: unknown, fallback = 'İşlem sırasında bir hata oluştu.'): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('timed out')) {
    return 'Sunucu yanıt vermedi (zaman aşımı). İnternet bağlantınızı kontrol edin.';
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
    return 'Sunucuya bağlanılamadı. Wi-Fi/mobil bağlantınızı ve Ayarlar ekranındaki sunucu adresini kontrol edin.';
  }
  if (lower.includes('http 401') || lower.includes('kimlik doğrulama gerekli')) {
    return 'Oturum süreniz doldu veya başka bir cihazdan giriş yapıldı. Lütfen çıkış yapıp tekrar giriş yapın.';
  }
  if (lower.includes('http 403')) {
    return 'Bu işlem için yetkiniz bulunmuyor.';
  }
  if (lower.includes('http 404')) {
    return 'İstenen sunucu servisi bulunamadı. Sunucu adresini veya sürümünü kontrol edin.';
  }
  if (/http 5\d\d/.test(lower)) {
    return 'Sunucuda geçici bir sorun oluştu. Lütfen kısa süre sonra tekrar deneyin.';
  }
  if (lower.includes('http 400')) {
    return 'Gönderilen veriler sunucu tarafından doğrulanamadı. Lütfen alanları kontrol edin.';
  }
  if (lower.includes('json')) {
    return 'Sunucudan beklenmeyen bir yanıt alındı. Sunucu adresini kontrol edin.';
  }
  return fallback;
}
