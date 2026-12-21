-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- InfoTrack Field Data Collection System - Oracle Database DML Seed Script
-- Populates default configuration and sample 2-level & 3-level dropdown trees.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Application Configuration Defaults
-- -----------------------------------------------------------------------------
MERGE INTO SIZ_APP_CONFIG t
USING (
    SELECT 'AUTH_ENABLED' AS CONFIG_KEY, 'false' AS CONFIG_VALUE, 'BOOL' AS VALUE_TYPE, 'AUTH' AS CATEGORY,
           'Enable LDAP + SMS authentication. Disabled by default for initial testing.' AS DESCRIPTION FROM DUAL UNION ALL
    SELECT 'AUTH_SESSION_VALIDITY_HOURS', '16', 'INT', 'AUTH',
           'Session validity period in hours before re-authentication is required.' FROM DUAL UNION ALL
    SELECT 'AUTH_SMS_OTP_EXPIRY_MINUTES', '5', 'INT', 'AUTH',
           'SMS one-time verification code validity in minutes.' FROM DUAL UNION ALL
    SELECT 'AUTH_MAX_OTP_ATTEMPTS', '5', 'INT', 'AUTH',
           'Maximum failed SMS OTP verification attempts before locking the OTP.' FROM DUAL UNION ALL
    SELECT 'PHOTO_RETENTION_DAYS', '30', 'INT', 'PHOTO',
           'Number of days to retain captured photos on local Android device storage.' FROM DUAL UNION ALL
    SELECT 'PHOTO_QUALITY_LEVEL', 'BALANCED', 'STRING', 'PHOTO',
           'Photo save quality level: MAXIMUM (native full-res 100%), HIGH (90%, 2560px), BALANCED (82%, 1920px), COMPACT (72%, 1280px).' FROM DUAL UNION ALL
    SELECT 'CAMERA_AF_TIMEOUT_MS', '900', 'INT', 'PHOTO',
           'Max wait time in ms for shutter autofocus lock on compatible devices (0 disables shutter AF wait).' FROM DUAL UNION ALL
    SELECT 'GPS_REQUIRED_ACCURACY_METERS', '15.0', 'DECIMAL', 'GPS',
           'Target horizontal GPS accuracy in meters required when capturing photos.' FROM DUAL UNION ALL
    SELECT 'GPS_BLOCK_ON_POOR_ACCURACY', 'false', 'BOOL', 'GPS',
           'If true, strictly block photo capture when accuracy exceeds threshold; if false, warn only.' FROM DUAL UNION ALL
    SELECT 'GPS_BREADCRUMB_INTERVAL_SECONDS', '10', 'INT', 'GPS',
           'Interval in seconds to cache accurate GPS fixes locally for indoor/basement fallback.' FROM DUAL UNION ALL
    SELECT 'GPS_LIVE_FRESHNESS_SECONDS', '30', 'INT', 'GPS',
           'Maximum age in seconds for a live GPS fix to be considered fresh before falling back to cache.' FROM DUAL UNION ALL
    SELECT 'GPS_BREADCRUMB_RETENTION_MINUTES', '60', 'INT', 'GPS',
           'Retention duration in minutes for local SQLite GPS breadcrumb history.' FROM DUAL UNION ALL
    SELECT 'GPS_CACHE_FALLBACK_ENABLED', 'true', 'BOOL', 'GPS',
           'Enable falling back to latest cached good GPS fix when live GPS is unavailable or poor.' FROM DUAL UNION ALL
    SELECT 'GPS_CACHE_MAX_AGE_MINUTES', '15', 'INT', 'GPS',
           'Maximum age in minutes of a cached last-good GPS fix eligible for no-GPS fallback.' FROM DUAL UNION ALL
    SELECT 'GPS_RECOVERY_ENABLED', 'true', 'BOOL', 'GPS',
           'Enable automatically attaching RECOVERY_* exit coordinates to recent offline/cached records when GPS returns.' FROM DUAL UNION ALL
    SELECT 'GPS_RECOVERY_WINDOW_MINUTES', '10', 'INT', 'GPS',
           'Window in minutes after a no-GPS/cached capture during which a recovered GPS fix is also attached.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_NETWORK_TYPE', 'CELLULAR_4G', 'STRING', 'SYNC',
           'Minimum network quality for background sync: ANY, CELLULAR_3G, CELLULAR_4G, WIFI_ONLY.' FROM DUAL UNION ALL
    SELECT 'SYNC_REQUIRE_VALIDATED_INTERNET', 'true', 'BOOL', 'SYNC',
           'Require NET_CAPABILITY_VALIDATED before running background sync.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_SIGNAL_LEVEL', '2', 'INT', 'SYNC',
           'Minimum signal bar level (0..4) required for background sync.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_DOWNSTREAM_KBPS', '500', 'INT', 'SYNC',
           'Minimum OS-reported downstream link bandwidth (Kbps) for background sync.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_UPSTREAM_KBPS', '250', 'INT', 'SYNC',
           'Minimum OS-reported upstream link bandwidth (Kbps) for background sync/upload.' FROM DUAL UNION ALL
    SELECT 'SYNC_INTERVAL_MINUTES', '15', 'INT', 'SYNC',
           'Periodic background sync interval in minutes.' FROM DUAL UNION ALL
    SELECT 'SYNC_MIN_PERIODIC_INTERVAL_MINUTES', '15', 'INT', 'SYNC',
           'Minimum allowed periodic background sync interval clamp in minutes (Android OS floor is 15).' FROM DUAL UNION ALL
    SELECT 'HTTP_CONNECT_TIMEOUT_MS', '8000', 'INT', 'NETWORK',
           'HTTP connect timeout in milliseconds for Android API requests.' FROM DUAL UNION ALL
    SELECT 'HTTP_READ_TIMEOUT_MS', '15000', 'INT', 'NETWORK',
           'HTTP read timeout in milliseconds for Android API requests.' FROM DUAL UNION ALL
    SELECT 'MAP_TILE_URL_TEMPLATE', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', 'STRING', 'MAP',
           'Slippy map XYZ tile URL template used by Records and Capture basemaps.' FROM DUAL UNION ALL
    SELECT 'MAP_DEFAULT_CENTER_LAT', '39.9208', 'DECIMAL', 'MAP',
           'Initial default map center latitude before any GPS fix or record is available.' FROM DUAL UNION ALL
    SELECT 'MAP_DEFAULT_CENTER_LON', '32.8541', 'DECIMAL', 'MAP',
           'Initial default map center longitude before any GPS fix or record is available.' FROM DUAL UNION ALL
    SELECT 'FILE_UPLOAD_ENABLED', 'false', 'BOOL', 'UPLOAD',
           'If false, only insert photo metadata to Oracle and keep files locally (first test version).' FROM DUAL UNION ALL
    SELECT 'FILE_UPLOAD_API_URL', 'https://files.example.local/api/v1/fileupload', 'STRING', 'UPLOAD',
           'External fileupload API endpoint URL for future binary photo uploads.' FROM DUAL UNION ALL
    SELECT 'SHOW_DEBUG_TABS', 'false', 'BOOL', 'DEBUG',
           'Global default for showing GNSS & Network telemetry tabs (can be overridden per user in SIZ_USER_CONFIG).' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_ENABLED', 'true', 'BOOL', 'TELEMETRY',
           'Master switch for Android operational and crash telemetry collection.' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_MIN_LOG_LEVEL', 'INFO', 'STRING', 'TELEMETRY',
           'Minimum Android operational log level to record: DEBUG, INFO, WARN, ERROR.' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_ANALYTICS_ENABLED', 'true', 'BOOL', 'TELEMETRY',
           'Enable Layer 3 user behavior & input analytics events (screen flow, form timing, pin drag distance).' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_BATCH_SIZE', '100', 'INT', 'TELEMETRY',
           'Maximum number of telemetry records sent per GZIP batch upload.' FROM DUAL UNION ALL
    SELECT 'TELEMETRY_LOCAL_MAX_ROWS', '2000', 'INT', 'TELEMETRY',
           'Ring-buffer cap for local Android SQLite app_telemetry_logs table.' FROM DUAL UNION ALL
    SELECT 'API_LOG_ENABLED', 'true', 'BOOL', 'TELEMETRY',
           'Enable asynchronous .NET 10 backend HTTP request & exception logging into SIZ_SYSTEM_LOG.' FROM DUAL
) s
ON (t.CONFIG_KEY = s.CONFIG_KEY)
WHEN MATCHED THEN
    UPDATE SET t.CONFIG_VALUE = s.CONFIG_VALUE,
               t.VALUE_TYPE   = s.VALUE_TYPE,
               t.CATEGORY     = s.CATEGORY,
               t.DESCRIPTION  = s.DESCRIPTION,
               t.UPDATED_AT   = SYSTIMESTAMP
