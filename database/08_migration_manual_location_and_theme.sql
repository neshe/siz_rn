-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE TARGET_SCHEMA = ROTA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&TARGET_SCHEMA;

-- =============================================================================
-- Migration Script 08: Allow MANUAL_ADJUSTED location source on FIELD_RECORD
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'FIELD_RECORD' AND CONSTRAINT_NAME = 'CK_REC_LOC_SRC';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE FIELD_RECORD DROP CONSTRAINT CK_REC_LOC_SRC';
    END IF;

    EXECUTE IMMEDIATE q'[
        ALTER TABLE FIELD_RECORD ADD CONSTRAINT CK_REC_LOC_SRC
            CHECK (LOCATION_SOURCE IN ('LIVE_GPS', 'CACHED_LAST_GOOD', 'MANUAL_ADJUSTED', 'NONE'))
    ]';
END;
/
