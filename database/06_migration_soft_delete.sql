-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 06: Soft Delete Support (IS_DELETED = 0 / 1, DELETED_AT)
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND COLUMN_NAME = 'IS_DELETED';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD (
                IS_DELETED NUMBER(1) DEFAULT 0 NOT NULL,
                DELETED_AT TIMESTAMP WITH TIME ZONE NULL
            )
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_RECORD' AND CONSTRAINT_NAME = 'CK_SIZ_REC_DELETED';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_RECORD ADD CONSTRAINT CK_SIZ_REC_DELETED
                CHECK (IS_DELETED IN (0, 1))
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tab_columns WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_PHOTO' AND COLUMN_NAME = 'IS_DELETED';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_PHOTO ADD (
                IS_DELETED NUMBER(1) DEFAULT 0 NOT NULL
            )
        ]';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_FIELD_PHOTO' AND CONSTRAINT_NAME = 'CK_SIZ_PHOTO_DELETED';

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE q'[
            ALTER TABLE SIZ_FIELD_PHOTO ADD CONSTRAINT CK_SIZ_PHOTO_DELETED
                CHECK (IS_DELETED IN (0, 1))
        ]';
    END IF;
END;
/

CREATE OR REPLACE VIEW VW_SIZ_FIELD_RECORDS_DETAIL AS
SELECT
    r.RECORD_GUID,
    r.USERNAME,
    r.DEVICE_ID,
    l1.CODE AS LEVEL1_CODE,
    l1.NAME AS LEVEL1_NAME,
    l2.CODE AS LEVEL2_CODE,
    l2.NAME AS LEVEL2_NAME,
    l3.CODE AS LEVEL3_CODE,
    l3.NAME AS LEVEL3_NAME,
    sel.NAME AS SELECTED_ITEM_NAME,
    sel.DEFAULT_UNIT_COST AS CATALOG_UNIT_COST,
    r.ESTIMATED_COST,
    r.CURRENCY_CODE,
    r.NOTES,
    r.LATITUDE,
    r.LONGITUDE,
    r.ALTITUDE_METERS,
    r.ACCURACY_METERS,
    r.LOCATION_PROVIDER,
    r.LOCATION_SOURCE,
    r.LOCATION_FIX_AGE_SECONDS,
    r.RECOVERY_LATITUDE,
    r.RECOVERY_LONGITUDE,
    r.RECOVERY_ACCURACY_METERS,
    r.RECOVERY_CAPTURED_AT,
    r.USED_SATELLITES,
    r.TOTAL_SATELLITES,
    r.NETWORK_TRANSPORT,
    r.NETWORK_QUALITY_LABEL,
    r.CELLULAR_TYPE,
    r.SIGNAL_DBM,
    r.SIGNAL_LEVEL,
    r.DOWNSTREAM_KBPS,
    (SELECT COUNT(*) FROM SIZ_FIELD_PHOTO p WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PHOTO_COUNT,
    r.CAPTURED_AT,
    r.SYNCED_AT,
    r.STATUS
FROM SIZ_FIELD_RECORD r
JOIN SIZ_DROPDOWN_ITEM l1 ON l1.ID = r.LEVEL1_ITEM_ID
LEFT JOIN SIZ_DROPDOWN_ITEM l2 ON l2.ID = r.LEVEL2_ITEM_ID
LEFT JOIN SIZ_DROPDOWN_ITEM l3 ON l3.ID = r.LEVEL3_ITEM_ID
JOIN SIZ_DROPDOWN_ITEM sel ON sel.ID = r.SELECTED_ITEM_ID
WHERE r.IS_DELETED = 0;
