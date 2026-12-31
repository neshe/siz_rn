-- =============================================================================
-- Migration 34: Granular Geometry Drawing Permissions (POINT / LINESTRING / POLYGON)
-- =============================================================================
-- 1. Adds individual boolean columns to ROTA.TASK_DEFINITION (idempotent):
--      ALLOW_GEOM_POINT      (default 1 — preserves current behavior)
--      ALLOW_GEOM_LINESTRING (default 0)
--      ALLOW_GEOM_POLYGON    (default 0)
-- 2. Adds GEOMETRY_TYPE to ROTA.FIBER_ENCLOSURE (default 'POINT').
-- 3. Seeds 3 separate ROTA.APP_CONFIG rows for Fiber (no comma-separated values):
--      FIBER_ALLOW_GEOM_POINT      = 'true'
--      FIBER_ALLOW_GEOM_LINESTRING = 'false'
--      FIBER_ALLOW_GEOM_POLYGON    = 'false'
-- =============================================================================

SET SERVEROUTPUT ON

DECLARE
    PROCEDURE add_col_if_missing(p_table VARCHAR2, p_col VARCHAR2, p_def VARCHAR2) IS
        v_cnt NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_cnt
        FROM ALL_TAB_COLUMNS
        WHERE OWNER = 'ROTA'
          AND TABLE_NAME = p_table
          AND COLUMN_NAME = p_col;
        IF v_cnt = 0 THEN
            EXECUTE IMMEDIATE 'ALTER TABLE ROTA.' || p_table || ' ADD (' || p_col || ' ' || p_def || ')';
            DBMS_OUTPUT.PUT_LINE('Added ROTA.' || p_table || '.' || p_col);
        END IF;
    END;
BEGIN
    add_col_if_missing('TASK_DEFINITION', 'ALLOW_GEOM_POINT',      'NUMBER(1) DEFAULT 1 NOT NULL');
    add_col_if_missing('TASK_DEFINITION', 'ALLOW_GEOM_LINESTRING', 'NUMBER(1) DEFAULT 0 NOT NULL');
    add_col_if_missing('TASK_DEFINITION', 'ALLOW_GEOM_POLYGON',    'NUMBER(1) DEFAULT 0 NOT NULL');
    add_col_if_missing('FIBER_ENCLOSURE', 'GEOMETRY_TYPE',         'VARCHAR2(20) DEFAULT ''POINT'' NOT NULL');
END;
/

MERGE INTO ROTA.APP_CONFIG t
USING (
    SELECT 'FIBER_ALLOW_GEOM_POINT'      AS CONFIG_KEY, 'true'  AS CONFIG_VALUE, 'BOOL'    AS VALUE_TYPE, 'FIBER' AS CATEGORY, 'Fiber kayıtlarında Nokta (POINT) konum çizim izni.'       AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'FIBER_ALLOW_GEOM_LINESTRING',               'false',                 'BOOL',                  'FIBER',              'Fiber kayıtlarında Çizgi (LINESTRING) çizim izni.'                     FROM DUAL UNION ALL
    SELECT 'FIBER_ALLOW_GEOM_POLYGON',                  'false',                 'BOOL',                  'FIBER',              'Fiber kayıtlarında Alan (POLYGON) çizim izni.'                         FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;

BEGIN
    DBMS_OUTPUT.PUT_LINE('Migration 34 completed: Granular POINT/LINESTRING/POLYGON permissions ready.');
END;
/
