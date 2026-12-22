-- =============================================================================
-- Migration Script 21: Upgrade Existing IT_* Schema to SIZ_* + Seed Sicil Users
--   For EXISTING databases that were deployed with legacy IT_* table names:
--     1. Renames any existing IT_* tables -> SIZ_* (idempotent, skips if already SIZ_*)
--     2. Renames legacy OpenIddict* tables -> SIZ_OPENIDDICT_* (if present)
--     3. Drops legacy VW_IT_FIELD_RECORDS_DETAIL / PKG_INFOTRACK (re-run 03 & 19 after)
--     4. Seeds corporate sicil users: 184575 (ADMIN), 184844 (GENERAL_USER), 062850 (NORMAL_USER)
--
-- Deploy-time schema selector:
--   DEFINE SIZ_SCHEMA = YOUR_SCHEMA
--   @database/21_migration_rename_it_to_siz_and_users.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');

    PROCEDURE rename_if_needed(p_old VARCHAR2, p_new VARCHAR2, p_quoted BOOLEAN DEFAULT FALSE) IS
        v_old_cnt NUMBER;
        v_new_cnt NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_old_cnt FROM all_tables WHERE owner = v_owner AND table_name = p_old;
        SELECT COUNT(*) INTO v_new_cnt FROM all_tables WHERE owner = v_owner AND table_name = p_new;
        IF v_old_cnt > 0 AND v_new_cnt = 0 THEN
            IF p_quoted THEN
                EXECUTE IMMEDIATE 'ALTER TABLE "' || p_old || '" RENAME TO "' || p_new || '"';
            ELSE
                EXECUTE IMMEDIATE 'ALTER TABLE ' || p_old || ' RENAME TO ' || p_new;
            END IF;
        END IF;
    END;
BEGIN
    rename_if_needed('IT_APP_CONFIG',         'SIZ_APP_CONFIG');
    rename_if_needed('IT_AUTH_SESSION',       'SIZ_AUTH_SESSION');
    rename_if_needed('IT_DROPDOWN_ITEM',      'SIZ_DROPDOWN_ITEM');
    rename_if_needed('IT_FIELD_PHOTO',        'SIZ_FIELD_PHOTO');
    rename_if_needed('IT_FIELD_RECORD',       'SIZ_FIELD_RECORD');
    rename_if_needed('IT_FIELD_RECORD_VALUE', 'SIZ_FIELD_RECORD_VALUE');
    rename_if_needed('IT_ORG_UNIT',           'SIZ_ORG_UNIT');
    rename_if_needed('IT_RECORD_STATUS',      'SIZ_RECORD_STATUS');
    rename_if_needed('IT_ROLE',               'SIZ_ROLE');
    rename_if_needed('IT_SMS_OTP',            'SIZ_SMS_OTP');
    rename_if_needed('IT_SYSTEM_LOG',         'SIZ_SYSTEM_LOG');
    rename_if_needed('IT_TASK_DEFINITION',    'SIZ_TASK_DEFINITION');
    rename_if_needed('IT_TASK_FIELD',         'SIZ_TASK_FIELD');
    rename_if_needed('IT_TASK_ROLE_ACCESS',   'SIZ_TASK_ROLE_ACCESS');
    rename_if_needed('IT_TASK_TYPE',          'SIZ_TASK_TYPE');
    rename_if_needed('IT_USER_CONFIG',        'SIZ_USER_CONFIG');
    rename_if_needed('IT_USER_ROLE_SCOPE',    'SIZ_USER_ROLE_SCOPE');

    rename_if_needed('OpenIddictApplications',   'SIZ_OPENIDDICT_APPLICATIONS',   TRUE);
    rename_if_needed('OpenIddictScopes',         'SIZ_OPENIDDICT_SCOPES',         TRUE);
    rename_if_needed('OpenIddictAuthorizations', 'SIZ_OPENIDDICT_AUTHORIZATIONS', TRUE);
    rename_if_needed('OpenIddictTokens',         'SIZ_OPENIDDICT_TOKENS',         TRUE);

    BEGIN EXECUTE IMMEDIATE 'DROP VIEW VW_IT_FIELD_RECORDS_DETAIL'; EXCEPTION WHEN OTHERS THEN NULL; END;
    BEGIN EXECUTE IMMEDIATE 'DROP PACKAGE PKG_INFOTRACK'; EXCEPTION WHEN OTHERS THEN NULL; END;
END;
/

-- Seed corporate sicil users: 184575 (ADMIN), 184844 (GENERAL_USER), 062850 (NORMAL_USER)
MERGE INTO SIZ_USER_ROLE_SCOPE t USING (
    SELECT '184575' AS USERNAME, 1 AS ROLE_ID, 1   AS ORG_UNIT_ID FROM DUAL UNION ALL
    SELECT '184844',             2,            1                  FROM DUAL UNION ALL
    SELECT '062850',             3,            101                FROM DUAL
) s ON (UPPER(t.USERNAME) = UPPER(s.USERNAME) AND t.ROLE_ID = s.ROLE_ID AND t.ORG_UNIT_ID = s.ORG_UNIT_ID)
WHEN NOT MATCHED THEN
    INSERT (USERNAME, ROLE_ID, ORG_UNIT_ID) VALUES (s.USERNAME, s.ROLE_ID, s.ORG_UNIT_ID);

MERGE INTO SIZ_USER_CONFIG t USING (
    SELECT '184575' AS USERNAME, 1 AS SHOW_DEBUG_TABS, 'Kurumsal Admin (184575) — tüm yetkiler ve debug açık' AS NOTES FROM DUAL
) s ON (UPPER(t.USERNAME) = UPPER(s.USERNAME))
WHEN NOT MATCHED THEN
    INSERT (USERNAME, SHOW_DEBUG_TABS, NOTES) VALUES (s.USERNAME, s.SHOW_DEBUG_TABS, s.NOTES);

MERGE INTO SIZ_APP_CONFIG t USING (
    SELECT 'AUTH_ACCESS_TOKEN_MINUTES' AS CONFIG_KEY, '30' AS CONFIG_VALUE, 'INT' AS VALUE_TYPE, 'AUTH' AS CATEGORY, 'OAuth 2.0 Access Token geçerlilik süresi (dakika, varsayılan 30 dk).'                       AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'AUTH_REFRESH_TOKEN_HOURS',                '16',                 'INT',               'AUTH',             'OAuth 2.0 Refresh Token ve çevrimdışı oturum geçerlilik süresi (saat, varsayılan 16 saat).'                 FROM DUAL
) s ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
