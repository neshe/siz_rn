-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script: Add GPS Breadcrumb Fallback & Recovery Fix Support
-- Safe/Idempotent: can be run even if 01_ddl_schema.sql already created these
-- columns and constraints.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND COLUMN_NAME = 'LOCATION_SOURCE';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD (
                LOCATION_SOURCE          VARCHAR2(30) DEFAULT 'LIVE_GPS' NOT NULL,
                LOCATION_FIX_AGE_SECONDS NUMBER(10) NULL,
                RECOVERY_LATITUDE        NUMBER(10, 7) NULL,
                RECOVERY_LONGITUDE       NUMBER(10, 7) NULL,
                RECOVERY_ACCURACY_METERS NUMBER(10, 2) NULL,
                RECOVERY_CAPTURED_AT     TIMESTAMP WITH TIME ZONE NULL
            )
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND CONSTRAINT_NAME = 'CK_SIZ_REC_LOC_SRC';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD CONSTRAINT CK_SIZ_REC_LOC_SRC
                CHECK (LOCATION_SOURCE IN ('LIVE_GPS', 'CACHED_LAST_GOOD', 'NONE'))
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_PHOTO' AND COLUMN_NAME = 'LOCATION_SOURCE';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_PHOTO ADD (
                LOCATION_SOURCE          VARCHAR2(30) DEFAULT 'LIVE_GPS' NOT NULL,
                LOCATION_FIX_AGE_SECONDS NUMBER(10) NULL
            )
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_PHOTO' AND CONSTRAINT_NAME = 'CK_SIZ_PHOTO_LOC_SRC';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_PHOTO ADD CONSTRAINT CK_SIZ_PHOTO_LOC_SRC
                CHECK (LOCATION_SOURCE IN ('LIVE_GPS', 'CACHED_LAST_GOOD', 'NONE'))
        ]';
    END IF;
END;
/

MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'GPS_BREADCRUMB_INTERVAL_SECONDS' AS CONFIG_KEY, '10' AS CONFIG_VALUE, 'INT' AS VALUE_TYPE, 'GPS' AS CATEGORY,
           'Interval in seconds to cache accurate GPS fixes locally for indoor/basement fallback.' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'GPS_CACHE_MAX_AGE_MINUTES', '15', 'INT', 'GPS',
           'Maximum age in minutes of a cached last-good GPS fix eligible for no-GPS fallback.' FROM DUAL UNION ALL
    SELECT 'GPS_RECOVERY_WINDOW_MINUTES', '10', 'INT', 'GPS',
           'Window in minutes after a no-GPS/cached capture during which a recovered GPS fix is also attached.' FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
