-- =============================================================================
-- Migration Script 26: OFDC / OFSD Rack Height Lookup Table (OFDC_HEIGHT_OPTIONS),
--                      ODF Shelf U-Range (START_U / END_U), and
--                      Nested Splice Cassettes per ODF Shelf (FIBER_CASSETTE.ODF_BLOCK_GUID)
--
-- Safe/Idempotent: can be re-run safely on Oracle 19c+.
-- =============================================================================

-- 1. Create OFDC_HEIGHT_OPTIONS lookup table (one row per rack height in U)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tables
    WHERE owner = v_owner AND table_name = 'OFDC_HEIGHT_OPTIONS';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            CREATE TABLE OFDC_HEIGHT_OPTIONS (
                ID          NUMBER(19)   PRIMARY KEY,
                HEIGHT_U    NUMBER(4)    NOT NULL,
                LABEL       VARCHAR2(40) NOT NULL,
                SORT_ORDER  NUMBER(5)    DEFAULT 0 NOT NULL,
                IS_ACTIVE   NUMBER(1)    DEFAULT 1 NOT NULL,
                CONSTRAINT UK_OFDC_HEIGHT_U   UNIQUE (HEIGHT_U),
                CONSTRAINT CK_OFDC_HEIGHT_POS CHECK (HEIGHT_U > 0),
                CONSTRAINT CK_OFDC_HEIGHT_ACT CHECK (IS_ACTIVE IN (0, 1))
            )
        ]';
    END IF;
END;
/

MERGE INTO OFDC_HEIGHT_OPTIONS t USING (
    SELECT 1 AS ID, 12 AS HEIGHT_U, '12U' AS LABEL, 10 AS SORT_ORDER, 1 AS IS_ACTIVE FROM DUAL UNION ALL
    SELECT 2,       20,             '20U',          20,               1              FROM DUAL UNION ALL
    SELECT 3,       24,             '24U',          30,               1              FROM DUAL UNION ALL
    SELECT 4,       42,             '42U',          40,               1              FROM DUAL
) s ON (t.HEIGHT_U = s.HEIGHT_U)
WHEN NOT MATCHED THEN
    INSERT (ID, HEIGHT_U, LABEL, SORT_ORDER, IS_ACTIVE)
    VALUES (s.ID, s.HEIGHT_U, s.LABEL, s.SORT_ORDER, s.IS_ACTIVE);

-- 2. Add RACK_HEIGHT_U to FIBER_ENCLOSURE
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIBER_ENCLOSURE' AND column_name = 'RACK_HEIGHT_U';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ENCLOSURE ADD (RACK_HEIGHT_U NUMBER(4) NULL)';
    END IF;
END;
/

-- 3. Add START_U and END_U to FIBER_ODF_BLOCK (ODF Raf U-position & height)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIBER_ODF_BLOCK' AND column_name = 'START_U';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ODF_BLOCK ADD (START_U NUMBER(4) NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIBER_ODF_BLOCK' AND column_name = 'END_U';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ODF_BLOCK ADD (END_U NUMBER(4) NULL)';
    END IF;
END;
/

-- 4. Add ODF_BLOCK_GUID to FIBER_CASSETTE (links splice cassettes inside an ODF Raf)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIBER_CASSETTE' AND column_name = 'ODF_BLOCK_GUID';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_CASSETTE ADD (ODF_BLOCK_GUID VARCHAR2(36) NULL)';
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_CASSETTE ADD CONSTRAINT FK_FIBER_CAS_ODF FOREIGN KEY (ODF_BLOCK_GUID) REFERENCES FIBER_ODF_BLOCK(BLOCK_GUID) ON DELETE SET NULL';
        EXECUTE IMMEDIATE 'CREATE INDEX IDX_FIBER_CAS_ODF ON FIBER_CASSETTE (ODF_BLOCK_GUID)';
    END IF;
END;
/

COMMIT;
