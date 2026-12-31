-- =============================================================================
-- ROTA — Oracle 19c+ Schema-Only Account (NO AUTHENTICATION) + DESKTOP_USR Grants
-- =============================================================================
-- Run as DBA (SYS / SYSTEM) inside your target Pluggable Database (PDB), e.g.:
--   ALTER SESSION SET CONTAINER = ORCLPDB1;
--
-- Compatible with ALL Oracle clients (DBeaver, SQL Developer, Toad, DataGrip,
-- SQL*Plus, SQLcl) — pure Oracle PL/SQL (no SQL*Plus ACCEPT/SET/PROMPT).
--
-- What this script does:
--   1. Creates `ROTA` as a schema-only account (`NO AUTHENTICATION`) so nobody
--      can log in directly as ROTA.
--   2. Grants `DESKTOP_USR` full DDL/DML/PLSQL privileges to deploy and operate
--      directly on `ROTA` (using plain `User Id=DESKTOP_USR` + `SchemaName=ROTA`).
-- =============================================================================

DECLARE
    c_target_schema      CONSTANT VARCHAR2(128) := UPPER('ROTA');
    c_app_user           CONSTANT VARCHAR2(128) := UPPER('DESKTOP_USR');
    c_default_tablespace CONSTANT VARCHAR2(128) := UPPER('USERS');
    c_temp_tablespace    CONSTANT VARCHAR2(128) := UPPER('TEMP');

    v_cnt NUMBER;
BEGIN
    -- 1. Create ROTA as a schema-only account (NO AUTHENTICATION — direct login disabled)
    SELECT COUNT(*) INTO v_cnt FROM dba_users WHERE username = c_target_schema;

    IF v_cnt = 0 THEN
        EXECUTE IMMEDIATE
            'CREATE USER ' || c_target_schema ||
            ' NO AUTHENTICATION' ||
            ' DEFAULT TABLESPACE ' || c_default_tablespace ||
            ' TEMPORARY TABLESPACE ' || c_temp_tablespace ||
            ' QUOTA UNLIMITED ON ' || c_default_tablespace ||
            ' ACCOUNT UNLOCK';
        DBMS_OUTPUT.PUT_LINE('Created schema-only account (NO AUTHENTICATION): ' || c_target_schema);
    ELSE
        EXECUTE IMMEDIATE 'ALTER USER ' || c_target_schema || ' NO AUTHENTICATION ACCOUNT UNLOCK';
        EXECUTE IMMEDIATE 'ALTER USER ' || c_target_schema || ' QUOTA UNLIMITED ON ' || c_default_tablespace;
        DBMS_OUTPUT.PUT_LINE('Schema ' || c_target_schema || ' already exists (enforced NO AUTHENTICATION + quota)');
    END IF;

    -- 2. Verify DESKTOP_USR exists and grant requested privileges
    SELECT COUNT(*) INTO v_cnt FROM dba_users WHERE username = c_app_user;
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20001, 'User ' || c_app_user || ' does not exist in this PDB.');
    END IF;

    EXECUTE IMMEDIATE 'GRANT
        ALTER SESSION,
        CREATE ANY TABLE, ALTER ANY TABLE, DROP ANY TABLE,
        SELECT ANY TABLE, INSERT ANY TABLE, UPDATE ANY TABLE, DELETE ANY TABLE,
        CREATE ANY INDEX, DROP ANY INDEX,
        CREATE ANY VIEW, DROP ANY VIEW,
        CREATE ANY SEQUENCE, SELECT ANY SEQUENCE, DROP ANY SEQUENCE,
        CREATE ANY PROCEDURE, ALTER ANY PROCEDURE, DROP ANY PROCEDURE, EXECUTE ANY PROCEDURE,
        CREATE ANY TRIGGER, DROP ANY TRIGGER
    TO ' || c_app_user;

    DBMS_OUTPUT.PUT_LINE('Granted privileges to ' || c_app_user || '.');

    -- 3. Grant direct SELECT on corporate user/role/geo tables to ROTA schema
    --    (required for Definer's Rights compilation of ROTA.PKG_FIELD_TRACK)
    FOR g IN (
        SELECT 'GISMASTER.USER_DEFINITIONS'  AS tbl FROM DUAL UNION ALL
        SELECT 'GISMASTER.CITY_ATTRIBUTES'          FROM DUAL UNION ALL
        SELECT 'WEB_REPORT.TTROLE'                  FROM DUAL UNION ALL
        SELECT 'WEB_REPORT.TTUSERROLE'              FROM DUAL UNION ALL
        SELECT 'WEB_REPORT.TTRESOURCE'              FROM DUAL UNION ALL
        SELECT 'WEB_REPORT.TTRESOURCEACTION'        FROM DUAL UNION ALL
        SELECT 'WEB_REPORT.MUDURLUK_LISTE'          FROM DUAL
    ) LOOP
        BEGIN
            EXECUTE IMMEDIATE 'GRANT SELECT ON ' || g.tbl || ' TO ' || c_target_schema;
        EXCEPTION
            WHEN OTHERS THEN
                DBMS_OUTPUT.PUT_LINE('Note: Skipped grant on ' || g.tbl || ' (' || SQLERRM || ')');
        END;
    END LOOP;

    DBMS_OUTPUT.PUT_LINE('Next step: connect as ' || c_app_user || ' and run database/00_deploy_final_schema.sql');
END;
/
