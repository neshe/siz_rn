-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 20: OpenIddict OAuth 2.0 + PKCE Tables & Security Hardening
--   1. Adds FILE_SHA256 to SIZ_FIELD_PHOTO (verified photo upload integrity)
--   2. Adds IS_REVOKED / REVOKED_AT to SIZ_AUTH_SESSION (1-active-device enforcement)
--   3. Creates OpenIddict EF Core tables in Oracle (idempotent)
--   4. Seeds AUTH_SINGLE_ACTIVE_DEVICE and PHOTO_MAX_UPLOAD_MB in SIZ_APP_CONFIG
--
-- Safe/Idempotent: can be re-run safely on Oracle 19c+.
-- =============================================================================

-- 1. SIZ_FIELD_PHOTO.FILE_SHA256 & SIZ_AUTH_SESSION.IS_REVOKED / REVOKED_AT
DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_FIELD_PHOTO' AND column_name = 'FILE_SHA256';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_FIELD_PHOTO ADD (FILE_SHA256 VARCHAR2(64) NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_AUTH_SESSION' AND column_name = 'IS_REVOKED';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_AUTH_SESSION ADD (IS_REVOKED NUMBER(1) DEFAULT 0 NOT NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_AUTH_SESSION' AND column_name = 'REVOKED_AT';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_AUTH_SESSION ADD (REVOKED_AT TIMESTAMP WITH TIME ZONE NULL)';
    END IF;
END;
/

-- 2. OpenIddict EF Core Oracle Tables (standard quoted identifiers matching Oracle.EntityFrameworkCore)
DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_OPENIDDICT_APPLICATIONS';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE '
            CREATE TABLE "SIZ_OPENIDDICT_APPLICATIONS" (
                "Id"                    NVARCHAR2(450) NOT NULL PRIMARY KEY,
                "ApplicationType"       NVARCHAR2(50)  NULL,
                "ClientId"              NVARCHAR2(100) NULL,
                "ClientSecret"          NCLOB          NULL,
                "ClientType"            NVARCHAR2(50)  NULL,
                "ConcurrencyToken"      NVARCHAR2(50)  NULL,
                "ConsentType"           NVARCHAR2(50)  NULL,
                "DisplayName"           NCLOB          NULL,
                "DisplayNames"          NCLOB          NULL,
                "JsonWebKeySet"         NCLOB          NULL,
                "Permissions"           NCLOB          NULL,
                "PostLogoutRedirectUris" NCLOB         NULL,
                "Properties"            NCLOB          NULL,
                "RedirectUris"          NCLOB          NULL,
                "Requirements"          NCLOB          NULL,
                "Settings"              NCLOB          NULL
            )';
        EXECUTE IMMEDIATE 'CREATE UNIQUE INDEX "IX_SIZ_OPENIDDICT_APPLICATIONS_ClientId" ON "SIZ_OPENIDDICT_APPLICATIONS" ("ClientId")';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_OPENIDDICT_SCOPES';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE '
            CREATE TABLE "SIZ_OPENIDDICT_SCOPES" (
                "Id"               NVARCHAR2(450) NOT NULL PRIMARY KEY,
                "ConcurrencyToken" NVARCHAR2(50)  NULL,
                "Description"      NCLOB          NULL,
                "Descriptions"     NCLOB          NULL,
                "DisplayName"      NCLOB          NULL,
                "DisplayNames"     NCLOB          NULL,
                "Name"             NVARCHAR2(200) NULL,
                "Properties"       NCLOB          NULL,
                "Resources"        NCLOB          NULL
            )';
        EXECUTE IMMEDIATE 'CREATE UNIQUE INDEX "IX_SIZ_OPENIDDICT_SCOPES_Name" ON "SIZ_OPENIDDICT_SCOPES" ("Name")';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_OPENIDDICT_AUTHORIZATIONS';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE '
            CREATE TABLE "SIZ_OPENIDDICT_AUTHORIZATIONS" (
                "Id"               NVARCHAR2(450) NOT NULL PRIMARY KEY,
                "ApplicationId"    NVARCHAR2(450) NULL,
                "ConcurrencyToken" NVARCHAR2(50)  NULL,
                "CreationDate"     TIMESTAMP(7)   NULL,
                "Properties"       NCLOB          NULL,
                "Scopes"           NCLOB          NULL,
                "Status"           NVARCHAR2(50)  NULL,
                "Subject"          NVARCHAR2(400) NULL,
                "Type"             NVARCHAR2(50)  NULL,
                CONSTRAINT "FK_SIZ_OID_AUTH_APP" FOREIGN KEY ("ApplicationId") REFERENCES "SIZ_OPENIDDICT_APPLICATIONS" ("Id")
            )';
        EXECUTE IMMEDIATE 'CREATE INDEX "IX_SIZ_OID_AUTH_APP_SUB" ON "SIZ_OPENIDDICT_AUTHORIZATIONS" ("ApplicationId", "Status", "Subject", "Type")';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_OPENIDDICT_TOKENS';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE '
            CREATE TABLE "SIZ_OPENIDDICT_TOKENS" (
                "Id"               NVARCHAR2(450) NOT NULL PRIMARY KEY,
                "ApplicationId"    NVARCHAR2(450) NULL,
                "AuthorizationId"  NVARCHAR2(450) NULL,
                "ConcurrencyToken" NVARCHAR2(50)  NULL,
                "CreationDate"     TIMESTAMP(7)   NULL,
                "ExpirationDate"   TIMESTAMP(7)   NULL,
                "Payload"          NCLOB          NULL,
                "Properties"       NCLOB          NULL,
                "RedemptionDate"   TIMESTAMP(7)   NULL,
                "ReferenceId"      NVARCHAR2(100) NULL,
                "Status"           NVARCHAR2(50)  NULL,
                "Subject"          NVARCHAR2(400) NULL,
                "Type"             NVARCHAR2(150) NULL,
                CONSTRAINT "FK_SIZ_OID_TOK_APP"  FOREIGN KEY ("ApplicationId")   REFERENCES "SIZ_OPENIDDICT_APPLICATIONS" ("Id"),
                CONSTRAINT "FK_SIZ_OID_TOK_AUTH" FOREIGN KEY ("AuthorizationId") REFERENCES "SIZ_OPENIDDICT_AUTHORIZATIONS" ("Id")
            )';
        EXECUTE IMMEDIATE 'CREATE INDEX "IX_SIZ_OID_TOK_REFID" ON "SIZ_OPENIDDICT_TOKENS" ("ReferenceId")';
        EXECUTE IMMEDIATE 'CREATE INDEX "IX_SIZ_OID_TOK_APP_SUB" ON "SIZ_OPENIDDICT_TOKENS" ("ApplicationId", "Status", "Subject", "Type")';
    END IF;
END;
/

-- 3. Seed Security / Photo Upload Config Keys
MERGE INTO SIZ_APP_CONFIG t USING (
    SELECT 'AUTH_SINGLE_ACTIVE_DEVICE'  AS CONFIG_KEY, 'true' AS CONFIG_VALUE, 'BOOL' AS VALUE_TYPE, 'AUTH'  AS CATEGORY, 'true ise kullanıcı yeni cihazdan giriş yaptığında önceki cihazın oturumu/tokenları iptal edilir.' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'AUTH_ACCESS_TOKEN_MINUTES',                '30',                   'INT',                'AUTH',              'OAuth 2.0 Access Token geçerlilik süresi (dakika, varsayılan 30 dk).'                             FROM DUAL UNION ALL
    SELECT 'AUTH_REFRESH_TOKEN_HOURS',                 '16',                   'INT',                'AUTH',              'OAuth 2.0 Refresh Token ve çevrimdışı oturum geçerlilik süresi (saat, varsayılan 16 saat).'       FROM DUAL UNION ALL
    SELECT 'PHOTO_MAX_UPLOAD_MB',                      '10',                   'INT',                'PHOTO',             'Doğrulamalı fotoğraf yükleme ucu için maksimum dosya boyutu (MB).'                                FROM DUAL
) s ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
