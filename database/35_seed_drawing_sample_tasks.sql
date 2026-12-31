-- =============================================================================
-- Migration 35: 3 Sample Tasks to Test Drawing Tools (LINESTRING / POLYGON / ALL)
--               + Photo Annotation (canDrawOnPhoto)
-- =============================================================================
-- Creates 3 idempotent sample tasks in ROTA.TASK_DEFINITION and grants full
-- access (READTT=1, INSERTT=1, EXECUTETT=1) to ROTA_ADMIN (89901):
--   1) 1051 DEMO_CIZGI_GUZERGAH  : LineString ONLY + Photo Annotation
--   2) 1052 DEMO_ALAN_KAZI       : Polygon ONLY + Photo Annotation
--   3) 1053 DEMO_COKLU_SEKIL     : Point + LineString + Polygon + Photo Annotation
--   4) 1054 DEMO_FOTO_ISARETLEME : Point + Mandatory Photo + Photo Annotation Test
-- =============================================================================

SET SERVEROUTPUT ON

DECLARE
    v_task_type_id NUMBER;

    PROCEDURE grant_task_to_admin(p_code VARCHAR2, p_name VARCHAR2) IS
        v_res_id NUMBER;
        v_cnt    NUMBER;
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

        SELECT COUNT(*) INTO v_cnt
        FROM WEB_REPORT.TTRESOURCEACTION
        WHERE ROLEID = 89901
          AND RESOURCEID = v_res_id
          AND APPLICATIONID = 89999;

        IF v_cnt = 0 THEN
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
    SELECT MIN(ID) INTO v_task_type_id FROM ROTA.TASK_TYPE WHERE IS_ACTIVE = 1;
    IF v_task_type_id IS NULL THEN
        RAISE_APPLICATION_ERROR(-20001, 'ROTA.TASK_TYPE tablosunda aktif görev türü bulunamadı.');
    END IF;

    -- 1. LineString-only + Photo Annotation
    MERGE INTO ROTA.TASK_DEFINITION t
    USING (SELECT 1051 AS ID FROM DUAL) s ON (t.ID = s.ID)
    WHEN MATCHED THEN UPDATE SET
        TASK_TYPE_ID = v_task_type_id,
        CODE = 'DEMO_CIZGI_GUZERGAH',
        NAME = 'Kablo Güzergah Çizimi (Çizgi)',
        DESCRIPTION = 'Test görevi: Yalnızca Çizgi (LINESTRING) çizimi + Fotoğraf işaretleme (250m sınır).',
        MIN_PHOTO_COUNT = 0,
        SHOW_AMOUNT_COST = 0,
        ALLOW_PHOTO_ANNOTATION = 1,
        ALLOW_GEOM_POINT = 0,
        ALLOW_GEOM_LINESTRING = 1,
        ALLOW_GEOM_POLYGON = 0,
        SORT_ORDER = 510,
        IS_ACTIVE = 1
    WHEN NOT MATCHED THEN INSERT
        (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST,
         ALLOW_PHOTO_ANNOTATION, ALLOW_GEOM_POINT, ALLOW_GEOM_LINESTRING, ALLOW_GEOM_POLYGON, SORT_ORDER, IS_ACTIVE)
    VALUES
        (1051, v_task_type_id, 'DEMO_CIZGI_GUZERGAH', 'Kablo Güzergah Çizimi (Çizgi)',
         'Test görevi: Yalnızca Çizgi (LINESTRING) çizimi + Fotoğraf işaretleme (250m sınır).',
         0, 0, 1, 0, 1, 0, 510, 1);

    -- 2. Polygon-only + Photo Annotation
    MERGE INTO ROTA.TASK_DEFINITION t
    USING (SELECT 1052 AS ID FROM DUAL) s ON (t.ID = s.ID)
    WHEN MATCHED THEN UPDATE SET
        TASK_TYPE_ID = v_task_type_id,
        CODE = 'DEMO_ALAN_KAZI',
        NAME = 'Kazı / Çalışma Alanı (Poligon)',
        DESCRIPTION = 'Test görevi: Yalnızca Alan (POLYGON) çizimi + m² hesaplama + Fotoğraf işaretleme.',
        MIN_PHOTO_COUNT = 0,
        SHOW_AMOUNT_COST = 0,
        ALLOW_PHOTO_ANNOTATION = 1,
        ALLOW_GEOM_POINT = 0,
        ALLOW_GEOM_LINESTRING = 0,
        ALLOW_GEOM_POLYGON = 1,
        SORT_ORDER = 520,
        IS_ACTIVE = 1
    WHEN NOT MATCHED THEN INSERT
        (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST,
         ALLOW_PHOTO_ANNOTATION, ALLOW_GEOM_POINT, ALLOW_GEOM_LINESTRING, ALLOW_GEOM_POLYGON, SORT_ORDER, IS_ACTIVE)
    VALUES
        (1052, v_task_type_id, 'DEMO_ALAN_KAZI', 'Kazı / Çalışma Alanı (Poligon)',
         'Test görevi: Yalnızca Alan (POLYGON) çizimi + m² hesaplama + Fotoğraf işaretleme.',
         0, 0, 1, 0, 0, 1, 520, 1);

    -- 3. All 3 shapes (Point + LineString + Polygon) + Photo Annotation
    MERGE INTO ROTA.TASK_DEFINITION t
    USING (SELECT 1053 AS ID FROM DUAL) s ON (t.ID = s.ID)
    WHEN MATCHED THEN UPDATE SET
        TASK_TYPE_ID = v_task_type_id,
        CODE = 'DEMO_COKLU_SEKIL',
        NAME = 'Çoklu Çizim Testi (Nokta / Çizgi / Alan)',
        DESCRIPTION = 'Test görevi: Nokta, Çizgi ve Alan araçlarının tamamı + Fotoğraf işaretleme.',
        MIN_PHOTO_COUNT = 0,
        SHOW_AMOUNT_COST = 0,
        ALLOW_PHOTO_ANNOTATION = 1,
        ALLOW_GEOM_POINT = 1,
        ALLOW_GEOM_LINESTRING = 1,
        ALLOW_GEOM_POLYGON = 1,
        SORT_ORDER = 530,
        IS_ACTIVE = 1
    WHEN NOT MATCHED THEN INSERT
        (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST,
         ALLOW_PHOTO_ANNOTATION, ALLOW_GEOM_POINT, ALLOW_GEOM_LINESTRING, ALLOW_GEOM_POLYGON, SORT_ORDER, IS_ACTIVE)
    VALUES
        (1053, v_task_type_id, 'DEMO_COKLU_SEKIL', 'Çoklu Çizim Testi (Nokta / Çizgi / Alan)',
         'Test görevi: Nokta, Çizgi ve Alan araçlarının tamamı + Fotoğraf işaretleme.',
         0, 0, 1, 1, 1, 1, 530, 1);

    -- 4. Dedicated Photo Annotation Task (Point + Min 1 Photo + Draw/Text/Symbols)
    MERGE INTO ROTA.TASK_DEFINITION t
    USING (SELECT 1054 AS ID FROM DUAL) s ON (t.ID = s.ID)
    WHEN MATCHED THEN UPDATE SET
        TASK_TYPE_ID = v_task_type_id,
        CODE = 'DEMO_FOTO_ISARETLEME',
        NAME = 'Fotoğraf İşaretleme Testi (Çizim & Sembol)',
        DESCRIPTION = 'Test görevi: Çekilen fotoğraf üzerine serbest çizim, ok, kutu, metin ve uyarı konisi/trafik sembolü ekleme (canDrawOnPhoto).',
        MIN_PHOTO_COUNT = 1,
        SHOW_AMOUNT_COST = 0,
        ALLOW_PHOTO_ANNOTATION = 1,
        ALLOW_GEOM_POINT = 1,
        ALLOW_GEOM_LINESTRING = 0,
        ALLOW_GEOM_POLYGON = 0,
        SORT_ORDER = 540,
        IS_ACTIVE = 1
    WHEN NOT MATCHED THEN INSERT
        (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST,
         ALLOW_PHOTO_ANNOTATION, ALLOW_GEOM_POINT, ALLOW_GEOM_LINESTRING, ALLOW_GEOM_POLYGON, SORT_ORDER, IS_ACTIVE)
    VALUES
        (1054, v_task_type_id, 'DEMO_FOTO_ISARETLEME', 'Fotoğraf İşaretleme Testi (Çizim & Sembol)',
         'Test görevi: Çekilen fotoğraf üzerine serbest çizim, ok, kutu, metin ve uyarı konisi/trafik sembolü ekleme (canDrawOnPhoto).',
         1, 0, 1, 1, 0, 0, 540, 1);

    -- Grant all 4 tasks to ROTA_ADMIN (89901) in WEB_REPORT
    grant_task_to_admin('DEMO_CIZGI_GUZERGAH',  'Kablo Güzergah Çizimi (Çizgi)');
    grant_task_to_admin('DEMO_ALAN_KAZI',       'Kazı / Çalışma Alanı (Poligon)');
    grant_task_to_admin('DEMO_COKLU_SEKIL',     'Çoklu Çizim Testi (Nokta / Çizgi / Alan)');
    grant_task_to_admin('DEMO_FOTO_ISARETLEME', 'Fotoğraf İşaretleme Testi (Çizim & Sembol)');

    COMMIT;
    DBMS_OUTPUT.PUT_LINE('Migration 35 completed: 4 sample tasks (drawing + photo annotation) created & granted to ROTA_ADMIN.');
END;
/
