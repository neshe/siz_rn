-- =============================================================================
-- ROTA — Migration 28: Corporate Oracle RBAC Integration
-- =============================================================================
-- Integrates ROTA user, role, permission, task-access, and geographic scope
-- directly with existing corporate Oracle tables:
--   * GISMASTER.USER_DEFINITIONS  (Users & ACC_STATE = 0 active check)
--   * GISMASTER.CITY_ATTRIBUTES   (Bölge COUNTY_ID & İl CITY_ID lookup)
--   * WEB_REPORT.MUDURLUK_LISTE   (Telekom Müdürlüğü MUDURLUK_ID lookup)
--   * WEB_REPORT.TTROLE           (ROTA Roles: 89901..89906)
--   * WEB_REPORT.TTRESOURCE       (ROTA Modules RESOURCETYPEID=1, Tasks RESOURCETYPEID=2)
--   * WEB_REPORT.TTRESOURCEACTION (Permissions matrix under APPLICATIONID = 89999)
--   * WEB_REPORT.TTUSERROLE       (User <-> Role <-> SCOPETYPE + SUBID)
--
-- Also upgrades ROTA.PKG_FIELD_TRACK with centralized CHECK_USER_ACCESS so
-- future DB/RBAC changes require ZERO .NET API or mobile APK rebuilds.
--
-- Compatible with Oracle Database 19c / 21c / 23ai. Idempotent.
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = ROTA;

