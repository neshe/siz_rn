-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 11: Unified Three-Layer Telemetry & API Log Table (SIZ_SYSTEM_LOG)
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_SYSTEM_LOG';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            CREATE TABLE SIZ_SYSTEM_LOG (
                LOG_GUID          VARCHAR2(36) PRIMARY KEY,
                SOURCE            VARCHAR2(20) NOT NULL,
                LAYER             VARCHAR2(20) NOT NULL,
                LOG_LEVEL         VARCHAR2(16) NOT NULL,
                CATEGORY          VARCHAR2(64) NULL,
                EVENT_NAME        VARCHAR2(120) NULL,
                MESSAGE           VARCHAR2(2000) NULL,
                STACK_TRACE       CLOB NULL,
                PAYLOAD_JSON      CLOB NULL,
                USERNAME          VARCHAR2(100) NULL,
                DEVICE_ID         VARCHAR2(128) NULL,
                APP_VERSION       VARCHAR2(32) NULL,
                OS_VERSION        VARCHAR2(64) NULL,
                SCREEN_NAME       VARCHAR2(64) NULL,
                CORRELATION_ID    VARCHAR2(64) NULL,
                HTTP_METHOD       VARCHAR2(12) NULL,
                HTTP_PATH         VARCHAR2(300) NULL,
                HTTP_STATUS_CODE  NUMBER(5) NULL,
                DURATION_MS       NUMBER(12) NULL,
                OCCURRED_AT       TIMESTAMP WITH TIME ZONE NOT NULL,
                RECEIVED_AT       TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
                CONSTRAINT CK_SIZ_SYSLOG_SRC   CHECK (SOURCE IN ('ANDROID', 'IOS', 'API')),
                CONSTRAINT CK_SIZ_SYSLOG_LAYER CHECK (LAYER IN ('CRASH', 'OPERATIONAL', 'ANALYTICS', 'API')),
                CONSTRAINT CK_SIZ_SYSLOG_LVL   CHECK (LOG_LEVEL IN ('TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL')),
                CONSTRAINT CK_SIZ_SYSLOG_JSON  CHECK (PAYLOAD_JSON IS NULL OR PAYLOAD_JSON IS JSON)
            )
        ]';

        EXECUTE IMMEDIATE 'CREATE INDEX IDX_SIZ_SYSLOG_LAYER_TIME ON SIZ_SYSTEM_LOG (LAYER, OCCURRED_AT DESC)';
        EXECUTE IMMEDIATE 'CREATE INDEX IDX_SIZ_SYSLOG_LEVEL_TIME ON SIZ_SYSTEM_LOG (LOG_LEVEL, OCCURRED_AT DESC)';
        EXECUTE IMMEDIATE 'CREATE INDEX IDX_SIZ_SYSLOG_USER_TIME  ON SIZ_SYSTEM_LOG (USERNAME, OCCURRED_AT DESC)';
    END IF;
END;
/

MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'TELEMETRY_ENABLED' AS CONFIG_KEY, 'true' AS CONFIG_VALUE, 'BOOL' AS VALUE_TYPE, 'TELEMETRY' AS CATEGORY,
           'Master switch for Android operational and crash telemetry collection.' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'TELEMETRY_MIN_LOG_LEVEL', 'INFO', 'STRING', 'TELEMETRY',
           'Minimum Android operational log level to record: DEBUG, INFO, WARN, ERROR.' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_ANALYTICS_ENABLED', 'true', 'BOOL', 'TELEMETRY',
           'Enable Layer 3 user behavior & input analytics events (screen flow, form timing, pin drag distance).' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_BATCH_SIZE', '100', 'INT', 'TELEMETRY',
           'Maximum number of telemetry records sent per GZIP batch upload.' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_LOCAL_MAX_ROWS', '2000', 'INT', 'TELEMETRY',
           'Ring-buffer cap for local Android SQLite app_telemetry_logs table.' FROM DUAL UNION ALL
    SELECT 'API_LOG_ENABLED', 'true', 'BOOL', 'TELEMETRY',
           'Enable asynchronous .NET 10 backend HTTP request & exception logging into SIZ_SYSTEM_LOG.' FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE, t.DESCRIPTION = s.DESCRIPTION, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
