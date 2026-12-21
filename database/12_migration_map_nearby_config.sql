-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration Script 12: Map Nearby Records Discovery Config (SIZ_APP_CONFIG)
--   - MAP_NEARBY_RADIUS_METERS : Radius around device GPS to display non-deleted DB records
--   - MAP_NEARBY_MAX_RECORDS   : Max nearby DB records returned per map query
-- Safe/Idempotent: can be run multiple times on existing databases.
-- =============================================================================

MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'MAP_NEARBY_RADIUS_METERS' AS CONFIG_KEY, '5000' AS CONFIG_VALUE, 'INT' AS VALUE_TYPE, 'MAP' AS CATEGORY,
           'Radius in meters around device location to display non-deleted DB records on the map.' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'MAP_NEARBY_MAX_RECORDS', '200', 'INT', 'MAP',
           'Maximum number of nearby non-deleted DB records returned for the unified map view.' FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE, t.DESCRIPTION = s.DESCRIPTION, t.UPDATED_AT = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

COMMIT;
