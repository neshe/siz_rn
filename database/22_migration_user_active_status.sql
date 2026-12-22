-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 22: User Active/Passive Status & Allowlist Enforcement
--   1. Adds IS_ACTIVE (1=Active, 0=Passive) and DISPLAY_NAME to SIZ_USER_CONFIG
--   2. Seeds AUTH_REQUIRE_REGISTERED_USER = 'true' in SIZ_APP_CONFIG (Allowlist)
--   3. Ensures corporate sicil users (184575, 184844, 062850) & TEST_USER have
--      active SIZ_USER_CONFIG entries
--
-- Safe/Idempotent: can be re-run safely on Oracle 19c+.
-- =============================================================================

DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'SIZ_USER_CONFIG' AND column_name = 'IS_ACTIVE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_USER_CONFIG ADD (IS_ACTIVE NUMBER(1) DEFAULT 1 NOT NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints
    WHERE owner = v_owner AND table_name = 'SIZ_USER_CONFIG' AND constraint_name = 'CK_SIZ_USER_CFG_ACT';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_USER_CONFIG ADD CONSTRAINT CK_SIZ_USER_CFG_ACT CHECK (IS_ACTIVE IN (0, 1))';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'SIZ_USER_CONFIG' AND column_name = 'DISPLAY_NAME';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_USER_CONFIG ADD (DISPLAY_NAME VARCHAR2(150) NULL)';
    END IF;
END;
/

-- Seed AUTH_REQUIRE_REGISTERED_USER = 'true' (Allowlist: user must pass AD AND be active/registered in SIZ)
MERGE INTO SIZ_APP_CONFIG t USING (
    SELECT 'AUTH_REQUIRE_REGISTERED_USER' AS CONFIG_KEY,
           'true'                         AS CONFIG_VALUE,
           'BOOL'                         AS VALUE_TYPE,
           'AUTH'                         AS CATEGORY,
           'true (Allowlist): Kullanıcı AD doğrulaması yanında SİZ içinde aktif rol/kapsam kaydına sahip olmalıdır. false (Blocklist): Sadece IS_ACTIVE=0 olanlar engellenir.' AS DESCRIPTION
    FROM DUAL
) s ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

-- Ensure corporate sicil users & TEST_USER exist in SIZ_USER_CONFIG as Active (IS_ACTIVE = 1)
MERGE INTO SIZ_USER_CONFIG t USING (
    SELECT '184575'    AS USERNAME, 1 AS IS_ACTIVE, 'Kurumsal Admin (184575)'  AS DISPLAY_NAME, 1 AS SHOW_DEBUG_TABS, 'Kurumsal Admin — tüm yetkiler ve debug açık' AS NOTES FROM DUAL UNION ALL
    SELECT '184844',                1,              'Kurumsal Kullanıcı 184844',                 0,                    'Kurumsal Genel Kullanıcı'                    FROM DUAL UNION ALL
    SELECT '062850',                1,              'Kurumsal Kullanıcı 062850',                 0,                    'Kurumsal Saha Kullanıcısı'                   FROM DUAL UNION ALL
    SELECT 'TEST_USER',             1,              'Test Admin',                                1,                    'Yerel test yöneticisi'                       FROM DUAL
) s ON (UPPER(t.USERNAME) = UPPER(s.USERNAME))
WHEN NOT MATCHED THEN
    INSERT (USERNAME, IS_ACTIVE, DISPLAY_NAME, SHOW_DEBUG_TABS, NOTES)
    VALUES (s.USERNAME, s.IS_ACTIVE, s.DISPLAY_NAME, s.SHOW_DEBUG_TABS, s.NOTES);

COMMIT;
