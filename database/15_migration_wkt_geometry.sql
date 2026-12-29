-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE TARGET_SCHEMA = ROTA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&TARGET_SCHEMA;

-- =============================================================================
-- Migration Script 15: OGC WKT Geometry Support (POINT, LINESTRING, POLYGON, ...)
--   - Adds GEOMETRY_TYPE and GEOMETRY_WKT to FIELD_RECORD
--   - Migrates all existing LATITUDE / LONGITUDE rows to 'POINT (lon lat)' WKT
-- Safe/Idempotent: can be re-run safely on existing Oracle 19c+ databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'FIELD_RECORD' AND column_name = 'GEOMETRY_TYPE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_RECORD ADD (GEOMETRY_TYPE VARCHAR2(30) DEFAULT ''POINT'')';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'FIELD_RECORD' AND column_name = 'GEOMETRY_WKT';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_RECORD ADD (GEOMETRY_WKT CLOB NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND table_name = 'FIELD_RECORD' AND constraint_name = 'CK_REC_GEOM_TYPE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE FIELD_RECORD
            ADD CONSTRAINT CK_REC_GEOM_TYPE CHECK (
                GEOMETRY_TYPE IS NULL OR GEOMETRY_TYPE IN (
                    'POINT', 'LINESTRING', 'POLYGON',
                    'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON'
                )
            )
        ]';
    END IF;
END;
/

-- Backfill existing X (LONGITUDE) and Y (LATITUDE) into standard OGC WKT: POINT (lon lat)
UPDATE FIELD_RECORD
SET GEOMETRY_TYPE = NVL(GEOMETRY_TYPE, 'POINT'),
    GEOMETRY_WKT  = 'POINT (' ||
        TO_CHAR(LONGITUDE, 'FM9990.0999999', 'NLS_NUMERIC_CHARACTERS=''.,''') || ' ' ||
        TO_CHAR(LATITUDE,  'FM9990.0999999', 'NLS_NUMERIC_CHARACTERS=''.,''') || ')'
WHERE LATITUDE IS NOT NULL
  AND LONGITUDE IS NOT NULL
  AND GEOMETRY_WKT IS NULL;

COMMIT;
