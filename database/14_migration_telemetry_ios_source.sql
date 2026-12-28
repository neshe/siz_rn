-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE TARGET_SCHEMA = ROTA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&TARGET_SCHEMA;

-- =============================================================================
-- Migration Script 14: Allow 'IOS' in SYSTEM_LOG.SOURCE Check Constraint
-- Safe/Idempotent: updates CK_SYSLOG_SRC on existing databases for React Native iOS.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SYSTEM_LOG'
      AND CONSTRAINT_NAME = 'CK_SYSLOG_SRC';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SYSTEM_LOG DROP CONSTRAINT CK_SYSLOG_SRC';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SYSTEM_LOG';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE q'[ALTER TABLE SYSTEM_LOG ADD CONSTRAINT CK_SYSLOG_SRC CHECK (SOURCE IN ('ANDROID', 'IOS', 'API'))]';
    END IF;
END;
/

COMMIT;
