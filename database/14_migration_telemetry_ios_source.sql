-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 14: Allow 'IOS' in SIZ_SYSTEM_LOG.SOURCE Check Constraint
-- Safe/Idempotent: updates CK_SIZ_SYSLOG_SRC on existing databases for React Native iOS.
-- =============================================================================

DECLARE
    v_cnt NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM all_constraints WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_SYSTEM_LOG'
      AND CONSTRAINT_NAME = 'CK_SIZ_SYSLOG_SRC';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE SIZ_SYSTEM_LOG DROP CONSTRAINT CK_SIZ_SYSLOG_SRC';
    END IF;

    SELECT COUNT(*) INTO v_cnt
    FROM all_tables WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AND TABLE_NAME = 'SIZ_SYSTEM_LOG';

    IF v_cnt > 0 THEN
        EXECUTE IMMEDIATE q'[ALTER TABLE SIZ_SYSTEM_LOG ADD CONSTRAINT CK_SIZ_SYSLOG_SRC CHECK (SOURCE IN ('ANDROID', 'IOS', 'API'))]';
    END IF;
END;
/

COMMIT;
