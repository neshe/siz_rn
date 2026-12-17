-- =============================================================================
-- Migration Script 14: Allow 'IOS' in IT_SYSTEM_LOG.SOURCE Check Constraint
-- Safe/Idempotent: updates CK_IT_SYSLOG_SRC on existing databases for React Native iOS.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM USER_CONSTRAINTS
    WHERE TABLE_NAME = 'IT_SYSTEM_LOG'
      AND CONSTRAINT_NAME = 'CK_IT_SYSLOG_SRC';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE IT_SYSTEM_LOG DROP CONSTRAINT CK_IT_SYSLOG_SRC';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM USER_TABLES
    WHERE TABLE_NAME = 'IT_SYSTEM_LOG';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE q'[ALTER TABLE IT_SYSTEM_LOG ADD CONSTRAINT CK_IT_SYSLOG_SRC CHECK (SOURCE IN ('ANDROID', 'IOS', 'API'))]';
    END IF;
END;
/

COMMIT;
