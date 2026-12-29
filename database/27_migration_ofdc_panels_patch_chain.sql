-- =============================================================================
-- Migration Script 27: OFDC/OFSD Shelf Types (OFEB/OFBB/OFSB/OTHER),
--                      DB-Configurable Capacity Options (12..144),
--                      Floor/Room Metadata, Cable-to-Shelf Link, and
--                      Full Optical Chain (REAR Pigtail + FRONT Patch Cord)
--
-- Safe/Idempotent: can be re-run safely on Oracle 19c+.
-- =============================================================================

-- 1. Lookup table: OFDC_SHELF_TYPES (one row per shelf/panel type)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM all_tables WHERE owner = v_owner AND table_name = 'OFDC_SHELF_TYPES';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            CREATE TABLE OFDC_SHELF_TYPES (
                CODE          VARCHAR2(20)  PRIMARY KEY,
                NAME          VARCHAR2(100) NOT NULL,
                DESCRIPTION   VARCHAR2(300) NULL,
                HAS_CASSETTES NUMBER(1)     DEFAULT 1 NOT NULL,
                HAS_PORTS     NUMBER(1)     DEFAULT 1 NOT NULL,
                SORT_ORDER    NUMBER(5)     DEFAULT 0 NOT NULL,
                IS_ACTIVE     NUMBER(1)     DEFAULT 1 NOT NULL,
                CONSTRAINT CK_OFDC_ST_CAS CHECK (HAS_CASSETTES IN (0, 1)),
                CONSTRAINT CK_OFDC_ST_PRT CHECK (HAS_PORTS     IN (0, 1)),
                CONSTRAINT CK_OFDC_ST_ACT CHECK (IS_ACTIVE     IN (0, 1))
            )
        ]';
    END IF;
END;
/

MERGE INTO OFDC_SHELF_TYPES t USING (
    SELECT 'OFEB'  AS CODE, 'OFEB (Ek Bloğu)'          AS NAME, 'Sadece ek kaseti (splice) içerir.'              AS DESCRIPTION, 1 AS HAS_CASSETTES, 0 AS HAS_PORTS, 10 AS SORT_ORDER, 1 AS IS_ACTIVE FROM DUAL UNION ALL
    SELECT 'OFBB',          'OFBB (Bağlantı / Patch)',          'Sadece patch port (U-Link) içerir.',                            0,                  1,              20,               1              FROM DUAL UNION ALL
    SELECT 'OFSB',          'OFSB (Sonlandırma)',               'Hem ek kaseti hem patch port (U-Link) içerir.',                 1,                  1,              30,               1              FROM DUAL UNION ALL
    SELECT 'OTHER',         'Diğer (Other)',                    'Özel raf tipi (ek kaseti ve/veya patch port).',                 1,                  1,              40,               1              FROM DUAL
) s ON (t.CODE = s.CODE)
WHEN NOT MATCHED THEN
    INSERT (CODE, NAME, DESCRIPTION, HAS_CASSETTES, HAS_PORTS, SORT_ORDER, IS_ACTIVE)
    VALUES (s.CODE, s.NAME, s.DESCRIPTION, s.HAS_CASSETTES, s.HAS_PORTS, s.SORT_ORDER, s.IS_ACTIVE);

-- 2. Lookup table: OFDC_CAPACITY_OPTIONS (one row per option: 12, 24, 48, 72, 96, 144)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM all_tables WHERE owner = v_owner AND table_name = 'OFDC_CAPACITY_OPTIONS';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            CREATE TABLE OFDC_CAPACITY_OPTIONS (
                ID           NUMBER(19)   PRIMARY KEY,
                OPTION_GROUP VARCHAR2(30) NOT NULL,
                CAPACITY_VAL NUMBER(5)    NOT NULL,
                LABEL        VARCHAR2(40) NOT NULL,
                SORT_ORDER   NUMBER(5)    DEFAULT 0 NOT NULL,
                IS_ACTIVE    NUMBER(1)    DEFAULT 1 NOT NULL,
                CONSTRAINT UK_OFDC_CAP_GRP_VAL UNIQUE (OPTION_GROUP, CAPACITY_VAL),
                CONSTRAINT CK_OFDC_CAP_GRP     CHECK (OPTION_GROUP IN ('PORT_COUNT', 'CASSETTE_CAP')),
                CONSTRAINT CK_OFDC_CAP_VAL     CHECK (CAPACITY_VAL > 0),
                CONSTRAINT CK_OFDC_CAP_ACT     CHECK (IS_ACTIVE IN (0, 1))
            )
        ]';
    END IF;
END;
/

