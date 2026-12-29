-- =============================================================================
-- SİZ (Sahanın İzi) — Master Oracle Deployment Script
-- Prompts (or accepts parameter) for target schema name at deploy time,
-- switches CURRENT_SCHEMA, and executes all DDL / DML / Migration scripts 01..20.
--
-- Usage (SQL*Plus / SQLcl / SQL Developer):
--   Interactive:  @database/00_deploy_all.sql
--   Non-inter.:   DEFINE TARGET_SCHEMA = ROTA
--                 @database/00_deploy_all.sql
-- =============================================================================
SET DEFINE ON
SET VERIFY OFF
SET SERVEROUTPUT ON

ACCEPT TARGET_SCHEMA CHAR DEFAULT 'ROTA' PROMPT 'Hedef Oracle Schema Adı [ROTA]: '

PROMPT === Deploying SİZ (Sahanın İzi) into schema: &TARGET_SCHEMA ===
ALTER SESSION SET CURRENT_SCHEMA = &TARGET_SCHEMA;

@@01_ddl_schema.sql
@@02_dml_seed_data.sql
@@03_views.sql
@@04_migration_gps_fallback.sql
@@05_migration_user_debug_tabs.sql
@@06_migration_soft_delete.sql
@@07_migration_amount.sql
@@08_migration_manual_location_and_theme.sql
@@09_migration_orig_gps_upstream_photo_quality.sql
@@10_migration_operational_configs.sql
@@11_migration_system_log.sql
@@12_migration_map_nearby_config.sql
@@13_migration_dynamic_tasks_and_roles.sql
@@14_migration_telemetry_ios_source.sql
@@15_migration_wkt_geometry.sql
@@16_seed_test_roles_users_tasks.sql
@@17_migration_task_type_icons.sql
@@18_migration_pkg_infotrack.sql
@@19_migration_geojson_status_version.sql
@@20_migration_openiddict_and_security.sql
@@22_migration_user_active_status.sql
@@23_migration_fiber_splice_tracking.sql

PROMPT === SİZ Deployment Completed Successfully on schema &TARGET_SCHEMA ===
