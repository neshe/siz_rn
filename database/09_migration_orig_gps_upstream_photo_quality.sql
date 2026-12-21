-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 09:
--   1. Original system GPS backup columns on SIZ_FIELD_RECORD (when manually adjusted)
--   2. UPSTREAM_KBPS column on SIZ_FIELD_RECORD + SYNC_MIN_UPSTREAM_KBPS config
--   3. PHOTO_QUALITY_LEVEL config (HIGH / BALANCED / COMPACT)
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND COLUMN_NAME = 'ORIG_LATITUDE';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD (
                ORIG_LATITUDE          NUMBER(10, 7) NULL,
                ORIG_LONGITUDE         NUMBER(10, 7) NULL,
                ORIG_ACCURACY_METERS   NUMBER(10, 2) NULL,
                ORIG_LOCATION_PROVIDER VARCHAR2(32) NULL,
                ORIG_LOCATION_SOURCE   VARCHAR2(30) NULL
            )
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND CONSTRAINT_NAME = 'CK_SIZ_REC_ORIG_SRC';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD CONSTRAINT CK_SIZ_REC_ORIG_SRC
                CHECK (ORIG_LOCATION_SOURCE IS NULL OR ORIG_LOCATION_SOURCE IN ('LIVE_GPS', 'CACHED_LAST_GOOD', 'NONE'))
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND COLUMN_NAME = 'UPSTREAM_KBPS';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD (
                UPSTREAM_KBPS NUMBER(12) NULL
            )
        ]';
    END IF;
END;
/

MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'PHOTO_QUALITY_LEVEL' AS CONFIG_KEY, 'BALANCED' AS CONFIG_VALUE, 'STRING' AS VALUE_TYPE, 'PHOTO' AS CATEGORY,
           'Photo save quality level: MAXIMUM (native full-res 100%), HIGH (90%, 2560px), BALANCED (82%, 1920px), COMPACT (72%, 1280px).' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'CAMERA_AF_TIMEOUT_MS', '900', 'INT', 'PHOTO',
           'Max wait time in ms for shutter autofocus lock on compatible devices (0 disables shutter AF wait).' FROM DUAL UNION ALL
    SELECT 'GPS_CACHE_FALLBACK_ENABLED', 'true', 'BOOL', 'GPS',
           'Enable falling back to latest cached good GPS fix when live GPS is unavailable or poor.' FROM DUAL UNION ALL
    SELECT 'GPS_RECOVERY_ENABLED', 'true', 'BOOL', 'GPS',
           'Enable automatically attaching RECOVERY_* exit coordinates to recent offline/cached records when GPS returns.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_UPSTREAM_KBPS', '250', 'INT', 'SYNC',
           'Minimum OS-reported upstream link bandwidth (Kbps) for background sync/upload.' FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE, t.DESCRIPTION = s.DESCRIPTION, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

CREATE OR REPLACE VIEW VW_SIZ_FIELD_RECORDS_DETAIL AS
SELECT
    r.RECORD_GUID,
    r.USERNAME,
    r.DEVICE_ID,
    l1.CODE AS LEVEL1_CODE,
    l1.NAME AS LEVEL1_NAME,
    l2.CODE AS LEVEL2_CODE,
    l2.NAME AS LEVEL2_NAME,
    l3.CODE AS LEVEL3_CODE,
    l3.NAME AS LEVEL3_NAME,
    sel.NAME AS SELECTED_ITEM_NAME,
    sel.DEFAULT_UNIT_COST AS CATALOG_UNIT_COST,
    r.AMOUNT,
    r.ESTIMATED_COST,
    r.CURRENCY_CODE,
    r.NOTES,
    r.LATITUDE,
    r.LONGITUDE,
    r.ALTITUDE_METERS,
    r.ACCURACY_METERS,
    r.LOCATION_PROVIDER,
    r.LOCATION_SOURCE,
    r.LOCATION_FIX_AGE_SECONDS,
    r.ORIG_LATITUDE,
    r.ORIG_LONGITUDE,
    r.ORIG_ACCURACY_METERS,
    r.ORIG_LOCATION_PROVIDER,
    r.ORIG_LOCATION_SOURCE,
    r.RECOVERY_LATITUDE,
    r.RECOVERY_LONGITUDE,
    r.RECOVERY_ACCURACY_METERS,
    r.RECOVERY_CAPTURED_AT,
    r.USED_SATELLITES,
    r.TOTAL_SATELLITES,
    r.NETWORK_TRANSPORT,
    r.NETWORK_QUALITY_LABEL,
    r.CELLULAR_TYPE,
    r.SIGNAL_DBM,
    r.SIGNAL_LEVEL,
    r.DOWNSTREAM_KBPS,
    r.UPSTREAM_KBPS,
    (SELECT COUNT(*) FROM SIZ_FIELD_PHOTO p WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PHOTO_COUNT,
    r.CAPTURED_AT,
    r.SYNCED_AT,
    r.STATUS
FROM SIZ_FIELD_RECORD r
JOIN SIZ_DROPDOWN_ITEM l1 ON l1.ID = r.LEVEL1_ITEM_ID
LEFT JOIN SIZ_DROPDOWN_ITEM l2 ON l2.ID = r.LEVEL2_ITEM_ID
LEFT JOIN SIZ_DROPDOWN_ITEM l3 ON l3.ID = r.LEVEL3_ITEM_ID
JOIN SIZ_DROPDOWN_ITEM sel ON sel.ID = r.SELECTED_ITEM_ID
WHERE r.IS_DELETED = 0;

COMMIT;