MERGE INTO OFDC_CAPACITY_OPTIONS t USING (
    SELECT 1  AS ID, 'PORT_COUNT'   AS OPTION_GROUP, 12  AS CAPACITY_VAL, '12 Port'  AS LABEL, 10 AS SORT_ORDER, 1 AS IS_ACTIVE FROM DUAL UNION ALL
    SELECT 2,        'PORT_COUNT',                   24,                  '24 Port',           20,               1              FROM DUAL UNION ALL
    SELECT 3,        'PORT_COUNT',                   48,                  '48 Port',           30,               1              FROM DUAL UNION ALL
    SELECT 4,        'PORT_COUNT',                   72,                  '72 Port',           40,               1              FROM DUAL UNION ALL
    SELECT 5,        'PORT_COUNT',                   96,                  '96 Port',           50,               1              FROM DUAL UNION ALL
    SELECT 6,        'PORT_COUNT',                   144,                 '144 Port',          60,               1              FROM DUAL UNION ALL
    SELECT 7,        'CASSETTE_CAP',                 12,                  '12 Fiber',          10,               1              FROM DUAL UNION ALL
    SELECT 8,        'CASSETTE_CAP',                 24,                  '24 Fiber',          20,               1              FROM DUAL UNION ALL
    SELECT 9,        'CASSETTE_CAP',                 48,                  '48 Fiber',          30,               1              FROM DUAL UNION ALL
    SELECT 10,       'CASSETTE_CAP',                 72,                  '72 Fiber',          40,               1              FROM DUAL UNION ALL
    SELECT 11,       'CASSETTE_CAP',                 96,                  '96 Fiber',          50,               1              FROM DUAL UNION ALL
    SELECT 12,       'CASSETTE_CAP',                 144,                 '144 Fiber',         60,               1              FROM DUAL
) s ON (t.OPTION_GROUP = s.OPTION_GROUP AND t.CAPACITY_VAL = s.CAPACITY_VAL)
WHEN NOT MATCHED THEN
    INSERT (ID, OPTION_GROUP, CAPACITY_VAL, LABEL, SORT_ORDER, IS_ACTIVE)
    VALUES (s.ID, s.OPTION_GROUP, s.CAPACITY_VAL, s.LABEL, s.SORT_ORDER, s.IS_ACTIVE);

-- 3. Add FLOOR_NAME (Bulunduğu Kat) & ROOM_NAME (Salon Adı) to FIBER_ENCLOSURE
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM all_tab_columns WHERE owner = v_owner AND table_name = 'FIBER_ENCLOSURE' AND column_name = 'FLOOR_NAME';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ENCLOSURE ADD (FLOOR_NAME VARCHAR2(80) NULL)';
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM all_tab_columns WHERE owner = v_owner AND table_name = 'FIBER_ENCLOSURE' AND column_name = 'ROOM_NAME';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ENCLOSURE ADD (ROOM_NAME VARCHAR2(120) NULL)';
    END IF;
END;
/

-- 4. Add SHELF_TYPE & CASSETTE_CAPACITY_TOTAL to FIBER_ODF_BLOCK
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM all_tab_columns WHERE owner = v_owner AND table_name = 'FIBER_ODF_BLOCK' AND column_name = 'SHELF_TYPE';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ODF_BLOCK ADD (SHELF_TYPE VARCHAR2(20) DEFAULT ''OFSB'' NOT NULL)';
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM all_tab_columns WHERE owner = v_owner AND table_name = 'FIBER_ODF_BLOCK' AND column_name = 'CASSETTE_CAPACITY_TOTAL';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_ODF_BLOCK ADD (CASSETTE_CAPACITY_TOTAL NUMBER(5) NULL)';
    END IF;
END;
/

-- 5. Add TARGET_ODF_BLOCK_GUID to FIBER_CABLE (links cable visually to its ODF shelf)
DECLARE
    v_owner VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_cnt   NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM all_tab_columns WHERE owner = v_owner AND table_name = 'FIBER_CABLE' AND column_name = 'TARGET_ODF_BLOCK_GUID';
    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_CABLE ADD (TARGET_ODF_BLOCK_GUID VARCHAR2(36) NULL)';
    END IF;
END;
/

-- 6. Allow FIBER_CONNECTION.CASSETTE_GUID NULL (for front-side PATCH cords) and CONN_TYPE = 'PATCH'
DECLARE
    v_owner    VARCHAR2(128) := SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA');
    v_nullable VARCHAR2(1);
    v_cnt      NUMBER;
BEGIN
    SELECT nullable INTO v_nullable
    FROM all_tab_columns
    WHERE owner = v_owner AND table_name = 'FIBER_CONNECTION' AND column_name = 'CASSETTE_GUID';
    IF v_nullable = 'N' THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_CONNECTION MODIFY (CASSETTE_GUID VARCHAR2(36) NULL)';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints
    WHERE owner = v_owner AND table_name = 'FIBER_CONNECTION' AND constraint_name = 'CK_FIBER_CON_TYPE';
    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIBER_CONNECTION DROP CONSTRAINT CK_FIBER_CON_TYPE';
    END IF;
    EXECUTE IMMEDIATE 'ALTER TABLE FIBER_CONNECTION ADD CONSTRAINT CK_FIBER_CON_TYPE CHECK (CONN_TYPE IN (''SPLICE'', ''PARKED'', ''PATCH''))';
END;
/

COMMIT;
