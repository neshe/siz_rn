-- =============================================================================
-- Migration 36: Multi-Geometry Permission (ALLOW_MULTI_GEOMETRY) + Sample Task
-- =============================================================================
-- 1. Updates ROTA.FIELD_RECORD check constraint CK_REC_GEOM_TYPE to allow
--    'GEOMETRYCOLLECTION' and 'FEATURECOLLECTION'.
-- 2. Adds ALLOW_MULTI_GEOMETRY (NUMBER(1) DEFAULT 0 NOT NULL) to ROTA.TASK_DEFINITION.
--    When enabled (= 1), a single record can store multiple mixed geometries
--    (e.g. LineString + Points + Polygons) as an RFC 7946 GeoJSON GeometryCollection
--    in FIELD_RECORD.GEOMETRY_WKT with GEOMETRY_TYPE = 'GEOMETRYCOLLECTION'.
-- 3. Seeds an idempotent sample task (ID 1055 / DEMO_COKLU_GEOMETRI) with
--    POINT + LINESTRING + POLYGON + MULTI_GEOMETRY + PHOTO_ANNOTATION enabled
--    and grants full access to ROTA_ADMIN (89901).
-- =============================================================================

SET SERVEROUTPUT ON

DECLARE
    v_cnt          NUMBER;
    v_task_type_id NUMBER;

    PROCEDURE grant_task_to_admin(p_code VARCHAR2, p_name VARCHAR2) IS
        v_res_id NUMBER;
        v_rcnt   NUMBER;
    BEGIN
        SELECT MAX(ID) INTO v_res_id
        FROM WEB_REPORT.TTRESOURCE
        WHERE UPPER(NAME_IN_APP) = UPPER(p_code)
          AND RESOURCETYPEID = 2;

        IF v_res_id IS NULL THEN
            SELECT NVL(MAX(ID), 899000) + 1 INTO v_res_id FROM WEB_REPORT.TTRESOURCE;
            INSERT INTO WEB_REPORT.TTRESOURCE (ID, NAME, DESCRIPTION, RESOURCETYPEID, RESOURCEORDER, NAME_IN_APP)
            VALUES (v_res_id, p_name, SUBSTR('ROTA Görev: ' || UPPER(p_code), 1, 100), 2, 100, UPPER(p_code));
        END IF;

        SELECT COUNT(*) INTO v_rcnt
        FROM WEB_REPORT.TTRESOURCEACTION
        WHERE ROLEID = 89901
          AND RESOURCEID = v_res_id
          AND APPLICATIONID = 89999;

        IF v_rcnt = 0 THEN
            INSERT INTO WEB_REPORT.TTRESOURCEACTION
                (ROLEID, RESOURCEID, READTT, INSERTT, EXECUTETT, EXPORT, APPROVAL, PRM1, PRM2, PRM3, UPDATETT, DELETETT, SCOPETYPE, APPLICATIONID)
            VALUES
                (89901, v_res_id, 1, 1, 1, 0, 1, 0, 0, 0, 1, 1, 4, 89999);
        ELSE
            UPDATE WEB_REPORT.TTRESOURCEACTION
               SET READTT = 1, INSERTT = 1, EXECUTETT = 1, UPDATETT = 1
             WHERE ROLEID = 89901
               AND RESOURCEID = v_res_id
               AND APPLICATIONID = 89999;
        END IF;
    END;
