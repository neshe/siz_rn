-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 18: Oracle PL/SQL Business Logic Package (PKG_SIZ)
--   Moves core data-intensive & authorization logic from .NET API into Oracle:
--     - Part 1: GET_NEARBY_RECORDS (Role/Org CONNECT BY scope + Task access + SQL Haversine + LIMIT)
--     - Part 2: SOFT_DELETE_RECORD (Atomic owner / in-scope Admin soft-delete)
--     - Part 4: FORMAT_DROPDOWN_PATH_LABEL (Oracle JSON_TABLE + LISTAGG label builder)
--     - Part 5: VERIFY_SMS_OTP (Atomic SELECT FOR UPDATE OTP verification + session creation)
--     - Part 6A: INSERT_TELEMETRY_BATCH_JSON (Single-call JSON_TABLE MERGE with ANDROID/IOS/API)
--     - Part 7: GET_USER_BOOTSTRAP (Single-call user profile, CONNECT BY orgs, allowed tasks/fields/types)
--     - Part 8: VALIDATE_FIELD_RECORD (Server-side task/permission/photo/required/range validation,
--               controlled by SIZ_APP_CONFIG.SERVER_VALIDATION_MODE = 'WARN' | 'STRICT', default 'WARN')
--
-- Safe/Idempotent: CREATE OR REPLACE PACKAGE + MERGE INTO SIZ_APP_CONFIG.
-- Requires: Oracle 19c+ and migrations 01..17 applied.
-- =============================================================================

-- 1. Seed SERVER_VALIDATION_MODE config key (default: 'WARN')
MERGE INTO SIZ_APP_CONFIG t USING (
    SELECT
        'SERVER_VALIDATION_MODE' AS CONFIG_KEY,
        'WARN'                   AS CONFIG_VALUE,
        'STRING'                 AS VALUE_TYPE,
        'VALIDATION'             AS CATEGORY,
        'Server-side dynamic record validation mode: WARN (accept & log to SIZ_SYSTEM_LOG) or STRICT (reject with 400).' AS DESCRIPTION
    FROM DUAL
) s ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;

-- 2. Package Specification
CREATE OR REPLACE PACKAGE PKG_SIZ AS

    -- Part 4: Extract human-readable 'Level 1 > Level 2 > ...' label from DROPDOWN_PATH_JSON
    FUNCTION FORMAT_DROPDOWN_PATH_LABEL (
        p_dropdown_path_json IN CLOB,
        p_task_name          IN VARCHAR2 DEFAULT NULL
    ) RETURN VARCHAR2;

    -- Part 1 helper: Great-circle distance in meters
    FUNCTION HAVERSINE_METERS (
        p_lat1 IN NUMBER,
        p_lon1 IN NUMBER,
        p_lat2 IN NUMBER,
        p_lon2 IN NUMBER
    ) RETURN NUMBER DETERMINISTIC;

    -- Part 1 & Part 4: Role/Org/Task scoped nearby records with SQL Haversine & LIMIT
    PROCEDURE GET_NEARBY_RECORDS (
        p_username      IN  VARCHAR2,
        p_latitude      IN  NUMBER,
        p_longitude     IN  NUMBER,
        p_radius_meters IN  NUMBER,
        p_limit         IN  NUMBER DEFAULT 200,
        o_records       OUT SYS_REFCURSOR
    );

    -- Part 2: Atomic ownership / in-scope Admin soft-delete
    PROCEDURE SOFT_DELETE_RECORD (
        p_record_guid    IN  VARCHAR2,
        p_username       IN  VARCHAR2,
        o_status         OUT VARCHAR2, -- 'DELETED' | 'FORBIDDEN' | 'NOT_FOUND'
        o_owner_username OUT VARCHAR2
    );

    -- Part 5: Atomic SMS OTP verification (SELECT ... FOR UPDATE) + session creation
    PROCEDURE VERIFY_SMS_OTP (
        p_otp_id         IN  VARCHAR2,
        p_username       IN  VARCHAR2,
        p_otp_hash       IN  VARCHAR2,
        p_device_id      IN  VARCHAR2,
        p_session_guid   IN  VARCHAR2,
        p_validity_hours IN  NUMBER DEFAULT 16,
        p_max_attempts   IN  NUMBER DEFAULT 5,
        o_status         OUT VARCHAR2, -- 'OK' | 'NOT_FOUND' | 'ALREADY_USED' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'INVALID_CODE'
        o_phone_number   OUT VARCHAR2,
        o_expires_at     OUT TIMESTAMP WITH TIME ZONE
    );

    -- Part 6A: Single-call JSON_TABLE batch insert for mobile/API telemetry
    PROCEDURE INSERT_TELEMETRY_BATCH_JSON (
        p_logs_json      IN  CLOB,
        o_accepted_count OUT NUMBER
    );

    -- Part 7: Single-call user-scoped bootstrap (only accessible tasks, fields, task types & org scope)
    PROCEDURE GET_USER_BOOTSTRAP (
        p_username           IN  VARCHAR2,
        o_profile            OUT SYS_REFCURSOR,
        o_allowed_orgs       OUT SYS_REFCURSOR,
        o_allowed_view_tasks OUT SYS_REFCURSOR,
        o_task_types         OUT SYS_REFCURSOR,
        o_tasks              OUT SYS_REFCURSOR,
        o_fields             OUT SYS_REFCURSOR
    );

    -- Part 8: Server-side validation (WARN default or STRICT via SIZ_APP_CONFIG.SERVER_VALIDATION_MODE)
    PROCEDURE VALIDATE_FIELD_RECORD (
        p_record_guid         IN  VARCHAR2,
        p_username            IN  VARCHAR2,
        p_task_id             IN  NUMBER,
        p_photo_count         IN  NUMBER,
        p_level1_item_id      IN  NUMBER,
        p_dynamic_values_json IN  CLOB,
        o_is_valid            OUT NUMBER,   -- 1 = allow save, 0 = reject (STRICT mode only)
        o_mode                OUT VARCHAR2, -- 'WARN' | 'STRICT'
        o_message             OUT VARCHAR2
    );

