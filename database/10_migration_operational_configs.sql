-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 10: Move Remaining Operational Constants to SIZ_APP_CONFIG
--   - AUTH_MAX_OTP_ATTEMPTS
--   - MAP_TILE_URL_TEMPLATE, MAP_DEFAULT_CENTER_LAT, MAP_DEFAULT_CENTER_LON
--   - GPS_LIVE_FRESHNESS_SECONDS, GPS_BREADCRUMB_RETENTION_MINUTES
--   - HTTP_CONNECT_TIMEOUT_MS, HTTP_READ_TIMEOUT_MS
--   - SYNC_MIN_PERIODIC_INTERVAL_MINUTES
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'AUTH_MAX_OTP_ATTEMPTS' AS CONFIG_KEY, '5' AS CONFIG_VALUE, 'INT' AS VALUE_TYPE, 'AUTH' AS CATEGORY,
           'Maximum failed SMS OTP verification attempts before locking the OTP.' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'GPS_LIVE_FRESHNESS_SECONDS', '30', 'INT', 'GPS',
           'Maximum age in seconds for a live GPS fix to be considered fresh before falling back to cache.' FROM DUAL UNION ALL
    SELECT 'GPS_BREADCRUMB_RETENTION_MINUTES', '60', 'INT', 'GPS',
           'Retention duration in minutes for local SQLite GPS breadcrumb history.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_PERIODIC_INTERVAL_MINUTES', '15', 'INT', 'SYNC',
           'Minimum allowed periodic background sync interval clamp in minutes (Android OS floor is 15).' FROM DUAL UNION ALL
    SELECT 'HTTP_CONNECT_TIMEOUT_MS', '8000', 'INT', 'NETWORK',
           'HTTP connect timeout in milliseconds for Android API requests.' FROM DUAL UNION ALL
    SELECT 'HTTP_READ_TIMEOUT_MS', '15000', 'INT', 'NETWORK',
           'HTTP read timeout in milliseconds for Android API requests.' FROM DUAL UNION ALL
    SELECT 'MAP_TILE_URL_TEMPLATE', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', 'STRING', 'MAP',
           'Slippy map XYZ tile URL template used by Records and Capture basemaps.' FROM DUAL UNION ALL
    SELECT 'MAP_DEFAULT_CENTER_LAT', '39.9208', 'DECIMAL', 'MAP',
           'Initial default map center latitude before any GPS fix or record is available.' FROM DUAL UNION ALL
    SELECT 'MAP_DEFAULT_CENTER_LON', '32.8541', 'DECIMAL', 'MAP',
           'Initial default map center longitude before any GPS fix or record is available.' FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE, t.DESCRIPTION = s.DESCRIPTION, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