-- -----------------------------------------------------------------------------
-- 1. Add SCOPE_TYPE column to FIELD_RECORD & FIBER_ENCLOSURE
--    (Disambiguates ORG_UNIT_ID = SUBID across Bölge/İl/Müdürlük/Türkiye)
-- -----------------------------------------------------------------------------
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIELD_RECORD' AND column_name = 'SCOPE_TYPE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_RECORD ADD (SCOPE_TYPE NUMBER(2) NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIBER_ENCLOSURE' AND column_name = 'SCOPE_TYPE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ENCLOSURE ADD (SCOPE_TYPE NUMBER(2) NULL)';
    END IF;
END;
/

-- -----------------------------------------------------------------------------
-- 2. Seed ROTA Roles into WEB_REPORT.TTROLE (ID range: 89901..89906)
-- -----------------------------------------------------------------------------
MERGE INTO WEB_REPORT.TTROLE t USING (
    SELECT 89901 AS ID, 'ROTA_ADMIN'           AS NAME FROM DUAL UNION ALL
    SELECT 89902,       'ROTA_BOLGE_MUDURU'           FROM DUAL UNION ALL
    SELECT 89903,       'ROTA_IL_MUDURU'              FROM DUAL UNION ALL
    SELECT 89904,       'ROTA_MUDURLUK_MUDURU'        FROM DUAL UNION ALL
    SELECT 89905,       'ROTA_SAHA_EKIBI'             FROM DUAL UNION ALL
    SELECT 89906,       'ROTA_FIBER_TECH'             FROM DUAL
) s ON (t.ID = s.ID)
WHEN MATCHED THEN
    UPDATE SET t.NAME = s.NAME
WHEN NOT MATCHED THEN
    INSERT (ID, NAME) VALUES (s.ID, s.NAME);

-- -----------------------------------------------------------------------------
-- 3. Seed ROTA Modules (RESOURCETYPEID=1) & Tasks (RESOURCETYPEID=2)
--    into WEB_REPORT.TTRESOURCE (ID range: 89901..89916)
-- -----------------------------------------------------------------------------
MERGE INTO WEB_REPORT.TTRESOURCE t USING (
    -- App Modules (RESOURCETYPEID = 1)
    SELECT 89901 AS ID, 'ROTA Saha Kayıtları'            AS NAME, 'Harita ve Saha Kayıt Modülü'    AS DESCRIPTION, 1 AS RESOURCETYPEID, 10 AS RESOURCEORDER, 'ROTA_FIELD_RECORD'   AS NAME_IN_APP, 'map'           AS ICONPATH FROM DUAL UNION ALL
    SELECT 89902,       'ROTA Fiber Ek ve ODF',                   'Fiber Ek Kutusu ve OFDC/OFSD',                  1,                   20,                  'ROTA_FIBER',                          'cable'                     FROM DUAL UNION ALL
    SELECT 89903,       'ROTA Test Sekmeleri (GNSS/Ağ)',          'GNSS ve Ağ Kalitesi Sekmeleri',                 1,                   30,                  'ROTA_DEBUG_TABS',                     'satellite-alt'             FROM DUAL UNION ALL
    SELECT 89904,       'ROTA Yönetim Paneli',                    'ROTA Konfigürasyon ve Yönetim',                 1,                   40,                  'ROTA_ADMIN',                          'tune'                      FROM DUAL UNION ALL
    -- Dynamic Tasks (RESOURCETYPEID = 2, NAME_IN_APP = ROTA.TASK_DEFINITION.CODE)
    SELECT 89911,       'Altyapı Arıza İş Emri',                  'ROTA Görev: TASK_INFRA_FAULT',                  2,                  110,                  'TASK_INFRA_FAULT',                    'build'                     FROM DUAL UNION ALL
    SELECT 89912,       'Saha Dolabı Denetimi',                   'ROTA Görev: TASK_CABINET_AUDIT',                2,                  120,                  'TASK_CABINET_AUDIT',                  'inventory'                 FROM DUAL UNION ALL
    SELECT 89913,       'Hızlı Saha Bilgi Girişi',                'ROTA Görev: TASK_QUICK_INFO',                   2,                  130,                  'TASK_QUICK_INFO',                     'info'                      FROM DUAL UNION ALL
    SELECT 89914,       'Kablo Hattı Güvenlik Denetimi',          'ROTA Görev: TASK_CABLE_AUDIT',                  2,                  140,                  'TASK_CABLE_AUDIT',                    'cable'                     FROM DUAL UNION ALL
    SELECT 89915,       'Direk Boyama / Bakım Formu',             'ROTA Görev: TASK_POLE_MAINT',                   2,                  150,                  'TASK_POLE_MAINT',                     'engineering'               FROM DUAL UNION ALL
    SELECT 89916,       'Vatandaş / Saha Bildirimi',              'ROTA Görev: TASK_CITIZEN_REPORT',               2,                  160,                  'TASK_CITIZEN_REPORT',                 'campaign'                  FROM DUAL
) s ON (t.ID = s.ID AND t.RESOURCETYPEID = s.RESOURCETYPEID)
WHEN MATCHED THEN
    UPDATE SET
        t.NAME          = s.NAME,
        t.DESCRIPTION   = s.DESCRIPTION,
        t.RESOURCEORDER = s.RESOURCEORDER,
        t.NAME_IN_APP   = s.NAME_IN_APP,
        t.ICONPATH      = s.ICONPATH
WHEN NOT MATCHED THEN
    INSERT (ID, NAME, DESCRIPTION, RESOURCETYPEID, RESOURCEORDER, NAME_IN_APP, ICONPATH)
    VALUES (s.ID, s.NAME, s.DESCRIPTION, s.RESOURCETYPEID, s.RESOURCEORDER, s.NAME_IN_APP, s.ICONPATH);

-- -----------------------------------------------------------------------------
-- 4. Seed Role -> Resource Permission Matrix in WEB_REPORT.TTRESOURCEACTION
--    APPLICATIONID = 89999
--    SCOPETYPE: 0:None, 1:Santral, 2:Il, 3:Bolge, 4:Turkiye, 5:Mudurluk
-- -----------------------------------------------------------------------------
MERGE INTO WEB_REPORT.TTRESOURCEACTION t USING (
    -- ROTA_ADMIN (89901): Full access including ROTA_FIBER & ROTA_DEBUG_TABS + all 6 tasks
    SELECT 89901 AS ROLEID, 89901 AS RESOURCEID, 1 AS READTT, 1 AS INSERTT, 1 AS UPDATETT, 1 AS DELETETT, 1 AS APPROVAL, 4 AS SCOPETYPE, 89999 AS APPLICATIONID FROM DUAL UNION ALL
    SELECT 89901,           89902,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89903,               1,           0,            0,             0,             0,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89904,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89911,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89912,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89913,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89914,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89915,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    SELECT 89901,           89916,               1,           1,            1,             1,             1,             4,              89999                FROM DUAL UNION ALL
    -- ROTA_BOLGE_MUDURU (89902): Scope=Bolge (3), view/delete/approve in scope + Fiber + all 6 tasks
    SELECT 89902,           89901,               1,           1,            1,             1,             1,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89902,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89911,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89912,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89913,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89914,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89915,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    SELECT 89902,           89916,               1,           1,            1,             0,             0,             3,              89999                FROM DUAL UNION ALL
    -- ROTA_IL_MUDURU (89903): Scope=Il (2), view/approve in scope + Fiber + 4 tasks
    SELECT 89903,           89901,               1,           1,            1,             0,             1,             2,              89999                FROM DUAL UNION ALL
    SELECT 89903,           89902,               1,           1,            1,             0,             0,             2,              89999                FROM DUAL UNION ALL
    SELECT 89903,           89911,               1,           1,            1,             0,             0,             2,              89999                FROM DUAL UNION ALL
    SELECT 89903,           89913,               1,           1,            1,             0,             0,             2,              89999                FROM DUAL UNION ALL
    SELECT 89903,           89915,               1,           1,            1,             0,             0,             2,              89999                FROM DUAL UNION ALL
    SELECT 89903,           89916,               1,           1,            1,             0,             0,             2,              89999                FROM DUAL UNION ALL
    -- ROTA_MUDURLUK_MUDURU (89904): Scope=Mudurluk (5), view/approve in scope + 4 tasks
    SELECT 89904,           89901,               1,           1,            1,             0,             1,             5,              89999                FROM DUAL UNION ALL
    SELECT 89904,           89911,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89904,           89913,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89904,           89915,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89904,           89916,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    -- ROTA_SAHA_EKIBI (89905): Scope=Mudurluk (5), own records + 4 tasks
    SELECT 89905,           89901,               0,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89905,           89912,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89905,           89913,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89905,           89914,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    SELECT 89905,           89916,               1,           1,            1,             0,             0,             5,              89999                FROM DUAL UNION ALL
    -- ROTA_FIBER_TECH (89906): Dedicated Fiber module access (add-on role)
    SELECT 89906,           89902,               1,           1,            1,             1,             0,             4,              89999                FROM DUAL
) s ON (
    t.ROLEID = s.ROLEID
    AND t.RESOURCEID = s.RESOURCEID
    AND t.APPLICATIONID = s.APPLICATIONID
    AND t.SCOPETYPE = s.SCOPETYPE
)
WHEN MATCHED THEN
    UPDATE SET
        t.READTT   = s.READTT,
        t.INSERTT  = s.INSERTT,
        t.UPDATETT = s.UPDATETT,
        t.DELETETT = s.DELETETT,
        t.APPROVAL = s.APPROVAL
WHEN NOT MATCHED THEN
    INSERT (ROLEID, RESOURCEID, READTT, INSERTT, EXECUTETT, EXPORT, APPROVAL, PRM1, PRM2, PRM3, UPDATETT, DELETETT, SCOPETYPE, APPLICATIONID)
    VALUES (s.ROLEID, s.RESOURCEID, s.READTT, s.INSERTT, 0, 0, s.APPROVAL, 0, 0, 0, s.UPDATETT, s.DELETETT, s.SCOPETYPE, s.APPLICATIONID);

-- -----------------------------------------------------------------------------
-- 5. Assign Admin Users (184575, 184844, 062850) to ROTA_ADMIN (89901)
--    in WEB_REPORT.TTUSERROLE with SCOPETYPE = 4 (Turkiye), SUBID = 0
-- -----------------------------------------------------------------------------
MERGE INTO WEB_REPORT.TTUSERROLE t USING (
    SELECT u.ID AS USERID, 89901 AS ROLEID, 0 AS SUBID, 4 AS SCOPETYPE
    FROM GISMASTER.USER_DEFINITIONS u
    WHERE TRIM(u.IDENTITY) IN ('184575', '184844', '062850')
) s ON (t.USERID = s.USERID AND t.ROLEID = s.ROLEID)
WHEN MATCHED THEN
    UPDATE SET t.SUBID = s.SUBID, t.SCOPETYPE = s.SCOPETYPE
WHEN NOT MATCHED THEN
    INSERT (USERID, ROLEID, SUBID, SCOPETYPE)
    VALUES (s.USERID, s.ROLEID, s.SUBID, s.SCOPETYPE);

COMMIT;

-- -----------------------------------------------------------------------------
-- 6. Upgrade ROTA.PKG_FIELD_TRACK with Centralized CHECK_USER_ACCESS
--    (Reads GISMASTER.USER_DEFINITIONS, CITY_ATTRIBUTES, WEB_REPORT.TT* & MUDURLUK_LISTE)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PACKAGE PKG_FIELD_TRACK AS
    c_app_id CONSTANT NUMBER := 89999;

    FUNCTION FORMAT_DROPDOWN_PATH_LABEL (
        p_dropdown_path_json IN CLOB,
        p_task_name          IN VARCHAR2 DEFAULT NULL
    ) RETURN VARCHAR2;

    FUNCTION HAVERSINE_METERS (
        p_lat1 IN NUMBER,
        p_lon1 IN NUMBER,
        p_lat2 IN NUMBER,
        p_lon2 IN NUMBER
    ) RETURN NUMBER DETERMINISTIC;

    -- Evaluates whether a record's (p_rec_scope_type, p_rec_sub_id) falls inside
    -- the user's corporate geographic scope (Turkiye=4 > Bolge=3 > Il=2 > Mudurluk=5).
    FUNCTION IS_SCOPE_MATCH (
        p_user_scope_type IN NUMBER,
        p_user_sub_id     IN NUMBER,
        p_rec_scope_type  IN NUMBER,
        p_rec_sub_id      IN NUMBER
    ) RETURN NUMBER;

    -- Centralized Corporate RBAC Check (Single Source of Truth for Auth + API)
    PROCEDURE CHECK_USER_ACCESS (
        p_username          IN  VARCHAR2,
        o_is_allowed        OUT NUMBER,
        o_deny_reason       OUT VARCHAR2,
        o_user_id           OUT NUMBER,
        o_display_name      OUT VARCHAR2,
        o_role_id           OUT NUMBER,
        o_role_code         OUT VARCHAR2,
        o_role_name         OUT VARCHAR2,
        o_scope_type        OUT NUMBER,
        o_scope_type_name   OUT VARCHAR2,
        o_sub_id            OUT NUMBER,
        o_scope_name        OUT VARCHAR2,
        o_can_view_all      OUT NUMBER,
        o_can_delete_any    OUT NUMBER,
        o_can_change_status OUT NUMBER,
        o_can_access_fiber  OUT NUMBER,
        o_show_debug_tabs   OUT NUMBER
    );

    PROCEDURE GET_NEARBY_RECORDS (
        p_username      IN  VARCHAR2,
        p_latitude      IN  NUMBER,
        p_longitude     IN  NUMBER,
        p_radius_meters IN  NUMBER,
        p_limit         IN  NUMBER DEFAULT 200,
        o_records       OUT SYS_REFCURSOR
    );

    PROCEDURE SOFT_DELETE_RECORD (
        p_record_guid    IN  VARCHAR2,
        p_username       IN  VARCHAR2,
        o_status         OUT VARCHAR2,
        o_owner_username OUT VARCHAR2
    );

    PROCEDURE UPDATE_RECORD_STATUS (
        p_record_guid   IN  VARCHAR2,
        p_username      IN  VARCHAR2,
        p_record_status IN  VARCHAR2,
        o_status        OUT VARCHAR2
    );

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
    );

    PROCEDURE INSERT_TELEMETRY_BATCH_JSON (
        p_logs_json      IN  CLOB,
        o_accepted_count OUT NUMBER
    );

    PROCEDURE GET_USER_BOOTSTRAP (
        p_username           IN  VARCHAR2,
        o_profile            OUT SYS_REFCURSOR,
        o_allowed_orgs       OUT SYS_REFCURSOR,
        o_allowed_view_tasks OUT SYS_REFCURSOR,
        o_task_types         OUT SYS_REFCURSOR,
        o_tasks              OUT SYS_REFCURSOR,
        o_fields             OUT SYS_REFCURSOR
    );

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
    );
