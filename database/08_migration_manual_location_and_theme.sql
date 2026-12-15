-- =============================================================================
-- Migration Script 08: Allow MANUAL_ADJUSTED location source on IT_FIELD_RECORD
-- Safe/Idempotent: can be run on existing databases.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM USER_CONSTRAINTS
    WHERE TABLE_NAME = 'IT_FIELD_RECORD' AND CONSTRAINT_NAME = 'CK_IT_REC_LOC_SRC';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE IT_FIELD_RECORD DROP CONSTRAINT CK_IT_REC_LOC_SRC';
    END IF;

    EXECUTE IMMEDIATE q'[
        ALTER TABLE IT_FIELD_RECORD ADD CONSTRAINT CK_IT_REC_LOC_SRC
            CHECK (LOCATION_SOURCE IN ('LIVE_GPS', 'CACHED_LAST_GOOD', 'MANUAL_ADJUSTED', 'NONE'))
    ]';
END;
/
