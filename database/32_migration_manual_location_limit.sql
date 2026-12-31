-- =============================================================================
-- Migration 32: Manual Location ("Konum Düzelt") & Drawing Distance Limit
-- =============================================================================
-- Adds MAX_MANUAL_LOCATION_DISTANCE_METERS to ROTA.APP_CONFIG (default: 250m).
-- Automatically appears in Admin Panel -> Sistem Ayarları (APP_CONFIG) under MAP.
-- Set CONFIG_VALUE = '0' to disable the distance limit.
-- =============================================================================

SET SERVEROUTPUT ON

MERGE INTO ROTA.APP_CONFIG t
USING (
    SELECT 'MAX_MANUAL_LOCATION_DISTANCE_METERS' AS CONFIG_KEY,
           '250'                                 AS CONFIG_VALUE,
           'INT'                                 AS VALUE_TYPE,
           'MAP'                                 AS CATEGORY,
           'Cihazın aktif/önbellek GPS konumu ile kullanıcının haritada işaretlediği veya çizdiği konum arasındaki maksimum mesafe (metre). 0 = sınırsız.' AS DESCRIPTION
    FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;

BEGIN
    DBMS_OUTPUT.PUT_LINE('Migration 32 completed: MAX_MANUAL_LOCATION_DISTANCE_METERS seeded (250m).');
END;
/