END PKG_FIELD_TRACK;
/

CREATE OR REPLACE PACKAGE BODY PKG_FIELD_TRACK AS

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
                WHEN OTHERS THEN v_label := NULL;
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

    FUNCTION IS_SCOPE_MATCH (
        p_user_scope_type IN NUMBER,
        p_user_sub_id     IN NUMBER,
        p_rec_scope_type  IN NUMBER,
        p_rec_sub_id      IN NUMBER
    ) RETURN NUMBER IS
        v_cnt NUMBER := 0;
    BEGIN
        -- Turkiye (4) sees everything
        IF NVL(p_user_scope_type, 0) = 4 THEN
            RETURN 1;
        END IF;
        -- Legacy/unscoped record visible only to Turkiye
        IF p_rec_sub_id IS NULL THEN
            RETURN 0;
        END IF;
        -- Exact match on same scope level
        IF NVL(p_rec_scope_type, p_user_scope_type) = p_user_scope_type AND p_rec_sub_id = p_user_sub_id THEN
            RETURN 1;
        END IF;

        -- Bolge (3): SUBID = COUNTY_ID -> covers all CITY_IDs in COUNTY_ID + all MUDURLUK_IDs in those cities
        IF p_user_scope_type = 3 THEN
            IF NVL(p_rec_scope_type, 2) = 2 THEN
                SELECT COUNT(*) INTO v_cnt
                FROM GISMASTER.CITY_ATTRIBUTES ca
                WHERE ca.COUNTY_ID = p_user_sub_id
                  AND ca.CITY_ID = p_rec_sub_id;
                IF v_cnt > 0 THEN RETURN 1; END IF;
            END IF;
            IF NVL(p_rec_scope_type, 5) = 5 THEN
                SELECT COUNT(*) INTO v_cnt
                FROM WEB_REPORT.MUDURLUK_LISTE m
                INNER JOIN GISMASTER.CITY_ATTRIBUTES ca
                    ON UPPER(TRIM(ca.CITY_NAME)) = UPPER(TRIM(m.IL))
                WHERE ca.COUNTY_ID = p_user_sub_id
                  AND m.MUDURLUK_ID = p_rec_sub_id;
                IF v_cnt > 0 THEN RETURN 1; END IF;
            END IF;
        END IF;

        -- Il (2): SUBID = CITY_ID -> covers that CITY_ID + all MUDURLUK_IDs in that city
        IF p_user_scope_type = 2 THEN
            IF NVL(p_rec_scope_type, 5) = 5 THEN
                SELECT COUNT(*) INTO v_cnt
                FROM WEB_REPORT.MUDURLUK_LISTE m
                INNER JOIN GISMASTER.CITY_ATTRIBUTES ca
                    ON UPPER(TRIM(ca.CITY_NAME)) = UPPER(TRIM(m.IL))
                WHERE ca.CITY_ID = p_user_sub_id
                  AND m.MUDURLUK_ID = p_rec_sub_id;
                IF v_cnt > 0 THEN RETURN 1; END IF;
            END IF;
        END IF;

        RETURN 0;
    END IS_SCOPE_MATCH;

    PROCEDURE CHECK_USER_ACCESS (
        p_username          IN  VARCHAR2,
        o_is_allowed        OUT NUMBER,
        o_deny_reason       OUT VARCHAR2,
        o_user_id           OUT NUMBER,
        o_display_name      OUT VARCHAR2,
        o_role_id           OUT NUMBER,
        o_role_code         OUT VARCHAR2,
        o_role_name         OUT VARCHAR2,
        o_scope_type        OUT NUMBER,
        o_scope_type_name   OUT VARCHAR2,
        o_sub_id            OUT NUMBER,
        o_scope_name        OUT VARCHAR2,
        o_can_view_all      OUT NUMBER,
        o_can_delete_any    OUT NUMBER,
        o_can_change_status OUT NUMBER,
        o_can_access_fiber  OUT NUMBER,
        o_show_debug_tabs   OUT NUMBER
    ) IS
        v_user      VARCHAR2(100) := TRIM(NVL(p_username, ''));
        v_acc_state NUMBER;
        v_role_cnt  NUMBER := 0;
    BEGIN
        o_is_allowed        := 0;
        o_deny_reason       := NULL;
        o_user_id           := NULL;
        o_display_name      := v_user;
        o_role_id           := NULL;
        o_role_code         := 'NONE';
        o_role_name         := 'Yetkisiz';
        o_scope_type        := 0;
        o_scope_type_name   := 'NONE';
        o_sub_id            := 0;
        o_scope_name        := 'Tanımsız';
        o_can_view_all      := 0;
        o_can_delete_any    := 0;
        o_can_change_status := 0;
        o_can_access_fiber  := 0;
        o_show_debug_tabs   := 0;

        IF v_user IS NULL THEN
            o_deny_reason := 'Geçersiz kullanıcı sicil bilgisi.';
            RETURN;
        END IF;

        -- 1. Verify user exists in GISMASTER.USER_DEFINITIONS and ACC_STATE = 0 (Aktif)
        BEGIN
            SELECT u.ID, TRIM(u.NAME || ' ' || u.SURNAME), NVL(u.ACC_STATE, 0)
            INTO o_user_id, o_display_name, v_acc_state
            FROM GISMASTER.USER_DEFINITIONS u
            WHERE UPPER(TRIM(u.IDENTITY)) = UPPER(v_user)
            FETCH FIRST 1 ROWS ONLY;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                o_deny_reason := 'Kullanıcı kurumsal sistemde (USER_DEFINITIONS) tanımlı değil.';
                RETURN;
        END;

        IF v_acc_state <> 0 THEN
            o_deny_reason := 'Kullanıcı hesabı pasif durumda (ACC_STATE=' || v_acc_state || ').';
            RETURN;
        END IF;

        -- 2. Verify user has at least 1 active ROTA role (APPLICATIONID = 89999)
        SELECT COUNT(DISTINCT ur.ROLEID)
        INTO v_role_cnt
        FROM WEB_REPORT.TTUSERROLE ur
        INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
            ON ra.ROLEID = ur.ROLEID
           AND ra.APPLICATIONID = c_app_id
        WHERE ur.USERID = o_user_id;

        IF v_role_cnt = 0 THEN
            o_deny_reason := 'ROTA uygulaması için tanımlı rolünüz bulunmamaktadır. Yönetici ile iletişime geçin.';
            RETURN;
        END IF;

        -- 3. Resolve primary role & widest geographic scope (Turkiye=4 > Bolge=3 > Il=2 > Mudurluk=5 > Santral=1)
        SELECT ROLEID, ROLENAME, NVL(SCOPETYPE, 0), NVL(SUBID, 0)
        INTO o_role_id, o_role_name, o_scope_type, o_sub_id
        FROM (
            SELECT
                ur.ROLEID,
                r.NAME AS ROLENAME,
                NVL(ur.SCOPETYPE, 0) AS SCOPETYPE,
                NVL(ur.SUBID, 0)     AS SUBID,
                CASE NVL(ur.SCOPETYPE, 0)
                    WHEN 4 THEN 1
                    WHEN 3 THEN 2
                    WHEN 2 THEN 3
                    WHEN 5 THEN 4
                    WHEN 1 THEN 5
                    ELSE 9
                END AS scope_rank
            FROM WEB_REPORT.TTUSERROLE ur
            INNER JOIN WEB_REPORT.TTROLE r ON r.ID = ur.ROLEID
            WHERE ur.USERID = o_user_id
              AND EXISTS (
                  SELECT 1 FROM WEB_REPORT.TTRESOURCEACTION ra
                  WHERE ra.ROLEID = ur.ROLEID AND ra.APPLICATIONID = c_app_id
              )
            ORDER BY scope_rank ASC, ur.ROLEID ASC
        )
        WHERE ROWNUM = 1;

        o_role_code := UPPER(TRIM(o_role_name));

        -- 4. Aggregate module permissions across ALL of user's ROTA roles
        SELECT
            NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.READTT   ELSE 0 END), 0),
            NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.DELETETT ELSE 0 END), 0),
            NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.APPROVAL ELSE 0 END), 0),
            NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIBER'        THEN ra.READTT   ELSE 0 END), 0),
            NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_DEBUG_TABS'   THEN ra.READTT   ELSE 0 END), 0)
        INTO
            o_can_view_all,
            o_can_delete_any,
            o_can_change_status,
            o_can_access_fiber,
            o_show_debug_tabs
        FROM WEB_REPORT.TTUSERROLE ur
        INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
            ON ra.ROLEID = ur.ROLEID
           AND ra.APPLICATIONID = c_app_id
        INNER JOIN WEB_REPORT.TTRESOURCE res
            ON res.ID = ra.RESOURCEID
           AND res.RESOURCETYPEID = 1
        WHERE ur.USERID = o_user_id;

        -- 5. Resolve human-readable scope label from corporate geography tables
        o_scope_type_name := CASE o_scope_type
            WHEN 4 THEN 'GENEL'
            WHEN 3 THEN 'BOLGE'
            WHEN 2 THEN 'IL'
            WHEN 5 THEN 'MUDURLUK'
            WHEN 1 THEN 'SANTRAL'
            ELSE 'NONE'
        END;

        IF o_scope_type = 4 THEN
            o_scope_name := 'Türkiye (Genel)';
        ELSIF o_scope_type = 3 THEN
            BEGIN
                SELECT NVL(MAX(ca.COUNTY_NAME), 'Bölge #' || o_sub_id)
                INTO o_scope_name
                FROM GISMASTER.CITY_ATTRIBUTES ca
                WHERE ca.COUNTY_ID = o_sub_id;
            EXCEPTION WHEN OTHERS THEN
                o_scope_name := 'Bölge #' || o_sub_id;
            END;
        ELSIF o_scope_type = 2 THEN
            BEGIN
                SELECT NVL(MAX(ca.CITY_NAME), 'İl #' || o_sub_id)
                INTO o_scope_name
                FROM GISMASTER.CITY_ATTRIBUTES ca
                WHERE ca.CITY_ID = o_sub_id;
            EXCEPTION WHEN OTHERS THEN
                o_scope_name := 'İl #' || o_sub_id;
            END;
        ELSIF o_scope_type = 5 THEN
            BEGIN
                SELECT NVL(MAX(m.MUDURLUK), 'Müdürlük #' || o_sub_id)
                INTO o_scope_name
                FROM WEB_REPORT.MUDURLUK_LISTE m
                WHERE m.MUDURLUK_ID = o_sub_id;
            EXCEPTION WHEN OTHERS THEN
                o_scope_name := 'Müdürlük #' || o_sub_id;
            END;
        ELSE
            o_scope_name := 'Kapsam #' || o_sub_id;
        END IF;

        o_is_allowed := 1;
    END CHECK_USER_ACCESS;

    PROCEDURE GET_NEARBY_RECORDS (
        p_username      IN  VARCHAR2,
        p_latitude      IN  NUMBER,
        p_longitude     IN  NUMBER,
        p_radius_meters IN  NUMBER,
        p_limit         IN  NUMBER DEFAULT 200,
        o_records       OUT SYS_REFCURSOR
    ) IS
        v_user           VARCHAR2(100) := TRIM(NVL(p_username, ''));
        v_is_allowed     NUMBER := 0;
        v_deny_reason    VARCHAR2(400);
        v_user_id        NUMBER;
        v_display_name   VARCHAR2(200);
        v_role_id        NUMBER;
        v_role_code      VARCHAR2(100);
        v_role_name      VARCHAR2(200);
        v_scope_type     NUMBER := 0;
        v_scope_type_nm  VARCHAR2(30);
        v_sub_id         NUMBER := 0;
        v_scope_name     VARCHAR2(200);
        v_can_view_all   NUMBER := 0;
        v_can_del_any    NUMBER := 0;
        v_can_chg_stat   NUMBER := 0;
        v_can_fiber      NUMBER := 0;
        v_show_debug     NUMBER := 0;
        v_has_center     NUMBER := 0;
        v_min_lat        NUMBER := -90;
        v_max_lat        NUMBER := 90;
        v_min_lon        NUMBER := -180;
        v_max_lon        NUMBER := 180;
        v_lat_deg        NUMBER;
        v_lon_deg        NUMBER;
        v_cos_lat        NUMBER;
        v_limit          NUMBER := LEAST(500, GREATEST(1, NVL(p_limit, 200)));
        v_days_window    NUMBER := 30;
    BEGIN
        BEGIN
            SELECT NVL(TO_NUMBER(TRIM(CONFIG_VALUE)), 30)
            INTO v_days_window
            FROM APP_CONFIG
            WHERE CONFIG_KEY = 'MAP_NEARBY_DAYS_WINDOW';
        EXCEPTION WHEN OTHERS THEN
            v_days_window := 30;
        END;

        CHECK_USER_ACCESS(
            v_user, v_is_allowed, v_deny_reason, v_user_id, v_display_name,
            v_role_id, v_role_code, v_role_name, v_scope_type, v_scope_type_nm,
            v_sub_id, v_scope_name, v_can_view_all, v_can_del_any,
            v_can_chg_stat, v_can_fiber, v_show_debug
        );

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
            WITH allowed_tasks AS (
                SELECT DISTINCT td.ID AS TASK_ID
                FROM TASK_DEFINITION td
                INNER JOIN WEB_REPORT.TTRESOURCE res
                    ON UPPER(res.NAME_IN_APP) = UPPER(td.CODE)
                   AND res.RESOURCETYPEID = 2
                INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                    ON ra.RESOURCEID = res.ID
                   AND ra.APPLICATIONID = c_app_id
                   AND ra.READTT = 1
                INNER JOIN WEB_REPORT.TTUSERROLE ur
                    ON ur.ROLEID = ra.ROLEID
                   AND ur.USERID = v_user_id
                WHERE td.IS_ACTIVE = 1
                  AND v_is_allowed = 1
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
                    PKG_FIELD_TRACK.FORMAT_DROPDOWN_PATH_LABEL(r.DROPDOWN_PATH_JSON, r.TASK_NAME) AS DropdownPathLabel,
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
                    NVL(r.RECORD_STATUS, 'ACIK')       AS RecordStatus,
                    (SELECT COUNT(*) FROM FIELD_PHOTO p
                      WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PhotoCount,
                    CASE
                        WHEN v_has_center = 1 THEN
                            ROUND(PKG_FIELD_TRACK.HAVERSINE_METERS(p_latitude, p_longitude, r.LATITUDE, r.LONGITUDE), 1)
                        ELSE NULL
                    END AS DistanceMeters
                FROM FIELD_RECORD r
                LEFT JOIN RECORD_STATUS rs ON rs.CODE = NVL(r.RECORD_STATUS, 'ACIK')
                WHERE v_is_allowed = 1
                  AND r.IS_DELETED = 0
                  AND NVL(rs.INCLUDE_IN_MOBILE_SYNC, 1) = 1
                  AND (v_days_window <= 0 OR r.CAPTURED_AT >= SYSTIMESTAMP - NUMTODSINTERVAL(v_days_window, 'DAY'))
                  AND r.LATITUDE IS NOT NULL
                  AND r.LONGITUDE IS NOT NULL
                  AND (v_has_center = 0 OR (r.LATITUDE BETWEEN v_min_lat AND v_max_lat
                                        AND r.LONGITUDE BETWEEN v_min_lon AND v_max_lon))
                  AND (
                        UPPER(r.USERNAME) = UPPER(v_user)
                        OR (
                            v_can_view_all = 1
                            AND PKG_FIELD_TRACK.IS_SCOPE_MATCH(v_scope_type, v_sub_id, r.SCOPE_TYPE, r.ORG_UNIT_ID) = 1
                            AND (r.TASK_ID IS NULL OR r.TASK_ID IN (SELECT TASK_ID FROM allowed_tasks))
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
        v_rec_scope_type NUMBER;
        v_is_allowed_del NUMBER := 0;
        v_usr_allowed    NUMBER := 0;
        v_deny_reason    VARCHAR2(400);
        v_user_id        NUMBER;
        v_display_name   VARCHAR2(200);
        v_role_id        NUMBER;
        v_role_code      VARCHAR2(100);
        v_role_name      VARCHAR2(200);
        v_scope_type     NUMBER := 0;
        v_scope_type_nm  VARCHAR2(30);
        v_sub_id         NUMBER := 0;
        v_scope_name     VARCHAR2(200);
        v_can_view_all   NUMBER := 0;
        v_can_del_any    NUMBER := 0;
        v_can_chg_stat   NUMBER := 0;
        v_can_fiber      NUMBER := 0;
        v_show_debug     NUMBER := 0;
    BEGIN
        BEGIN
            SELECT USERNAME, ORG_UNIT_ID, SCOPE_TYPE
            INTO o_owner_username, v_rec_org_id, v_rec_scope_type
            FROM FIELD_RECORD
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
            v_is_allowed_del := 1;
        ELSE
            CHECK_USER_ACCESS(
                p_username, v_usr_allowed, v_deny_reason, v_user_id, v_display_name,
                v_role_id, v_role_code, v_role_name, v_scope_type, v_scope_type_nm,
                v_sub_id, v_scope_name, v_can_view_all, v_can_del_any,
                v_can_chg_stat, v_can_fiber, v_show_debug
            );
            IF v_usr_allowed = 1 AND v_can_del_any = 1
               AND IS_SCOPE_MATCH(v_scope_type, v_sub_id, v_rec_scope_type, v_rec_org_id) = 1 THEN
                v_is_allowed_del := 1;
            END IF;
        END IF;

        IF v_is_allowed_del = 0 THEN
            ROLLBACK;
            o_status := 'FORBIDDEN';
            RETURN;
        END IF;

        UPDATE FIELD_RECORD
        SET IS_DELETED = 1, DELETED_AT = SYSTIMESTAMP
        WHERE RECORD_GUID = p_record_guid AND IS_DELETED = 0;

        UPDATE FIELD_PHOTO
        SET IS_DELETED = 1, DELETED_AT = SYSTIMESTAMP
        WHERE RECORD_GUID = p_record_guid AND IS_DELETED = 0;

        COMMIT;
        o_status := 'DELETED';
    END SOFT_DELETE_RECORD;

    PROCEDURE UPDATE_RECORD_STATUS (
        p_record_guid   IN  VARCHAR2,
        p_username      IN  VARCHAR2,
        p_record_status IN  VARCHAR2,
        o_status        OUT VARCHAR2
    ) IS
        v_valid_stat     NUMBER := 0;
        v_rec_org_id     NUMBER;
        v_rec_scope_type NUMBER;
        v_usr_allowed    NUMBER := 0;
        v_deny_reason    VARCHAR2(400);
        v_user_id        NUMBER;
        v_display_name   VARCHAR2(200);
        v_role_id        NUMBER;
        v_role_code      VARCHAR2(100);
        v_role_name      VARCHAR2(200);
        v_scope_type     NUMBER := 0;
        v_scope_type_nm  VARCHAR2(30);
        v_sub_id         NUMBER := 0;
        v_scope_name     VARCHAR2(200);
        v_can_view_all   NUMBER := 0;
        v_can_del_any    NUMBER := 0;
        v_can_chg_stat   NUMBER := 0;
        v_can_fiber      NUMBER := 0;
        v_show_debug     NUMBER := 0;
        v_stat_code      VARCHAR2(30) := UPPER(TRIM(NVL(p_record_status, '')));
    BEGIN
        SELECT COUNT(*) INTO v_valid_stat
        FROM RECORD_STATUS
        WHERE CODE = v_stat_code AND IS_ACTIVE = 1;

        IF v_valid_stat = 0 THEN
            o_status := 'INVALID_STATUS';
            RETURN;
        END IF;

        BEGIN
            SELECT ORG_UNIT_ID, SCOPE_TYPE
            INTO v_rec_org_id, v_rec_scope_type
            FROM FIELD_RECORD
            WHERE RECORD_GUID = p_record_guid
              AND IS_DELETED = 0
            FOR UPDATE;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                o_status := 'NOT_FOUND';
                RETURN;
        END;

        CHECK_USER_ACCESS(
            p_username, v_usr_allowed, v_deny_reason, v_user_id, v_display_name,
            v_role_id, v_role_code, v_role_name, v_scope_type, v_scope_type_nm,
            v_sub_id, v_scope_name, v_can_view_all, v_can_del_any,
            v_can_chg_stat, v_can_fiber, v_show_debug
        );

        IF v_usr_allowed = 0 OR v_can_chg_stat = 0
           OR IS_SCOPE_MATCH(v_scope_type, v_sub_id, v_rec_scope_type, v_rec_org_id) = 0 THEN
            ROLLBACK;
            o_status := 'FORBIDDEN';
            RETURN;
        END IF;

        UPDATE FIELD_RECORD
        SET RECORD_STATUS = v_stat_code
        WHERE RECORD_GUID = p_record_guid AND IS_DELETED = 0;

        COMMIT;
        o_status := 'UPDATED';
    END UPDATE_RECORD_STATUS;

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
            FROM SMS_OTP
            WHERE OTP_ID = p_otp_id
              AND UPPER(USERNAME) = UPPER(p_username)
            FOR UPDATE;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                o_status := 'NOT_FOUND';
                RETURN;
        END;

        IF v_verified_at IS NOT NULL THEN ROLLBACK; o_status := 'ALREADY_USED'; RETURN; END IF;
        IF v_otp_exp < SYSTIMESTAMP THEN ROLLBACK; o_status := 'EXPIRED'; RETURN; END IF;
        IF v_attempts >= v_max_att THEN ROLLBACK; o_status := 'TOO_MANY_ATTEMPTS'; RETURN; END IF;

        IF v_db_hash <> p_otp_hash THEN
            UPDATE SMS_OTP SET ATTEMPT_COUNT = ATTEMPT_COUNT + 1 WHERE OTP_ID = p_otp_id;
            COMMIT;
            o_status := 'INVALID_CODE';
            RETURN;
        END IF;

        UPDATE SMS_OTP SET VERIFIED_AT = SYSTIMESTAMP WHERE OTP_ID = p_otp_id;
        o_expires_at := SYSTIMESTAMP + NUMTODSINTERVAL(v_val_hrs, 'HOUR');

        INSERT INTO AUTH_SESSION (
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

        MERGE INTO SYSTEM_LOG t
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
        v_user           VARCHAR2(100) := TRIM(NVL(p_username, ''));
        v_is_allowed     NUMBER := 0;
        v_deny_reason    VARCHAR2(400);
        v_user_id        NUMBER;
        v_display_name   VARCHAR2(200);
        v_role_id        NUMBER;
        v_role_code      VARCHAR2(100);
        v_role_name      VARCHAR2(200);
        v_scope_type     NUMBER := 0;
        v_scope_type_nm  VARCHAR2(30);
        v_sub_id         NUMBER := 0;
        v_scope_name     VARCHAR2(200);
        v_can_view_all   NUMBER := 0;
        v_can_del_any    NUMBER := 0;
        v_can_chg_stat   NUMBER := 0;
        v_can_fiber      NUMBER := 0;
        v_show_debug     NUMBER := 0;
    BEGIN
        CHECK_USER_ACCESS(
            v_user, v_is_allowed, v_deny_reason, v_user_id, v_display_name,
            v_role_id, v_role_code, v_role_name, v_scope_type, v_scope_type_nm,
            v_sub_id, v_scope_name, v_can_view_all, v_can_del_any,
            v_can_chg_stat, v_can_fiber, v_show_debug
        );

        OPEN o_profile FOR
            SELECT
                v_user           AS Username,
                v_role_code      AS RoleCode,
                v_role_name      AS RoleName,
                v_sub_id         AS OrgUnitId,
                v_scope_type_nm  AS OrgUnitScopeType,
                v_scope_name     AS OrgUnitName,
                v_can_view_all   AS CanViewAllInScope,
                v_can_del_any    AS CanDeleteAnyInScope,
                v_can_chg_stat   AS CanChangeRecordStatus,
                v_can_fiber      AS CanAccessFiber,
                v_show_debug     AS ShowDebugTabs,
                v_scope_type     AS ScopeType,
                v_is_allowed     AS IsAllowed
            FROM DUAL;

        -- Expanded corporate geo IDs allowed for this user
        OPEN o_allowed_orgs FOR
            SELECT v_sub_id AS OrgUnitId FROM DUAL WHERE v_is_allowed = 1
            UNION
            SELECT ca.CITY_ID AS OrgUnitId
            FROM GISMASTER.CITY_ATTRIBUTES ca
            WHERE v_is_allowed = 1 AND v_scope_type = 3 AND ca.COUNTY_ID = v_sub_id
            UNION
            SELECT m.MUDURLUK_ID AS OrgUnitId
            FROM WEB_REPORT.MUDURLUK_LISTE m
            INNER JOIN GISMASTER.CITY_ATTRIBUTES ca
                ON UPPER(TRIM(ca.CITY_NAME)) = UPPER(TRIM(m.IL))
            WHERE v_is_allowed = 1
              AND m.MUDURLUK_ID IS NOT NULL
              AND (
                  (v_scope_type = 3 AND ca.COUNTY_ID = v_sub_id)
                  OR (v_scope_type = 2 AND ca.CITY_ID = v_sub_id)
              );

        -- Tasks allowed for VIEW via WEB_REPORT.TTRESOURCE (RESOURCETYPEID=2) + TTRESOURCEACTION (READTT=1)
        OPEN o_allowed_view_tasks FOR
            SELECT DISTINCT td.ID AS TaskId
            FROM TASK_DEFINITION td
            INNER JOIN WEB_REPORT.TTRESOURCE res
                ON UPPER(res.NAME_IN_APP) = UPPER(td.CODE)
               AND res.RESOURCETYPEID = 2
            INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                ON ra.RESOURCEID = res.ID
               AND ra.APPLICATIONID = c_app_id
               AND ra.READTT = 1
            INNER JOIN WEB_REPORT.TTUSERROLE ur
                ON ur.ROLEID = ra.ROLEID
               AND ur.USERID = v_user_id
            WHERE td.IS_ACTIVE = 1
              AND v_is_allowed = 1;

        OPEN o_task_types FOR
            SELECT DISTINCT
                tt.ID         AS Id,
                tt.CODE       AS Code,
                tt.NAME       AS Name,
                tt.COLOR_HEX  AS ColorHex,
                NVL(tt.ICON_CODE, CASE WHEN UPPER(tt.CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END) AS IconCode,
                tt.SORT_ORDER AS SortOrder
            FROM TASK_TYPE tt
            WHERE tt.IS_ACTIVE = 1
              AND v_is_allowed = 1
              AND EXISTS (
                  SELECT 1
                  FROM TASK_DEFINITION td
                  INNER JOIN WEB_REPORT.TTRESOURCE res
                      ON UPPER(res.NAME_IN_APP) = UPPER(td.CODE)
                     AND res.RESOURCETYPEID = 2
                  INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                      ON ra.RESOURCEID = res.ID
                     AND ra.APPLICATIONID = c_app_id
                     AND (ra.READTT = 1 OR ra.INSERTT = 1)
                  INNER JOIN WEB_REPORT.TTUSERROLE ur
                      ON ur.ROLEID = ra.ROLEID
                     AND ur.USERID = v_user_id
                  WHERE td.IS_ACTIVE = 1
                    AND td.TASK_TYPE_ID = tt.ID
              )
            ORDER BY tt.SORT_ORDER ASC, tt.ID ASC;

        OPEN o_tasks FOR
            SELECT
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
                MAX(ra.INSERTT)    AS CanCreate,
                MAX(ra.READTT)     AS CanView
            FROM TASK_DEFINITION t
            INNER JOIN TASK_TYPE tt ON tt.ID = t.TASK_TYPE_ID AND tt.IS_ACTIVE = 1
            INNER JOIN WEB_REPORT.TTRESOURCE res
                ON UPPER(res.NAME_IN_APP) = UPPER(t.CODE)
               AND res.RESOURCETYPEID = 2
            INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                ON ra.RESOURCEID = res.ID
               AND ra.APPLICATIONID = c_app_id
               AND ra.INSERTT = 1
            INNER JOIN WEB_REPORT.TTUSERROLE ur
                ON ur.ROLEID = ra.ROLEID
               AND ur.USERID = v_user_id
            WHERE t.IS_ACTIVE = 1
              AND v_is_allowed = 1
            GROUP BY
                t.ID, t.TASK_TYPE_ID, tt.CODE, tt.NAME, tt.COLOR_HEX, tt.ICON_CODE,
                t.CODE, t.NAME, t.DESCRIPTION, t.MIN_PHOTO_COUNT, t.SHOW_AMOUNT_COST, t.SORT_ORDER
            ORDER BY t.SORT_ORDER ASC, t.ID ASC;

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
            FROM TASK_FIELD f
            WHERE f.IS_ACTIVE = 1
              AND v_is_allowed = 1
              AND f.TASK_ID IN (
                  SELECT t.ID
                  FROM TASK_DEFINITION t
                  INNER JOIN WEB_REPORT.TTRESOURCE res
                      ON UPPER(res.NAME_IN_APP) = UPPER(t.CODE)
                     AND res.RESOURCETYPEID = 2
                  INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                      ON ra.RESOURCEID = res.ID
                     AND ra.APPLICATIONID = c_app_id
                     AND ra.INSERTT = 1
                  INNER JOIN WEB_REPORT.TTUSERROLE ur
                      ON ur.ROLEID = ra.ROLEID
                     AND ur.USERID = v_user_id
                  WHERE t.IS_ACTIVE = 1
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
        v_task_code       VARCHAR2(60);
        v_usr_allowed     NUMBER := 0;
        v_deny_reason     VARCHAR2(400);
        v_user_id         NUMBER;
        v_display_name    VARCHAR2(200);
        v_role_id         NUMBER;
        v_role_code       VARCHAR2(100);
        v_role_name       VARCHAR2(200);
        v_scope_type      NUMBER := 0;
        v_scope_type_nm   VARCHAR2(30);
        v_sub_id          NUMBER := 0;
        v_scope_name      VARCHAR2(200);
        v_can_view_all    NUMBER := 0;
        v_can_del_any     NUMBER := 0;
        v_can_chg_stat    NUMBER := 0;
        v_can_fiber       NUMBER := 0;
        v_show_debug      NUMBER := 0;
        v_can_create      NUMBER := 0;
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
            EXCEPTION WHEN OTHERS THEN
                RETURN NULL;
            END;
        END;
    BEGIN
        BEGIN
            SELECT UPPER(TRIM(CONFIG_VALUE))
            INTO v_mode
            FROM APP_CONFIG
            WHERE CONFIG_KEY = 'SERVER_VALIDATION_MODE';
            IF v_mode NOT IN ('WARN', 'STRICT') THEN v_mode := 'WARN'; END IF;
        EXCEPTION WHEN NO_DATA_FOUND THEN
            v_mode := 'WARN';
        END;

        o_mode := v_mode;

        CHECK_USER_ACCESS(
            p_username, v_usr_allowed, v_deny_reason, v_user_id, v_display_name,
            v_role_id, v_role_code, v_role_name, v_scope_type, v_scope_type_nm,
            v_sub_id, v_scope_name, v_can_view_all, v_can_del_any,
            v_can_chg_stat, v_can_fiber, v_show_debug
        );
        IF v_usr_allowed = 0 THEN
            o_is_valid := 0;
            o_message := NVL(v_deny_reason, 'ROTA erişim yetkisi yok.');
            RETURN;
        END IF;

        IF p_task_id IS NULL OR p_task_id <= 0 THEN
            o_is_valid := 1;
            o_message := NULL;
            RETURN;
        END IF;

        BEGIN
            SELECT CODE, MIN_PHOTO_COUNT, IS_ACTIVE
            INTO v_task_code, v_min_photos, v_task_active
            FROM TASK_DEFINITION
            WHERE ID = p_task_id;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                append_err('Görev tanımı bulunamadı (TASK_ID=' || p_task_id || ').');
                v_task_active := 0;
        END;

        IF v_task_active = 0 THEN
            append_err('Görev pasif durumda (TASK_ID=' || p_task_id || ').');
        END IF;

        IF v_task_code IS NOT NULL THEN
            SELECT COUNT(*)
            INTO v_can_create
            FROM WEB_REPORT.TTRESOURCE res
            INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                ON ra.RESOURCEID = res.ID
               AND ra.APPLICATIONID = c_app_id
               AND ra.INSERTT = 1
            INNER JOIN WEB_REPORT.TTUSERROLE ur
                ON ur.ROLEID = ra.ROLEID
               AND ur.USERID = v_user_id
            WHERE UPPER(res.NAME_IN_APP) = UPPER(v_task_code)
              AND res.RESOURCETYPEID = 2;

            IF v_can_create = 0 THEN
                append_err('Kullanıcının bu görev için kayıt oluşturma yetkisi yok (' || p_username || ').');
            END IF;
        END IF;

        IF NVL(p_photo_count, 0) < NVL(v_min_photos, 1) THEN
            append_err('En az ' || v_min_photos || ' fotoğraf gerekli (gönderilen: ' || NVL(p_photo_count, 0) || ').');
        END IF;

        FOR fld IN (
            SELECT ID, CODE, LABEL, FIELD_TYPE, IS_REQUIRED, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE, MIN_VALUE, MAX_VALUE
            FROM TASK_FIELD
            WHERE TASK_ID = p_task_id AND IS_ACTIVE = 1
            ORDER BY SORT_ORDER ASC, ID ASC
        ) LOOP
            v_visible := TRUE;
            IF fld.PARENT_FIELD_ID IS NOT NULL AND fld.VISIBLE_WHEN_VALUE IS NOT NULL THEN
                BEGIN
                    SELECT CODE INTO v_parent_code FROM TASK_FIELD WHERE ID = fld.PARENT_FIELD_ID;
                    v_parent_val := get_json_field_val(v_parent_code);
                    IF v_parent_val IS NULL OR INSTR(UPPER(v_parent_val), UPPER(TRIM(fld.VISIBLE_WHEN_VALUE))) = 0 THEN
                        v_visible := FALSE;
                    END IF;
                EXCEPTION WHEN NO_DATA_FOUND THEN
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
                    EXCEPTION WHEN VALUE_ERROR THEN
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
            o_is_valid := 1;
            BEGIN
                INSERT INTO SYSTEM_LOG (
                    LOG_GUID, SOURCE, LAYER, LOG_LEVEL, CATEGORY, EVENT_NAME,
                    MESSAGE, USERNAME, OCCURRED_AT, RECEIVED_AT
                ) VALUES (
                    LOWER(RAWTOHEX(SYS_GUID())), 'API', 'OPERATIONAL', 'WARN',
                    'SERVER_VALIDATION', 'field_record_validation_warning',
                    SUBSTR('[' || p_record_guid || '] ' || v_errors, 1, 2000),
                    SUBSTR(p_username, 1, 100), SYSTIMESTAMP, SYSTIMESTAMP
                );
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END VALIDATE_FIELD_RECORD;

END PKG_FIELD_TRACK;
/
