-- =============================================================================
-- Migration 31: DB-Driven Record & Fiber Status Visibility Config
-- =============================================================================
-- Uses ROTA.RECORD_STATUS as the single DB source of truth for both
-- FIELD_RECORD and FIBER_ENCLOSURE status options and mobile nearby sync:
--
--   IS_ACTIVE              : 1 = shown in mobile status dropdown, 0 = hidden
--   INCLUDE_IN_MOBILE_SYNC : 1 = included in "Çevredekileri Getir" (nearby)
--                            0 = excluded from "Çevredekileri Getir" (nearby)
--
-- Default policy after this migration:
--   ACIK       (Açık)       : IS_ACTIVE = 1, INCLUDE_IN_MOBILE_SYNC = 1
--   ISLEMDE    (İşlemde)    : IS_ACTIVE = 1, INCLUDE_IN_MOBILE_SYNC = 1
--   TAMAMLANDI (Tamamlandı) : IS_ACTIVE = 1, INCLUDE_IN_MOBILE_SYNC = 0
--   IPTAL      (İptal)      : IS_ACTIVE = 1, INCLUDE_IN_MOBILE_SYNC = 0
--
-- To change what is listed on mobile at any time (no code deploy needed):
--   UPDATE ROTA.RECORD_STATUS
--      SET INCLUDE_IN_MOBILE_SYNC = 1   -- or 0
--    WHERE CODE = 'TAMAMLANDI';
--   COMMIT;
-- =============================================================================

SET SERVEROUTPUT ON

MERGE INTO ROTA.RECORD_STATUS t
USING (
    SELECT 'ACIK'       AS CODE, 'Açık'       AS NAME, '#0284C7' AS COLOR_HEX, 1 AS INCLUDE_IN_MOBILE_SYNC, 10 AS SORT_ORDER, 1 AS IS_ACTIVE FROM DUAL UNION ALL
    SELECT 'ISLEMDE',            'İşlemde',            '#F59E0B',              1,                           20,               1              FROM DUAL UNION ALL
    SELECT 'TAMAMLANDI',         'Tamamlandı',         '#10B981',              0,                           30,               1              FROM DUAL UNION ALL
    SELECT 'IPTAL',              'İptal',              '#EF4444',              0,                           40,               1              FROM DUAL
) s
ON (t.CODE = s.CODE)
WHEN MATCHED THEN
    UPDATE SET
        t.INCLUDE_IN_MOBILE_SYNC = s.INCLUDE_IN_MOBILE_SYNC,
        t.IS_ACTIVE              = s.IS_ACTIVE,
        t.SORT_ORDER             = s.SORT_ORDER
WHEN NOT MATCHED THEN
    INSERT (CODE, NAME, COLOR_HEX, INCLUDE_IN_MOBILE_SYNC, SORT_ORDER, IS_ACTIVE)
    VALUES (s.CODE, s.NAME, s.COLOR_HEX, s.INCLUDE_IN_MOBILE_SYNC, s.SORT_ORDER, s.IS_ACTIVE);

COMMIT;

BEGIN
    DBMS_OUTPUT.PUT_LINE('Migration 31 completed: ROTA.RECORD_STATUS mobile sync flags updated.');
END;
/