WHEN NOT MATCHED THEN
    INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
    VALUES (s.CONFIG_KEY, s.CONFIG_VALUE, s.VALUE_TYPE, s.CATEGORY, s.DESCRIPTION);

-- -----------------------------------------------------------------------------
-- 2. Sample Hierarchical Dropdown Data
--    Demonstrates:
--      - 2-level hierarchy: POLE -> Leaning Pole / Broken Crossarm / Corroded Base
--      - 2-level hierarchy: MANHOLE -> No Cover / Broken Cover / Flooded Chamber
--      - 3-level hierarchy: CABINET -> Door Damage -> Hinge Broken / Lock Missing / Panel Bent
--      - 3-level hierarchy: CABLE -> Overhead Line -> Low Sag / Insulation Torn
-- -----------------------------------------------------------------------------

-- Level 1: Layers
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (100, NULL, 1, 'LAYER_POLE', 'Pole', 'Utility pole infrastructure', 10, NULL, 'OVERHEAD', 1.0);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (200, NULL, 1, 'LAYER_MANHOLE', 'Manhole', 'Underground access manhole', 20, NULL, 'UNDERGROUND', 1.2);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (300, NULL, 1, 'LAYER_CABINET', 'Street Cabinet', 'Distribution street cabinet', 30, NULL, 'SURFACE', 1.5);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (400, NULL, 1, 'LAYER_CABLE', 'Cable', 'Fiber or copper cable span', 40, NULL, 'LINE', 1.1);

