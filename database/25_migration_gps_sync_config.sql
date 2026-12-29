-- =============================================================================
-- Migration Script 25: GPS Breadcrumb Distance Guard & Sync Retry Cooldown
--   1. Seeds GPS_CACHE_MAX_DISTANCE_METERS (default 150 m): prevents indoor
--      breadcrumb fallback from jumping back to an older location far away
--      when a fresh live GPS fix exists at a new location.
--   2. Seeds SYNC_RETRY_COOLDOWN_MINUTES (default 5 min): suspend duration
--      before background sync auto-resumes after slow/failed upload speed.
--
-- Safe/Idempotent: can be re-run safely on Oracle 19c+.
-- =============================================================================

MERGE INTO APP_CONFIG t USING (
    SELECT 'GPS_CACHE_MAX_DISTANCE_METERS' AS CONFIG_KEY,
           '150'                           AS CONFIG_VALUE,
           'INT'                           AS VALUE_TYPE,
           'GPS'                           AS CATEGORY,
           'Canlı GPS ile önbellek (breadcrumb) konumu arasındaki maksimum mesafe (metre). Bu mesafe aşılırsa eski önbellek kullanılmaz.' AS DESCRIPTION
    FROM DUAL
    UNION ALL
    SELECT 'SYNC_RETRY_COOLDOWN_MINUTES',
           '5',
           'INT',
           'SYNC',
           'Gerçek yükleme hızı yetersiz veya aktarım hatalı olduğunda arka plan senkronizasyonunun bekleyip devam edeceği süre (dakika).'
    FROM DUAL
) s ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
