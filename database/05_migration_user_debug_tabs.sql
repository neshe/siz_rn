-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 05: Per-User Debug Tabs Configuration (GNSS & Network tabs)
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_USER_CONFIG';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            CREATE TABLE SIZ_USER_CONFIG (
                USERNAME         VARCHAR2(100) PRIMARY KEY,
                SHOW_DEBUG_TABS  NUMBER(1) DEFAULT 0 NOT NULL,
                NOTES            VARCHAR2(255) NULL,
                UPDATED_AT       TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
                CONSTRAINT CK_SIZ_USER_CFG_DBG CHECK (SHOW_DEBUG_TABS IN (0, 1))
            )
        ]';
    END IF;
END;
/

MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'SHOW_DEBUG_TABS' AS CONFIG_KEY, 'false' AS CONFIG_VALUE, 'BOOL' AS VALUE_TYPE, 'DEBUG' AS CATEGORY,
           'Global default for showing GNSS & Network telemetry tabs (overridden per user in SIZ_USER_CONFIG).' AS DESCRIPTION FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

-- Admin/test user enabled by default so GNSS & Network tabs are visible for testing
MERGE INTO SIZ_USER_CONFIG t
USING (
    SELECT 'TEST_USER' AS USERNAME, 1 AS SHOW_DEBUG_TABS, 'Admin/test user with GNSS & Network tabs enabled' AS NOTES FROM DUAL
) s
ON (t.USERNAME = s.USERNAME)
WHEN MATCHED THEN
    UPDATE SET t.SHOW_DEBUG_TABS = s.SHOW_DEBUG_TABS, t.NOTES = s.NOTES, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (USERNAME, SHOW_DEBUG_TABS, NOTES)
    VALUES (s.USERNAME, s.SHOW_DEBUG_TABS, s.NOTES);

COMMIT;