-- Level 2: Pole (2-level branch)
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1, SPARE_FLAG_1)
VALUES (101, 100, 2, 'POLE_LEANING', 'Leaning Pole', 'Pole tilted beyond safe tolerance', 10, 450.00, 'HIGH_PRIORITY', 4.0, 1);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1, SPARE_FLAG_1)
VALUES (102, 100, 2, 'POLE_BROKEN_CROSSARM', 'Broken Crossarm', 'Damaged or detached crossarm bracket', 20, 280.00, 'MEDIUM_PRIORITY', 2.5, 0);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1, SPARE_FLAG_1)
VALUES (103, 100, 2, 'POLE_CORRODED_BASE', 'Corroded Base', 'Severe rust or rot at ground line', 30, 620.00, 'HIGH_PRIORITY', 5.0, 1);

-- Level 2: Manhole (2-level branch)
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1, SPARE_FLAG_1)
VALUES (201, 200, 2, 'MH_NO_COVER', 'No Cover', 'Missing manhole cover - immediate safety hazard', 10, 350.00, 'CRITICAL', 1.5, 1);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1, SPARE_FLAG_1)
VALUES (202, 200, 2, 'MH_BROKEN_COVER', 'Broken Cover', 'Cracked or shattered manhole cover', 20, 320.00, 'HIGH_PRIORITY', 1.5, 1);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1, SPARE_FLAG_1)
VALUES (203, 200, 2, 'MH_FLOODED', 'Flooded Chamber', 'Standing water inside chamber requiring pumping', 30, 190.00, 'MEDIUM_PRIORITY', 2.0, 0);

-- Level 2: Street Cabinet (3-level branch)
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1)
VALUES (301, 300, 2, 'CAB_DOOR_DAMAGE', 'Door Damage', 'Physical damage to cabinet access door', 10, NULL, 'ENCLOSURE');

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1)
VALUES (302, 300, 2, 'CAB_POWER_ISSUE', 'Power / Cooling Issue', 'Electrical or ventilation fault', 20, NULL, 'ELECTRICAL');

-- Level 3: Street Cabinet -> Door Damage
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (3011, 301, 3, 'CAB_DOOR_HINGE', 'Hinge Broken', 'Door hinge snapped or detached', 10, 140.00, 'HARDWARE', 1.0);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (3012, 301, 3, 'CAB_DOOR_LOCK', 'Lock Missing / Tampered', 'Security lock damaged or missing', 20, 95.00, 'SECURITY', 0.5);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (3013, 301, 3, 'CAB_DOOR_PANEL', 'Panel Bent / Impact', 'Vehicle impact or bent door frame', 30, 520.00, 'STRUCTURAL', 4.0);

-- Level 3: Street Cabinet -> Power / Cooling Issue
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (3021, 302, 3, 'CAB_FAN_FAIL', 'Cooling Fan Failed', 'Cabinet exhaust fan not spinning', 10, 175.00, 'COOLING', 1.5);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (3022, 302, 3, 'CAB_BREAKER_TRIP', 'Breaker Tripped', 'Main breaker repeatedly tripping', 20, 210.00, 'ELECTRICAL', 2.0);

-- Level 2: Cable (3-level branch)
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1)
VALUES (401, 400, 2, 'CABLE_OVERHEAD', 'Overhead Line', 'Aerial cable span issue', 10, NULL, 'AERIAL');

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1)
VALUES (402, 400, 2, 'CABLE_UNDERGROUND', 'Underground Conduit', 'Buried duct or cable damage', 20, NULL, 'DUCT');

-- Level 3: Cable -> Overhead Line
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (4011, 401, 3, 'CABLE_OH_SAG', 'Low Sag Clearance', 'Cable hanging below safe road clearance', 10, 310.00, 'SAFETY', 2.5);

INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (4012, 401, 3, 'CABLE_OH_JACKET', 'Outer Jacket Torn', 'Damaged cable sheath exposed to weather', 20, 240.00, 'SPLICE', 2.0);

-- Level 3: Cable -> Underground Conduit
INSERT INTO SIZ_DROPDOWN_ITEM (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, DEFAULT_UNIT_COST, SPARE_STR_1, SPARE_NUM_1)
VALUES (4021, 402, 3, 'CABLE_UG_EXPOSED', 'Exposed Conduit', 'Erosion or excavation exposed buried duct', 10, 480.00, 'CIVIL', 4.0);

COMMIT;
