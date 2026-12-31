-- =============================================================================
-- Migration 33: Photo Annotation (canDrawOnPhoto) Per-Task & Fiber Config
-- =============================================================================
-- 1. Adds ALLOW_PHOTO_ANNOTATION (1/0) to ROTA.TASK_DEFINITION (idempotent).
--    Enabling this on a task grants photo drawing/text/symbols to everyone
--    who has access to that task.
-- 2. Seeds FIBER_ALLOW_PHOTO_ANNOTATION ('false') in ROTA.APP_CONFIG so Fiber
--    photo annotation can be toggled directly from Admin Panel -> APP_CONFIG.
-- =============================================================================

SET SERVEROUTPUT ON

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM ALL_TAB_COLUMNS
    WHERE OWNER = 'ROTA'
      AND TABLE_NAME = 'TASK_DEFINITION'
      AND COLUMN_NAME = 'ALLOW_PHOTO_ANNOTATION';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE ROTA.TASK_DEFINITION ADD (ALLOW_PHOTO_ANNOTATION NUMBER(1) DEFAULT 0 NOT NULL)';
        DBMS_OUTPUT.PUT_LINE('Added ROTA.TASK_DEFINITION.ALLOW_PHOTO_ANNOTATION');
    END IF;
END;
/

MERGE INTO ROTA.APP_CONFIG t
USING (
    SELECT 'FIBER_ALLOW_PHOTO_ANNOTATION' AS CONFIG_KEY,
           'false'                        AS CONFIG_VALUE,
           'BOOL'                         AS VALUE_TYPE,
           'FIBER'                        AS CATEGORY,
           'Fiber ek / ODF fotoğrafları üzerinde çizim, metin ve sembol ekleme izni (canDrawOnPhoto).' AS DESCRIPTION
    FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;

BEGIN
    DBMS_OUTPUT.PUT_LINE('Migration 33 completed: canDrawOnPhoto (ALLOW_PHOTO_ANNOTATION & FIBER_ALLOW_PHOTO_ANNOTATION) ready.');
END;
/
