-- =============================================================================
-- Migration Script 24: Shared FIELD_PHOTO Support for Fiber Enclosures
--                      + DB-Configurable FIBER_MIN_PHOTO_COUNT
--   1. Drops FK_PHOTO_REC on FIELD_PHOTO so both FIELD_RECORD and FIBER_ENCLOSURE
--      share the exact same FIELD_PHOTO table and /api/v1/photos/upload API.
--   2. Adds FIELD_PHOTO.ENTITY_TYPE ('FIELD_RECORD' | 'FIBER_ENCLOSURE').
--   3. Seeds APP_CONFIG.FIBER_MIN_PHOTO_COUNT (default 0 = optional; 1+ = required).
--
-- Safe/Idempotent: can be re-run safely on Oracle 19c+.
-- =============================================================================

-- 1. Drop FK_PHOTO_REC on FIELD_PHOTO if it exists (enables polymorphic RECORD_GUID)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints
    WHERE owner = v_owner
      AND table_name = 'FIELD_PHOTO'
      AND constraint_name = 'FK_PHOTO_REC';
    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_PHOTO DROP CONSTRAINT FK_PHOTO_REC';
    END IF;
END;
/

-- 2. Add ENTITY_TYPE column to FIELD_PHOTO
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner
      AND table_name = 'FIELD_PHOTO'
      AND column_name = 'ENTITY_TYPE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_PHOTO ADD (ENTITY_TYPE VARCHAR2(20) DEFAULT ''FIELD_RECORD'' NOT NULL)';
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_PHOTO ADD CONSTRAINT CK_PHOTO_ENTITY_TYPE CHECK (ENTITY_TYPE IN (''FIELD_RECORD'', ''FIBER_ENCLOSURE''))';
    END IF;
END;
/

-- 3. Seed FIBER_MIN_PHOTO_COUNT in APP_CONFIG (0 = optional, 1+ = required)
MERGE INTO APP_CONFIG t USING (
    SELECT 'FIBER_MIN_PHOTO_COUNT' AS CONFIG_KEY,
           '0'                     AS CONFIG_VALUE,
           'INT'                   AS VALUE_TYPE,
           'FIBER'                 AS CATEGORY,
           'Fiber ek kutusu / ODF kaydı için zorunlu minimum fotoğraf sayısı (0 = opsiyonel, 1+ = zorunlu).' AS DESCRIPTION
    FROM DUAL
) s ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