BEGIN
    -- 1. Allow GEOMETRYCOLLECTION / FEATURECOLLECTION in FIELD_RECORD.CK_REC_GEOM_TYPE
    SELECT COUNT(*) INTO v_cnt
    FROM ALL_CONSTRAINTS
    WHERE OWNER = 'ROTA'
      AND TABLE_NAME = 'FIELD_RECORD'
      AND CONSTRAINT_NAME = 'CK_REC_GEOM_TYPE';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE ROTA.FIELD_RECORD DROP CONSTRAINT CK_REC_GEOM_TYPE';
    END IF;

    EXECUTE IMMEDIATE q'[
        ALTER TABLE ROTA.FIELD_RECORD
        ADD CONSTRAINT CK_REC_GEOM_TYPE CHECK (
            GEOMETRY_TYPE IS NULL OR GEOMETRY_TYPE IN (
                'POINT', 'LINESTRING', 'POLYGON',
                'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON',
                'GEOMETRYCOLLECTION', 'FEATURECOLLECTION'
            )
        )
    ]';
    DBMS_OUTPUT.PUT_LINE('Updated ROTA.FIELD_RECORD constraint CK_REC_GEOM_TYPE to allow GEOMETRYCOLLECTION.');

    -- 2. Add ALLOW_MULTI_GEOMETRY to TASK_DEFINITION
    SELECT COUNT(*) INTO v_cnt
    FROM ALL_TAB_COLUMNS
    WHERE OWNER = 'ROTA'
      AND TABLE_NAME = 'TASK_DEFINITION'
      AND COLUMN_NAME = 'ALLOW_MULTI_GEOMETRY';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE ROTA.TASK_DEFINITION ADD (ALLOW_MULTI_GEOMETRY NUMBER(1) DEFAULT 0 NOT NULL)';
        DBMS_OUTPUT.PUT_LINE('Added ROTA.TASK_DEFINITION.ALLOW_MULTI_GEOMETRY');
    END IF;

    SELECT MIN(ID) INTO v_task_type_id FROM ROTA.TASK_TYPE WHERE IS_ACTIVE = 1;
    IF v_task_type_id IS NULL THEN
        RAISE_APPLICATION_ERROR(-20001, 'ROTA.TASK_TYPE tablosunda aktif görev türü bulunamadı.');
    END IF;

    -- Sample Task 1055: Multi-Geometry (Line + Points + Polygon in a single record)
    EXECUTE IMMEDIATE q'[
        MERGE INTO ROTA.TASK_DEFINITION t
        USING (SELECT 1055 AS ID FROM DUAL) s ON (t.ID = s.ID)
        WHEN MATCHED THEN UPDATE SET
            TASK_TYPE_ID = :1,
            CODE = 'DEMO_COKLU_GEOMETRI',
            NAME = 'Çoklu Geometri Testi (Çizgi + Noktalar + Alan)',
            DESCRIPTION = 'Test görevi: Tek bir kayıtta birden fazla geometri (ör. kablo güzergahı çizgisi + direk/kutu noktaları + çalışma alanı) kaydetme (GeometryCollection).',
            MIN_PHOTO_COUNT = 0,
            SHOW_AMOUNT_COST = 0,
            ALLOW_PHOTO_ANNOTATION = 1,
            ALLOW_GEOM_POINT = 1,
            ALLOW_GEOM_LINESTRING = 1,
            ALLOW_GEOM_POLYGON = 1,
            ALLOW_MULTI_GEOMETRY = 1,
            SORT_ORDER = 550,
            IS_ACTIVE = 1
        WHEN NOT MATCHED THEN INSERT
            (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST,
             ALLOW_PHOTO_ANNOTATION, ALLOW_GEOM_POINT, ALLOW_GEOM_LINESTRING, ALLOW_GEOM_POLYGON,
             ALLOW_MULTI_GEOMETRY, SORT_ORDER, IS_ACTIVE)
        VALUES
            (1055, :2, 'DEMO_COKLU_GEOMETRI', 'Çoklu Geometri Testi (Çizgi + Noktalar + Alan)',
             'Test görevi: Tek bir kayıtta birden fazla geometri (ör. kablo güzergahı çizgisi + direk/kutu noktaları + çalışma alanı) kaydetme (GeometryCollection).',
             0, 0, 1, 1, 1, 1, 1, 550, 1)
    ]' USING v_task_type_id, v_task_type_id;

    grant_task_to_admin('DEMO_COKLU_GEOMETRI', 'Çoklu Geometri Testi (Çizgi + Noktalar + Alan)');

    COMMIT;
    DBMS_OUTPUT.PUT_LINE('Migration 36 completed: ALLOW_MULTI_GEOMETRY column and sample task DEMO_COKLU_GEOMETRI (1055) ready.');
END;
/