END PKG_SIZ;
/

-- 3. Package Body
CREATE OR REPLACE PACKAGE BODY PKG_SIZ AS

    FUNCTION FORMAT_DROPDOWN_PATH_LABEL (
        p_dropdown_path_json IN CLOB,
        p_task_name          IN VARCHAR2 DEFAULT NULL
    ) RETURN VARCHAR2 IS
        v_label VARCHAR2(1000);
    BEGIN
        IF p_dropdown_path_json IS NOT NULL AND DBMS_LOB.GETLENGTH(p_dropdown_path_json) > 2 THEN
            BEGIN
                SELECT LISTAGG(jt.item_name, ' > ') WITHIN GROUP (ORDER BY jt.rn)
                INTO v_label
                FROM JSON_TABLE(
                    p_dropdown_path_json,
                    '$[*]'
                    COLUMNS (
                        rn        FOR ORDINALITY,
                        item_name VARCHAR2(200) PATH '$.name'
                    )
                ) jt
                WHERE jt.item_name IS NOT NULL;
            EXCEPTION
                WHEN OTHERS THEN
                    v_label := NULL;
            END;
        END IF;

        IF v_label IS NOT NULL AND LENGTH(TRIM(v_label)) > 0 THEN
            RETURN v_label;
        END IF;

        IF p_task_name IS NOT NULL AND LENGTH(TRIM(p_task_name)) > 0 THEN
            RETURN TRIM(p_task_name);
        END IF;

        RETURN 'Kayıt';
    END FORMAT_DROPDOWN_PATH_LABEL;

    FUNCTION HAVERSINE_METERS (
        p_lat1 IN NUMBER,
        p_lon1 IN NUMBER,
        p_lat2 IN NUMBER,
        p_lon2 IN NUMBER
    ) RETURN NUMBER DETERMINISTIC IS
        c_pi    CONSTANT NUMBER := 3.14159265358979323846;
        c_earth CONSTANT NUMBER := 6371000.0;
        v_dlat  NUMBER;
        v_dlon  NUMBER;
        v_a     NUMBER;
    BEGIN
        IF p_lat1 IS NULL OR p_lon1 IS NULL OR p_lat2 IS NULL OR p_lon2 IS NULL THEN
            RETURN NULL;
        END IF;
        v_dlat := (p_lat2 - p_lat1) * c_pi / 180.0;
        v_dlon := (p_lon2 - p_lon1) * c_pi / 180.0;
        v_a := POWER(SIN(v_dlat / 2.0), 2)
             + COS(p_lat1 * c_pi / 180.0) * COS(p_lat2 * c_pi / 180.0) * POWER(SIN(v_dlon / 2.0), 2);
        v_a := LEAST(1.0, GREATEST(0.0, v_a));
        RETURN c_earth * 2.0 * ATAN2(SQRT(v_a), SQRT(1.0 - v_a));
    END HAVERSINE_METERS;

    PROCEDURE GET_NEARBY_RECORDS (
        p_username      IN  VARCHAR2,
        p_latitude      IN  NUMBER,
        p_longitude     IN  NUMBER,
        p_radius_meters IN  NUMBER,
        p_limit         IN  NUMBER DEFAULT 200,
        o_records       OUT SYS_REFCURSOR
    ) IS
        v_user           VARCHAR2(100) := NVL(NULLIF(TRIM(p_username), ''), 'TEST_USER');
        v_has_scope      NUMBER := 0;
        v_role_id        NUMBER;
        v_org_unit_id    NUMBER;
        v_can_view_all   NUMBER := 1;
        v_has_center     NUMBER := 0;
        v_min_lat        NUMBER := -90;
        v_max_lat        NUMBER := 90;
        v_min_lon        NUMBER := -180;
        v_max_lon        NUMBER := 180;
        v_lat_deg        NUMBER;
        v_lon_deg        NUMBER;
        v_cos_lat        NUMBER;
        v_limit          NUMBER := LEAST(500, GREATEST(1, NVL(p_limit, 200)));
    BEGIN
        BEGIN
            SELECT r.ID, o.ID, r.CAN_VIEW_ALL_IN_SCOPE
            INTO v_role_id, v_org_unit_id, v_can_view_all
            FROM SIZ_USER_ROLE_SCOPE urs
            INNER JOIN SIZ_ROLE r ON r.ID = urs.ROLE_ID AND r.IS_ACTIVE = 1
            INNER JOIN SIZ_ORG_UNIT o ON o.ID = urs.ORG_UNIT_ID AND o.IS_ACTIVE = 1
            WHERE UPPER(urs.USERNAME) = UPPER(v_user)
              AND urs.IS_ACTIVE = 1
            FETCH FIRST 1 ROWS ONLY;
            v_has_scope := 1;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                v_has_scope := 0;
                v_can_view_all := 1;
        END;

        IF p_latitude IS NOT NULL AND p_longitude IS NOT NULL AND NVL(p_radius_meters, 0) > 0 THEN
            v_has_center := 1;
            v_lat_deg := p_radius_meters / 111320.0;
            v_cos_lat := GREATEST(0.1, COS(p_latitude * 3.14159265358979323846 / 180.0));
            v_lon_deg := p_radius_meters / (111320.0 * v_cos_lat);
            v_min_lat := p_latitude - v_lat_deg;
            v_max_lat := p_latitude + v_lat_deg;
            v_min_lon := p_longitude - v_lon_deg;
            v_max_lon := p_longitude + v_lon_deg;
        END IF;

        OPEN o_records FOR
            WITH allowed_orgs AS (
                SELECT ID
                FROM SIZ_ORG_UNIT
                WHERE IS_ACTIVE = 1
                  AND v_has_scope = 1
                START WITH ID = v_org_unit_id
                CONNECT BY PRIOR ID = PARENT_ID
            ),
            allowed_tasks AS (
                SELECT DISTINCT TASK_ID
                FROM SIZ_TASK_ROLE_ACCESS
                WHERE v_has_scope = 1
                  AND ROLE_ID = v_role_id
                  AND CAN_VIEW = 1
                  AND (ORG_UNIT_ID IS NULL OR ORG_UNIT_ID = v_org_unit_id)
            ),
            base_rows AS (
                SELECT
                    r.RECORD_GUID                      AS RecordGuid,
                    r.USERNAME                         AS Username,
                    r.TASK_ID                          AS TaskId,
                    r.TASK_TYPE_CODE                   AS TaskTypeCode,
                    r.TASK_NAME                        AS TaskName,
                    r.ORG_UNIT_ID                      AS OrgUnitId,
                    r.LEVEL1_ITEM_ID                   AS Level1ItemId,
                    r.LEVEL2_ITEM_ID                   AS Level2ItemId,
                    r.LEVEL3_ITEM_ID                   AS Level3ItemId,
                    r.SELECTED_ITEM_ID                 AS SelectedItemId,
                    PKG_SIZ.FORMAT_DROPDOWN_PATH_LABEL(r.DROPDOWN_PATH_JSON, r.TASK_NAME) AS DropdownPathLabel,
                    r.DROPDOWN_PATH_JSON               AS DropdownPathJson,
                    r.DYNAMIC_VALUES_JSON              AS DynamicValuesJson,
                    NVL(r.NOTES, '')                   AS Notes,
                    NVL(r.AMOUNT, 1)                   AS Amount,
                    r.ESTIMATED_COST                   AS EstimatedCost,
                    NVL(r.CURRENCY_CODE, 'USD')        AS CurrencyCode,
                    NVL(r.GEOMETRY_TYPE, 'POINT')      AS GeometryType,
                    r.GEOMETRY_WKT                     AS GeometryWkt,
                    r.LATITUDE                         AS Latitude,
                    r.LONGITUDE                        AS Longitude,
                    r.ACCURACY_METERS                  AS AccuracyMeters,
                    NVL(r.LOCATION_SOURCE, 'LIVE_GPS') AS LocationSource,
                    r.RECOVERY_LATITUDE                AS RecoveryLatitude,
                    r.RECOVERY_LONGITUDE               AS RecoveryLongitude,
                    r.RECOVERY_ACCURACY_METERS         AS RecoveryAccuracyMeters,
                    r.CAPTURED_AT                      AS CapturedAt,
                    r.SYNCED_AT                        AS SyncedAtUtc,
                    NVL(r.STATUS, 'SUBMITTED')         AS Status,
                    (SELECT COUNT(*) FROM SIZ_FIELD_PHOTO p
                      WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PhotoCount,
                    CASE
                        WHEN v_has_center = 1 THEN
                            ROUND(PKG_SIZ.HAVERSINE_METERS(p_latitude, p_longitude, r.LATITUDE, r.LONGITUDE), 1)
                        ELSE NULL
                    END AS DistanceMeters
                FROM SIZ_FIELD_RECORD r
                WHERE r.IS_DELETED = 0
                  AND r.LATITUDE IS NOT NULL
                  AND r.LONGITUDE IS NOT NULL
                  AND (v_has_center = 0 OR (r.LATITUDE BETWEEN v_min_lat AND v_max_lat
                                        AND r.LONGITUDE BETWEEN v_min_lon AND v_max_lon))
                  AND (
                        UPPER(r.USERNAME) = UPPER(v_user)
                        OR (
                            v_can_view_all = 1
                            AND (
                                v_has_scope = 0
                                OR NVL(
                                    r.ORG_UNIT_ID,
                                    (SELECT urs2.ORG_UNIT_ID FROM SIZ_USER_ROLE_SCOPE urs2
                                      WHERE UPPER(urs2.USERNAME) = UPPER(r.USERNAME)
                                        AND urs2.IS_ACTIVE = 1
                                      FETCH FIRST 1 ROWS ONLY)
                                ) IN (SELECT ID FROM allowed_orgs)
                                OR (r.ORG_UNIT_ID IS NULL AND v_org_unit_id = 1)
                            )
                            AND (v_has_scope = 0 OR r.TASK_ID IS NULL OR r.TASK_ID IN (SELECT TASK_ID FROM allowed_tasks))
                        )
                  )
            )
            SELECT *
            FROM base_rows
            WHERE v_has_center = 0 OR DistanceMeters <= p_radius_meters
            ORDER BY
                CASE WHEN v_has_center = 1 THEN DistanceMeters ELSE NULL END ASC NULLS LAST,
                CapturedAt DESC
            FETCH FIRST v_limit ROWS ONLY;
    END GET_NEARBY_RECORDS;

    PROCEDURE SOFT_DELETE_RECORD (
        p_record_guid    IN  VARCHAR2,
        p_username       IN  VARCHAR2,
        o_status         OUT VARCHAR2,
        o_owner_username OUT VARCHAR2
    ) IS
        v_rec_org_id     NUMBER;
        v_is_allowed     NUMBER := 0;
        v_user_org_id    NUMBER;
        v_can_del_any    NUMBER := 0;
        v_in_subtree     NUMBER := 0;
    BEGIN
        BEGIN
            SELECT USERNAME, ORG_UNIT_ID
            INTO o_owner_username, v_rec_org_id
            FROM SIZ_FIELD_RECORD
            WHERE RECORD_GUID = p_record_guid
              AND IS_DELETED = 0
            FOR UPDATE;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                o_status := 'NOT_FOUND';
                o_owner_username := NULL;
                RETURN;
        END;

        IF UPPER(o_owner_username) = UPPER(NVL(p_username, '')) THEN
            v_is_allowed := 1;
        ELSE
            BEGIN
                SELECT r.CAN_DELETE_ANY_IN_SCOPE, o.ID
                INTO v_can_del_any, v_user_org_id
                FROM SIZ_USER_ROLE_SCOPE urs
                INNER JOIN SIZ_ROLE r ON r.ID = urs.ROLE_ID AND r.IS_ACTIVE = 1
                INNER JOIN SIZ_ORG_UNIT o ON o.ID = urs.ORG_UNIT_ID AND o.IS_ACTIVE = 1
                WHERE UPPER(urs.USERNAME) = UPPER(NVL(p_username, ''))
                  AND urs.IS_ACTIVE = 1
                FETCH FIRST 1 ROWS ONLY;

                IF v_can_del_any = 1 THEN
                    IF v_rec_org_id IS NULL THEN
                        v_is_allowed := 1;
                    ELSE
                        SELECT COUNT(*)
                        INTO v_in_subtree
                        FROM SIZ_ORG_UNIT
                        WHERE IS_ACTIVE = 1
                          AND ID = v_rec_org_id
                        START WITH ID = v_user_org_id
                        CONNECT BY PRIOR ID = PARENT_ID;

                        IF v_in_subtree > 0 THEN
                            v_is_allowed := 1;
                        END IF;
                    END IF;
                END IF;
            EXCEPTION
                WHEN NO_DATA_FOUND THEN
                    v_is_allowed := 0;
            END;
        END IF;

        IF v_is_allowed = 0 THEN
            ROLLBACK;
            o_status := 'FORBIDDEN';
            RETURN;
        END IF;

        UPDATE SIZ_FIELD_RECORD
        SET IS_DELETED = 1, DELETED_AT = SYSTIMESTAMP
        WHERE RECORD_GUID = p_record_guid AND IS_DELETED = 0;

        UPDATE SIZ_FIELD_PHOTO
        SET IS_DELETED = 1, DELETED_AT = SYSTIMESTAMP
        WHERE RECORD_GUID = p_record_guid AND IS_DELETED = 0;

        COMMIT;
        o_status := 'DELETED';
    END SOFT_DELETE_RECORD;

    PROCEDURE VERIFY_SMS_OTP (
        p_otp_id         IN  VARCHAR2,
        p_username       IN  VARCHAR2,
        p_otp_hash       IN  VARCHAR2,
        p_device_id      IN  VARCHAR2,
        p_session_guid   IN  VARCHAR2,
        p_validity_hours IN  NUMBER DEFAULT 16,
        p_max_attempts   IN  NUMBER DEFAULT 5,
        o_status         OUT VARCHAR2,
        o_phone_number   OUT VARCHAR2,
        o_expires_at     OUT TIMESTAMP WITH TIME ZONE
    ) IS
        v_db_hash      VARCHAR2(128);
        v_otp_exp      TIMESTAMP WITH TIME ZONE;
        v_verified_at  TIMESTAMP WITH TIME ZONE;
        v_attempts     NUMBER;
        v_max_att      NUMBER := GREATEST(1, NVL(p_max_attempts, 5));
        v_val_hrs      NUMBER := GREATEST(1, NVL(p_validity_hours, 16));
    BEGIN
        BEGIN
            SELECT OTP_HASH, EXPIRES_AT, VERIFIED_AT, ATTEMPT_COUNT, PHONE_NUMBER
            INTO v_db_hash, v_otp_exp, v_verified_at, v_attempts, o_phone_number
            FROM SIZ_SMS_OTP
            WHERE OTP_ID = p_otp_id
              AND UPPER(USERNAME) = UPPER(p_username)
            FOR UPDATE;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                o_status := 'NOT_FOUND';
                RETURN;
        END;

        IF v_verified_at IS NOT NULL THEN
            ROLLBACK;
            o_status := 'ALREADY_USED';
            RETURN;
        END IF;

        IF v_otp_exp < SYSTIMESTAMP THEN
            ROLLBACK;
            o_status := 'EXPIRED';
            RETURN;
        END IF;

        IF v_attempts >= v_max_att THEN
            ROLLBACK;
            o_status := 'TOO_MANY_ATTEMPTS';
            RETURN;
        END IF;

        IF v_db_hash <> p_otp_hash THEN
            UPDATE SIZ_SMS_OTP
            SET ATTEMPT_COUNT = ATTEMPT_COUNT + 1
            WHERE OTP_ID = p_otp_id;
            COMMIT;
            o_status := 'INVALID_CODE';
            RETURN;
        END IF;

        UPDATE SIZ_SMS_OTP
        SET VERIFIED_AT = SYSTIMESTAMP
        WHERE OTP_ID = p_otp_id;

        o_expires_at := SYSTIMESTAMP + NUMTODSINTERVAL(v_val_hrs, 'HOUR');

        INSERT INTO SIZ_AUTH_SESSION (
            SESSION_GUID, USERNAME, DISPLAY_NAME, PHONE_NUMBER, DEVICE_ID, EXPIRES_AT
        ) VALUES (
            p_session_guid, p_username, p_username, o_phone_number, p_device_id, o_expires_at
        );

        COMMIT;
        o_status := 'OK';
    END VERIFY_SMS_OTP;

    PROCEDURE INSERT_TELEMETRY_BATCH_JSON (
        p_logs_json      IN  CLOB,
        o_accepted_count OUT NUMBER
    ) IS
    BEGIN
        IF p_logs_json IS NULL OR DBMS_LOB.GETLENGTH(p_logs_json) < 2 THEN
            o_accepted_count := 0;
            RETURN;
        END IF;

        MERGE INTO SIZ_SYSTEM_LOG t
        USING (
            SELECT
                jt.log_guid,
                CASE WHEN UPPER(jt.src) IN ('ANDROID', 'IOS', 'API') THEN UPPER(jt.src) ELSE 'ANDROID' END AS safe_source,
                CASE WHEN UPPER(jt.lyr) IN ('CRASH', 'OPERATIONAL', 'ANALYTICS', 'API') THEN UPPER(jt.lyr) ELSE 'OPERATIONAL' END AS safe_layer,
                CASE WHEN UPPER(jt.lvl) IN ('TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL') THEN UPPER(jt.lvl) ELSE 'INFO' END AS safe_level,
                SUBSTR(jt.category, 1, 64)       AS category,
                SUBSTR(jt.event_name, 1, 120)    AS event_name,
                SUBSTR(jt.message, 1, 2000)      AS message,
                jt.stack_trace,
                jt.payload_json,
                SUBSTR(jt.username, 1, 100)      AS username,
                SUBSTR(jt.device_id, 1, 128)     AS device_id,
                SUBSTR(jt.app_version, 1, 32)    AS app_version,
                SUBSTR(jt.os_version, 1, 64)     AS os_version,
                SUBSTR(jt.screen_name, 1, 64)    AS screen_name,
                SUBSTR(jt.correlation_id, 1, 64) AS correlation_id,
                SUBSTR(jt.http_method, 1, 12)    AS http_method,
                SUBSTR(jt.http_path, 1, 300)     AS http_path,
                jt.http_status_code,
                jt.duration_ms,
                NVL(
                    CASE
                        WHEN jt.occurred_at_str IS NOT NULL THEN
                            TO_TIMESTAMP_TZ(REPLACE(REPLACE(jt.occurred_at_str, 'T', ' '), 'Z', ' +00:00'), 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM')
                        ELSE SYSTIMESTAMP
                    END,
                    SYSTIMESTAMP
                ) AS occurred_at
            FROM JSON_TABLE(
                p_logs_json,
                '$[*]'
                COLUMNS (
                    log_guid         VARCHAR2(64)   PATH '$.logGuid',
                    src              VARCHAR2(20)   PATH '$.source',
                    lyr              VARCHAR2(20)   PATH '$.layer',
                    lvl              VARCHAR2(16)   PATH '$.logLevel',
                    category         VARCHAR2(128)  PATH '$.category',
                    event_name       VARCHAR2(256)  PATH '$.eventName',
                    message          VARCHAR2(4000) PATH '$.message',
                    stack_trace      CLOB           PATH '$.stackTrace',
                    payload_json     CLOB           PATH '$.payloadJson',
                    username         VARCHAR2(128)  PATH '$.username',
                    device_id        VARCHAR2(256)  PATH '$.deviceId',
                    app_version      VARCHAR2(64)   PATH '$.appVersion',
                    os_version       VARCHAR2(128)  PATH '$.osVersion',
                    screen_name      VARCHAR2(128)  PATH '$.screenName',
                    correlation_id   VARCHAR2(128)  PATH '$.correlationId',
                    http_method      VARCHAR2(20)   PATH '$.httpMethod',
                    http_path        VARCHAR2(500)  PATH '$.httpPath',
                    http_status_code NUMBER(10)     PATH '$.httpStatusCode',
                    duration_ms      NUMBER(12)     PATH '$.durationMs',
                    occurred_at_str  VARCHAR2(64)   PATH '$.occurredAt'
                )
            ) jt
            WHERE jt.log_guid IS NOT NULL
        ) s
        ON (t.LOG_GUID = s.log_guid)
        WHEN NOT MATCHED THEN
            INSERT (
                LOG_GUID, SOURCE, LAYER, LOG_LEVEL, CATEGORY, EVENT_NAME,
                MESSAGE, STACK_TRACE, PAYLOAD_JSON,
                USERNAME, DEVICE_ID, APP_VERSION, OS_VERSION, SCREEN_NAME,
                CORRELATION_ID, HTTP_METHOD, HTTP_PATH, HTTP_STATUS_CODE, DURATION_MS,
                OCCURRED_AT, RECEIVED_AT
            ) VALUES (
                s.log_guid, s.safe_source, s.safe_layer, s.safe_level, s.category, s.event_name,
                s.message, s.stack_trace, s.payload_json,
                s.username, s.device_id, s.app_version, s.os_version, s.screen_name,
                s.correlation_id, s.http_method, s.http_path, s.http_status_code, s.duration_ms,
                s.occurred_at, SYSTIMESTAMP
            );

        o_accepted_count := SQL%ROWCOUNT;
        COMMIT;
    END INSERT_TELEMETRY_BATCH_JSON;

    PROCEDURE GET_USER_BOOTSTRAP (
        p_username           IN  VARCHAR2,
        o_profile            OUT SYS_REFCURSOR,
        o_allowed_orgs       OUT SYS_REFCURSOR,
        o_allowed_view_tasks OUT SYS_REFCURSOR,
        o_task_types         OUT SYS_REFCURSOR,
        o_tasks              OUT SYS_REFCURSOR,
        o_fields             OUT SYS_REFCURSOR
    ) IS
        v_user           VARCHAR2(100) := NVL(NULLIF(TRIM(p_username), ''), 'TEST_USER');
        v_has_scope      NUMBER := 0;
        v_role_id        NUMBER;
        v_role_code      VARCHAR2(50)  := 'ADMIN';
        v_role_name      VARCHAR2(120) := 'Yönetici (Admin)';
        v_org_unit_id    NUMBER        := 1;
        v_org_scope_type VARCHAR2(20)  := 'GENEL';
        v_org_name       VARCHAR2(150) := 'Genel Merkez';
        v_can_view_all   NUMBER        := 1;
        v_can_del_any    NUMBER        := 0;
        v_show_debug     NUMBER        := NULL;
    BEGIN
        BEGIN
            SELECT
                r.ID, r.CODE, r.NAME, r.CAN_VIEW_ALL_IN_SCOPE, r.CAN_DELETE_ANY_IN_SCOPE, r.SHOW_DEBUG_TABS,
                o.ID, o.SCOPE_TYPE, o.NAME
            INTO
                v_role_id, v_role_code, v_role_name, v_can_view_all, v_can_del_any, v_show_debug,
                v_org_unit_id, v_org_scope_type, v_org_name
            FROM SIZ_USER_ROLE_SCOPE urs
            INNER JOIN SIZ_ROLE r ON r.ID = urs.ROLE_ID AND r.IS_ACTIVE = 1
            INNER JOIN SIZ_ORG_UNIT o ON o.ID = urs.ORG_UNIT_ID AND o.IS_ACTIVE = 1
            WHERE UPPER(urs.USERNAME) = UPPER(v_user)
              AND urs.IS_ACTIVE = 1
            FETCH FIRST 1 ROWS ONLY;
            v_has_scope := 1;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                v_has_scope := 0;
        END;

        -- Explicit per-user SIZ_USER_CONFIG overrides role SHOW_DEBUG_TABS if present
        BEGIN
            SELECT SHOW_DEBUG_TABS
            INTO v_show_debug
            FROM SIZ_USER_CONFIG
            WHERE UPPER(USERNAME) = UPPER(v_user)
            FETCH FIRST 1 ROWS ONLY;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN NULL;
            WHEN OTHERS THEN NULL;
        END;

        -- 1. Effective user access profile
        OPEN o_profile FOR
            SELECT
                v_user           AS Username,
                v_role_code      AS RoleCode,
                v_role_name      AS RoleName,
                v_org_unit_id    AS OrgUnitId,
                v_org_scope_type AS OrgUnitScopeType,
                v_org_name       AS OrgUnitName,
                v_can_view_all   AS CanViewAllInScope,
                v_can_del_any    AS CanDeleteAnyInScope,
                v_show_debug     AS ShowDebugTabs
            FROM DUAL;

        -- 2. Allowed Org Unit IDs (CONNECT BY subtree)
        OPEN o_allowed_orgs FOR
            SELECT ID AS OrgUnitId
            FROM SIZ_ORG_UNIT
            WHERE IS_ACTIVE = 1
              AND v_has_scope = 1
            START WITH ID = v_org_unit_id
            CONNECT BY PRIOR ID = PARENT_ID;

        -- 3. Allowed View Task IDs
        OPEN o_allowed_view_tasks FOR
            SELECT DISTINCT TASK_ID AS TaskId
            FROM SIZ_TASK_ROLE_ACCESS
            WHERE v_has_scope = 1
              AND ROLE_ID = v_role_id
              AND CAN_VIEW = 1
              AND (ORG_UNIT_ID IS NULL OR ORG_UNIT_ID = v_org_unit_id);

        -- 4. Relevant Task Types ONLY (those referenced by tasks the user can create or view)
        OPEN o_task_types FOR
            SELECT DISTINCT
                tt.ID         AS Id,
                tt.CODE       AS Code,
                tt.NAME       AS Name,
                tt.COLOR_HEX  AS ColorHex,
                NVL(tt.ICON_CODE, CASE WHEN UPPER(tt.CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END) AS IconCode,
                tt.SORT_ORDER AS SortOrder
            FROM SIZ_TASK_TYPE tt
            WHERE tt.IS_ACTIVE = 1
              AND (
                  v_has_scope = 0
                  OR EXISTS (
                      SELECT 1
                      FROM SIZ_TASK_DEFINITION t
                      INNER JOIN SIZ_TASK_ROLE_ACCESS tra
                          ON tra.TASK_ID = t.ID
                         AND tra.ROLE_ID = v_role_id
                         AND (tra.ORG_UNIT_ID IS NULL OR tra.ORG_UNIT_ID = v_org_unit_id)
                         AND (tra.CAN_CREATE = 1 OR tra.CAN_VIEW = 1)
                      WHERE t.IS_ACTIVE = 1
                        AND t.TASK_TYPE_ID = tt.ID
                  )
              )
            ORDER BY tt.SORT_ORDER ASC, tt.ID ASC;

        -- 5. Only Tasks the user can create (CAN_CREATE = 1)
        OPEN o_tasks FOR
            SELECT DISTINCT
                t.ID               AS Id,
                t.TASK_TYPE_ID     AS TaskTypeId,
                tt.CODE            AS TaskTypeCode,
                tt.NAME            AS TaskTypeName,
                tt.COLOR_HEX       AS TaskTypeColorHex,
                NVL(tt.ICON_CODE, CASE WHEN UPPER(tt.CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END) AS TaskTypeIconCode,
                t.CODE             AS Code,
                t.NAME             AS Name,
                t.DESCRIPTION      AS Description,
                t.MIN_PHOTO_COUNT  AS MinPhotoCount,
                t.SHOW_AMOUNT_COST AS ShowAmountCost,
                t.SORT_ORDER       AS SortOrder,
                CASE WHEN v_has_scope = 1 THEN NVL(tra.CAN_CREATE, 1) ELSE 1 END AS CanCreate,
                CASE WHEN v_has_scope = 1 THEN NVL(tra.CAN_VIEW, 1)   ELSE 1 END AS CanView
            FROM SIZ_TASK_DEFINITION t
            INNER JOIN SIZ_TASK_TYPE tt ON tt.ID = t.TASK_TYPE_ID AND tt.IS_ACTIVE = 1
            LEFT JOIN SIZ_TASK_ROLE_ACCESS tra
                ON v_has_scope = 1
               AND tra.TASK_ID = t.ID
               AND tra.ROLE_ID = v_role_id
               AND (tra.ORG_UNIT_ID IS NULL OR tra.ORG_UNIT_ID = v_org_unit_id)
            WHERE t.IS_ACTIVE = 1
              AND (v_has_scope = 0 OR (tra.ID IS NOT NULL AND tra.CAN_CREATE = 1))
            ORDER BY t.SORT_ORDER ASC, t.ID ASC;

        -- 6. Only Fields belonging to those accessible tasks!
        OPEN o_fields FOR
            SELECT
                f.ID                 AS Id,
                f.TASK_ID            AS TaskId,
                f.CODE               AS Code,
                f.LABEL              AS Label,
                f.FIELD_TYPE         AS FieldType,
                f.SORT_ORDER         AS SortOrder,
                f.IS_REQUIRED        AS IsRequired,
                f.PLACEHOLDER        AS Placeholder,
                f.DEFAULT_VALUE      AS DefaultValue,
                f.UNIT_LABEL         AS UnitLabel,
                f.DROPDOWN_ROOT_ID   AS DropdownRootId,
                f.OPTIONS_JSON       AS OptionsJson,
                f.PARENT_FIELD_ID    AS ParentFieldId,
                f.VISIBLE_WHEN_VALUE AS VisibleWhenValue,
                f.MIN_VALUE          AS MinValue,
                f.MAX_VALUE          AS MaxValue
            FROM SIZ_TASK_FIELD f
            WHERE f.IS_ACTIVE = 1
              AND f.TASK_ID IN (
                  SELECT t.ID
                  FROM SIZ_TASK_DEFINITION t
                  INNER JOIN SIZ_TASK_TYPE tt ON tt.ID = t.TASK_TYPE_ID AND tt.IS_ACTIVE = 1
                  LEFT JOIN SIZ_TASK_ROLE_ACCESS tra
                      ON v_has_scope = 1
                     AND tra.TASK_ID = t.ID
                     AND tra.ROLE_ID = v_role_id
                     AND (tra.ORG_UNIT_ID IS NULL OR tra.ORG_UNIT_ID = v_org_unit_id)
                  WHERE t.IS_ACTIVE = 1
                    AND (v_has_scope = 0 OR (tra.ID IS NOT NULL AND tra.CAN_CREATE = 1))
              )
            ORDER BY f.TASK_ID ASC, f.SORT_ORDER ASC, f.ID ASC;
    END GET_USER_BOOTSTRAP;

    PROCEDURE VALIDATE_FIELD_RECORD (
        p_record_guid         IN  VARCHAR2,
        p_username            IN  VARCHAR2,
        p_task_id             IN  NUMBER,
        p_photo_count         IN  NUMBER,
        p_level1_item_id      IN  NUMBER,
        p_dynamic_values_json IN  CLOB,
        o_is_valid            OUT NUMBER,
        o_mode                OUT VARCHAR2,
        o_message             OUT VARCHAR2
    ) IS
        v_mode            VARCHAR2(16) := 'WARN';
        v_min_photos      NUMBER := 1;
        v_task_active     NUMBER := 0;
        v_has_scope       NUMBER := 0;
        v_can_create      NUMBER := 1;
        v_role_id         NUMBER;
        v_org_unit_id     NUMBER;
        v_errors          VARCHAR2(3500) := '';
        v_parent_code     VARCHAR2(80);
        v_parent_val      VARCHAR2(1000);
        v_field_val       VARCHAR2(1000);
        v_num_val         NUMBER;
        v_visible         BOOLEAN;

        PROCEDURE append_err(p_txt IN VARCHAR2) IS
        BEGIN
            IF LENGTH(v_errors) > 0 THEN
                v_errors := SUBSTR(v_errors || ' | ' || p_txt, 1, 3500);
            ELSE
                v_errors := SUBSTR(p_txt, 1, 3500);
            END IF;
        END;

        FUNCTION get_json_field_val(p_code IN VARCHAR2) RETURN VARCHAR2 IS
            v_res VARCHAR2(1000);
        BEGIN
            IF p_dynamic_values_json IS NULL OR DBMS_LOB.GETLENGTH(p_dynamic_values_json) < 2 THEN
                RETURN NULL;
            END IF;
            BEGIN
                SELECT jt.val_text
                INTO v_res
                FROM JSON_TABLE(
                    p_dynamic_values_json,
                    '$[*]'
                    COLUMNS (
                        f_code   VARCHAR2(80)   PATH '$.fieldCode',
                        val_text VARCHAR2(1000) PATH '$.valueText'
                    )
                ) jt
                WHERE UPPER(jt.f_code) = UPPER(p_code)
                FETCH FIRST 1 ROWS ONLY;
                RETURN TRIM(v_res);
            EXCEPTION
                WHEN OTHERS THEN
                    RETURN NULL;
            END;
        END;
    BEGIN
        -- Read SERVER_VALIDATION_MODE from SIZ_APP_CONFIG (default: 'WARN')
        BEGIN
            SELECT UPPER(TRIM(CONFIG_VALUE))
            INTO v_mode
            FROM SIZ_APP_CONFIG
            WHERE CONFIG_KEY = 'SERVER_VALIDATION_MODE';
            IF v_mode NOT IN ('WARN', 'STRICT') THEN
                v_mode := 'WARN';
            END IF;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                v_mode := 'WARN';
        END;

        o_mode := v_mode;

        -- If legacy record without TASK_ID, skip task-specific checks
        IF p_task_id IS NULL OR p_task_id <= 0 THEN
            o_is_valid := 1;
            o_message := NULL;
            RETURN;
        END IF;

        -- 1. Check task definition exists & active
        BEGIN
            SELECT MIN_PHOTO_COUNT, IS_ACTIVE
            INTO v_min_photos, v_task_active
            FROM SIZ_TASK_DEFINITION
            WHERE ID = p_task_id;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                append_err('Görev tanımı bulunamadı (TASK_ID=' || p_task_id || ').');
                v_task_active := 0;
        END;

        IF v_task_active = 0 THEN
            append_err('Görev pasif durumda (TASK_ID=' || p_task_id || ').');
        END IF;

        -- 2. Check user has CAN_CREATE = 1 if user has an explicit role scope
        BEGIN
            SELECT r.ID, o.ID
            INTO v_role_id, v_org_unit_id
            FROM SIZ_USER_ROLE_SCOPE urs
            INNER JOIN SIZ_ROLE r ON r.ID = urs.ROLE_ID AND r.IS_ACTIVE = 1
            INNER JOIN SIZ_ORG_UNIT o ON o.ID = urs.ORG_UNIT_ID AND o.IS_ACTIVE = 1
            WHERE UPPER(urs.USERNAME) = UPPER(NVL(p_username, ''))
              AND urs.IS_ACTIVE = 1
            FETCH FIRST 1 ROWS ONLY;
            v_has_scope := 1;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                v_has_scope := 0;
        END;

        IF v_has_scope = 1 THEN
            SELECT COUNT(*)
            INTO v_can_create
            FROM SIZ_TASK_ROLE_ACCESS tra
            WHERE tra.TASK_ID = p_task_id
              AND tra.ROLE_ID = v_role_id
              AND tra.CAN_CREATE = 1
              AND (tra.ORG_UNIT_ID IS NULL OR tra.ORG_UNIT_ID = v_org_unit_id);

            IF v_can_create = 0 THEN
                append_err('Kullanıcının bu görev için kayıt oluşturma yetkisi yok (' || p_username || ').');
            END IF;
        END IF;

        -- 3. Check minimum photo count
        IF NVL(p_photo_count, 0) < NVL(v_min_photos, 1) THEN
            append_err('En az ' || v_min_photos || ' fotoğraf gerekli (gönderilen: ' || NVL(p_photo_count, 0) || ').');
        END IF;

        -- 4. Validate visible required fields & numeric ranges
        FOR fld IN (
            SELECT ID, CODE, LABEL, FIELD_TYPE, IS_REQUIRED, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE, MIN_VALUE, MAX_VALUE
            FROM SIZ_TASK_FIELD
            WHERE TASK_ID = p_task_id AND IS_ACTIVE = 1
            ORDER BY SORT_ORDER ASC, ID ASC
        ) LOOP
            v_visible := TRUE;
            IF fld.PARENT_FIELD_ID IS NOT NULL AND fld.VISIBLE_WHEN_VALUE IS NOT NULL THEN
                BEGIN
                    SELECT CODE INTO v_parent_code FROM SIZ_TASK_FIELD WHERE ID = fld.PARENT_FIELD_ID;
                    v_parent_val := get_json_field_val(v_parent_code);
                    IF v_parent_val IS NULL OR INSTR(UPPER(v_parent_val), UPPER(TRIM(fld.VISIBLE_WHEN_VALUE))) = 0 THEN
                        v_visible := FALSE;
                    END IF;
                EXCEPTION
                    WHEN NO_DATA_FOUND THEN
                        v_visible := FALSE;
                END;
            END IF;

            IF v_visible THEN
                v_field_val := get_json_field_val(fld.CODE);

                IF fld.IS_REQUIRED = 1 THEN
                    IF UPPER(fld.FIELD_TYPE) = 'CASCADING_DROPDOWN' THEN
                        IF NVL(p_level1_item_id, 0) <= 0 AND v_field_val IS NULL THEN
                            append_err('Zorunlu alan eksik: ' || fld.LABEL);
                        END IF;
                    ELSE
                        IF v_field_val IS NULL OR LENGTH(v_field_val) = 0 THEN
                            append_err('Zorunlu alan eksik: ' || fld.LABEL);
                        END IF;
                    END IF;
                END IF;

                IF UPPER(fld.FIELD_TYPE) = 'NUMBER' AND v_field_val IS NOT NULL THEN
                    BEGIN
                        v_num_val := TO_NUMBER(REPLACE(v_field_val, ',', '.'));
                        IF fld.MIN_VALUE IS NOT NULL AND v_num_val < fld.MIN_VALUE THEN
                            append_err(fld.LABEL || ' minimum değerin altında (' || fld.MIN_VALUE || ').');
                        END IF;
                        IF fld.MAX_VALUE IS NOT NULL AND v_num_val > fld.MAX_VALUE THEN
                            append_err(fld.LABEL || ' maksimum değerin üstünde (' || fld.MAX_VALUE || ').');
                        END IF;
                    EXCEPTION
                        WHEN VALUE_ERROR THEN
                            append_err(fld.LABEL || ' geçerli bir sayı değil.');
                    END;
                END IF;
            END IF;
        END LOOP;

        IF LENGTH(v_errors) = 0 THEN
            o_is_valid := 1;
            o_message := NULL;
            RETURN;
        END IF;

        o_message := v_errors;

        IF v_mode = 'STRICT' THEN
            o_is_valid := 0;
        ELSE
            -- WARN mode (default): accept record and log warning into SIZ_SYSTEM_LOG
            o_is_valid := 1;
            BEGIN
                INSERT INTO SIZ_SYSTEM_LOG (
                    LOG_GUID, SOURCE, LAYER, LOG_LEVEL, CATEGORY, EVENT_NAME,
                    MESSAGE, USERNAME, OCCURRED_AT, RECEIVED_AT
                ) VALUES (
                    LOWER(RAWTOHEX(SYS_GUID())), 'API', 'OPERATIONAL', 'WARN',
                    'SERVER_VALIDATION', 'field_record_validation_warning',
                    SUBSTR('[' || p_record_guid || '] ' || v_errors, 1, 2000),
                    SUBSTR(p_username, 1, 100), SYSTIMESTAMP, SYSTIMESTAMP
                );
            EXCEPTION
                WHEN OTHERS THEN NULL;
            END;
        END IF;
    END VALIDATE_FIELD_RECORD;

END PKG_SIZ;
/
