-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 17: Task Kind Map Icon Support (SIZ_TASK_TYPE.ICON_CODE)
--   Adds selectable map & UI icon codes to SIZ_TASK_TYPE so each task kind
--   (e.g. IS_EMRI -> FAULT_WRENCH, BILGI -> INFO_CIRCLE, or custom kinds)
--   renders a distinct vector icon on the Leaflet map and in the mobile UI.
--
-- Supported ICON_CODE catalog (16 built-in vector icons in the mobile app):
--   INFO_CIRCLE       : Bilgi ('i' info badge — default for BILGI)
--   FAULT_WRENCH      : Arıza / İş Emri (wrench/tool — default for IS_EMRI)
--   WARNING_TRIANGLE  : Uyarı / Risk / Tehlike
--   BROKEN_BOLT       : Enerji / Elektrik Arızası (lightning bolt)
--   CONSTRUCTION_CONE : Kazı / Yol / Saha Çalışması
--   AUDIT_CHECK       : Denetim / Kontrol / Onay (clipboard check)
--   CABINET_BOX       : Saha Dolabı / Pano / Ekipman
--   POLE_TOWER        : Direk / Anten / Baz İstasyonu
--   FIBER_CABLE       : Kablo / Fiber / Hat Güzergahı
--   WATER_DROP        : Su / Kanalizasyon / Boru Hattı
--   FIRE_ALERT        : Acil Durum / Yangın / Kritik Arıza
--   CAMERA_SURVEY     : Keşif / Saha Ölçüm / Envanter
--   PIN_STAR          : Önemli Nokta / Öncelikli Lokasyon
--   SHIELD_SAFE       : Güvenlik / İSG Kontrolü
--   TRUCK_CREW        : Saha Ekibi / Lojistik / Araç
--   COMMENT_NOTE      : Saha Notu / Gözlem / Geri Bildirim
--
-- Safe/Idempotent: can be re-run safely on existing Oracle 19c+ databases.
-- =============================================================================

-- 1. Add ICON_CODE column to SIZ_TASK_TYPE if missing
DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'SIZ_TASK_TYPE' AND column_name = 'ICON_CODE';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_TASK_TYPE ADD (ICON_CODE VARCHAR2(40) DEFAULT ''INFO_CIRCLE'' NOT NULL)';
    END IF;
END;
/

-- 2. Set default icons for existing built-in task kinds
UPDATE SIZ_TASK_TYPE SET ICON_CODE = 'FAULT_WRENCH' WHERE UPPER(CODE) = 'IS_EMRI';
UPDATE SIZ_TASK_TYPE SET ICON_CODE = 'INFO_CIRCLE'  WHERE UPPER(CODE) = 'BILGI';
UPDATE SIZ_TASK_TYPE SET ICON_CODE = 'AUDIT_CHECK'  WHERE UPPER(CODE) = 'DENETIM';
UPDATE SIZ_TASK_TYPE SET ICON_CODE = 'BROKEN_BOLT'  WHERE UPPER(CODE) = 'ACIL_ARIZA';

-- 3. Optional extra ready-to-use task kinds demonstrating additional icon sets
MERGE INTO SIZ_TASK_TYPE t USING (
    SELECT 3 AS ID, 'DENETIM'    AS CODE, 'Denetim / Kontrol' AS NAME, '#8B5CF6' AS COLOR_HEX, 'AUDIT_CHECK'       AS ICON_CODE, 30 AS SORT_ORDER FROM DUAL UNION ALL
    SELECT 4 AS ID, 'ACIL_ARIZA' AS CODE, 'Acil Enerji/Arıza' AS NAME, '#EF4444' AS COLOR_HEX, 'BROKEN_BOLT'       AS ICON_CODE, 40 AS SORT_ORDER FROM DUAL UNION ALL
    SELECT 5 AS ID, 'KAZI_SAHA'  AS CODE, 'Kazı / Çalışma'    AS NAME, '#F59E0B' AS COLOR_HEX, 'CONSTRUCTION_CONE' AS ICON_CODE, 50 AS SORT_ORDER FROM DUAL
) s ON (t.ID = s.ID)
WHEN MATCHED THEN
    UPDATE SET t.ICON_CODE = s.ICON_CODE
WHEN NOT MATCHED THEN
    INSERT (ID, CODE, NAME, COLOR_HEX, ICON_CODE, SORT_ORDER)
    VALUES (s.ID, s.CODE, s.NAME, s.COLOR_HEX, s.ICON_CODE, s.SORT_ORDER);

COMMIT;
