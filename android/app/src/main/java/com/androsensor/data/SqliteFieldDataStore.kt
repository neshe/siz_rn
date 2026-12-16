package com.androsensor.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.androsensor.BuildConfig

class SqliteFieldDataStore(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION),
    LocalFieldDataStore {

    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE dropdown_items (
                id INTEGER PRIMARY KEY,
                parent_id INTEGER,
                level_no INTEGER NOT NULL,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT,
                sort_order INTEGER NOT NULL DEFAULT 0,
                is_active INTEGER NOT NULL DEFAULT 1,
                default_unit_cost REAL,
                currency_code TEXT NOT NULL DEFAULT 'USD',
                spare_str_1 TEXT,
                spare_str_2 TEXT,
                spare_str_3 TEXT,
                spare_num_1 REAL,
                spare_num_2 REAL,
                spare_num_3 REAL,
                spare_flag_1 INTEGER,
                spare_flag_2 INTEGER,
                extra_json TEXT
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_dd_parent ON dropdown_items(parent_id, sort_order)")

        db.execSQL(
            """
            CREATE TABLE field_records (
                record_guid TEXT PRIMARY KEY,
                level1_item_id INTEGER NOT NULL,
                level2_item_id INTEGER,
                level3_item_id INTEGER,
                selected_item_id INTEGER NOT NULL,
                dropdown_path_label TEXT NOT NULL,
                dropdown_path_json TEXT NOT NULL,
                notes TEXT NOT NULL,
                amount INTEGER NOT NULL DEFAULT 1,
                estimated_cost REAL,
                currency_code TEXT NOT NULL DEFAULT 'USD',
                latitude REAL,
                longitude REAL,
                altitude_meters REAL,
                accuracy_meters REAL,
                location_provider TEXT,
                location_source TEXT NOT NULL DEFAULT 'LIVE_GPS',
                location_fix_age_seconds INTEGER,
                orig_latitude REAL,
                orig_longitude REAL,
                orig_accuracy_meters REAL,
                orig_location_provider TEXT,
                orig_location_source TEXT,
                used_satellites INTEGER,
                total_satellites INTEGER,
                recovery_latitude REAL,
                recovery_longitude REAL,
                recovery_accuracy_meters REAL,
                recovery_captured_at_millis INTEGER,
                network_transport TEXT,
                network_quality_label TEXT,
                cellular_type TEXT,
                signal_dbm INTEGER,
                signal_level INTEGER,
                downstream_kbps INTEGER,
                upstream_kbps INTEGER,
                captured_at_millis INTEGER NOT NULL,
                sync_status TEXT NOT NULL DEFAULT 'PENDING',
                sync_error TEXT
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE field_photos (
                photo_guid TEXT PRIMARY KEY,
                record_guid TEXT NOT NULL,
                sequence_no INTEGER NOT NULL,
                file_name TEXT NOT NULL,
                local_uri TEXT NOT NULL,
                file_size_bytes INTEGER NOT NULL DEFAULT 0,
                latitude REAL,
                longitude REAL,
                altitude_meters REAL,
                accuracy_meters REAL,
                location_provider TEXT,
                location_source TEXT NOT NULL DEFAULT 'LIVE_GPS',
                location_fix_age_seconds INTEGER,
                is_primary_location INTEGER NOT NULL DEFAULT 0,
                upload_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
                captured_at_millis INTEGER NOT NULL,
                local_deleted INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY(record_guid) REFERENCES field_records(record_guid) ON DELETE CASCADE
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_photo_rec ON field_photos(record_guid, sequence_no)")

        db.execSQL(
            """
            CREATE TABLE gps_breadcrumbs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                latitude REAL NOT NULL,
                longitude REAL NOT NULL,
                altitude_meters REAL,
                accuracy_meters REAL NOT NULL,
                provider TEXT,
                captured_at_millis INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_gps_crumb_time ON gps_breadcrumbs(captured_at_millis DESC)")

        db.execSQL(
            """
            CREATE TABLE app_telemetry_logs (
                log_guid TEXT PRIMARY KEY,
                layer TEXT NOT NULL,
                log_level TEXT NOT NULL,
                category TEXT,
                event_name TEXT,
                message TEXT,
                stack_trace TEXT,
                payload_json TEXT,
                username TEXT,
                device_id TEXT,
                app_version TEXT,
                os_version TEXT,
                screen_name TEXT,
                http_method TEXT,
                http_path TEXT,
                http_status_code INTEGER,
                duration_ms INTEGER,
                occurred_at_millis INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_tel_layer_time ON app_telemetry_logs(layer, occurred_at_millis ASC)")

        seedDefaultDropdowns(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE field_records ADD COLUMN location_source TEXT NOT NULL DEFAULT 'LIVE_GPS'")
            db.execSQL("ALTER TABLE field_records ADD COLUMN location_fix_age_seconds INTEGER")
            db.execSQL("ALTER TABLE field_records ADD COLUMN recovery_latitude REAL")
            db.execSQL("ALTER TABLE field_records ADD COLUMN recovery_longitude REAL")
            db.execSQL("ALTER TABLE field_records ADD COLUMN recovery_accuracy_meters REAL")
            db.execSQL("ALTER TABLE field_records ADD COLUMN recovery_captured_at_millis INTEGER")
            db.execSQL("ALTER TABLE field_photos ADD COLUMN location_source TEXT NOT NULL DEFAULT 'LIVE_GPS'")
            db.execSQL("ALTER TABLE field_photos ADD COLUMN location_fix_age_seconds INTEGER")
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS gps_breadcrumbs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    latitude REAL NOT NULL,
                    longitude REAL NOT NULL,
                    altitude_meters REAL,
                    accuracy_meters REAL NOT NULL,
                    provider TEXT,
                    captured_at_millis INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_gps_crumb_time ON gps_breadcrumbs(captured_at_millis DESC)")
        }
        if (oldVersion < 3) {
            db.execSQL("ALTER TABLE field_records ADD COLUMN amount INTEGER NOT NULL DEFAULT 1")
        }
        if (oldVersion < 4) {
            db.execSQL("ALTER TABLE field_records ADD COLUMN orig_latitude REAL")
            db.execSQL("ALTER TABLE field_records ADD COLUMN orig_longitude REAL")
            db.execSQL("ALTER TABLE field_records ADD COLUMN orig_accuracy_meters REAL")
            db.execSQL("ALTER TABLE field_records ADD COLUMN orig_location_provider TEXT")
            db.execSQL("ALTER TABLE field_records ADD COLUMN orig_location_source TEXT")
            db.execSQL("ALTER TABLE field_records ADD COLUMN upstream_kbps INTEGER")
        }
        if (oldVersion < 5) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS app_telemetry_logs (
                    log_guid TEXT PRIMARY KEY,
                    layer TEXT NOT NULL,
                    log_level TEXT NOT NULL,
                    category TEXT,
                    event_name TEXT,
                    message TEXT,
                    stack_trace TEXT,
                    payload_json TEXT,
                    username TEXT,
                    device_id TEXT,
                    app_version TEXT,
                    os_version TEXT,
                    screen_name TEXT,
                    http_method TEXT,
                    http_path TEXT,
                    http_status_code INTEGER,
                    duration_ms INTEGER,
                    occurred_at_millis INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_tel_layer_time ON app_telemetry_logs(layer, occurred_at_millis ASC)")
        }
    }

    private fun seedDefaultDropdowns(db: SQLiteDatabase) {
        val defaults = listOf(
            // Level 1
            DropdownItem(100, null, 1, "LAYER_POLE", "Pole", "Utility pole infrastructure", 10, true, null, "USD", "OVERHEAD", spareNum1 = 1.0),
            DropdownItem(200, null, 1, "LAYER_MANHOLE", "Manhole", "Underground access manhole", 20, true, null, "USD", "UNDERGROUND", spareNum1 = 1.2),
            DropdownItem(300, null, 1, "LAYER_CABINET", "Street Cabinet", "Distribution street cabinet", 30, true, null, "USD", "SURFACE", spareNum1 = 1.5),
            DropdownItem(400, null, 1, "LAYER_CABLE", "Cable", "Fiber or copper cable span", 40, true, null, "USD", "LINE", spareNum1 = 1.1),
            // Level 2: Pole
            DropdownItem(101, 100, 2, "POLE_LEANING", "Leaning Pole", "Pole tilted beyond safe tolerance", 10, true, 450.0, "USD", "HIGH_PRIORITY", spareNum1 = 4.0, spareFlag1 = true),
            DropdownItem(102, 100, 2, "POLE_BROKEN_CROSSARM", "Broken Crossarm", "Damaged crossarm bracket", 20, true, 280.0, "USD", "MEDIUM_PRIORITY", spareNum1 = 2.5, spareFlag1 = false),
            DropdownItem(103, 100, 2, "POLE_CORRODED_BASE", "Corroded Base", "Severe rust or rot at ground line", 30, true, 620.0, "USD", "HIGH_PRIORITY", spareNum1 = 5.0, spareFlag1 = true),
            // Level 2: Manhole
            DropdownItem(201, 200, 2, "MH_NO_COVER", "No Cover", "Missing manhole cover", 10, true, 350.0, "USD", "CRITICAL", spareNum1 = 1.5, spareFlag1 = true),
            DropdownItem(202, 200, 2, "MH_BROKEN_COVER", "Broken Cover", "Cracked or shattered manhole cover", 20, true, 320.0, "USD", "HIGH_PRIORITY", spareNum1 = 1.5, spareFlag1 = true),
            DropdownItem(203, 200, 2, "MH_FLOODED", "Flooded Chamber", "Standing water inside chamber", 30, true, 190.0, "USD", "MEDIUM_PRIORITY", spareNum1 = 2.0, spareFlag1 = false),
            // Level 2: Street Cabinet (3-level)
            DropdownItem(301, 300, 2, "CAB_DOOR_DAMAGE", "Door Damage", "Physical damage to access door", 10, true, null, "USD", "ENCLOSURE"),
            DropdownItem(302, 300, 2, "CAB_POWER_ISSUE", "Power / Cooling Issue", "Electrical or ventilation fault", 20, true, null, "USD", "ELECTRICAL"),
            // Level 3: Street Cabinet
            DropdownItem(3011, 301, 3, "CAB_DOOR_HINGE", "Hinge Broken", "Door hinge snapped", 10, true, 140.0, "USD", "HARDWARE", spareNum1 = 1.0),
            DropdownItem(3012, 301, 3, "CAB_DOOR_LOCK", "Lock Missing / Tampered", "Security lock damaged", 20, true, 95.0, "USD", "SECURITY", spareNum1 = 0.5),
            DropdownItem(3013, 301, 3, "CAB_DOOR_PANEL", "Panel Bent / Impact", "Vehicle impact on door", 30, true, 520.0, "USD", "STRUCTURAL", spareNum1 = 4.0),
            DropdownItem(3021, 302, 3, "CAB_FAN_FAIL", "Cooling Fan Failed", "Exhaust fan not spinning", 10, true, 175.0, "USD", "COOLING", spareNum1 = 1.5),
            DropdownItem(3022, 302, 3, "CAB_BREAKER_TRIP", "Breaker Tripped", "Main breaker tripping", 20, true, 210.0, "USD", "ELECTRICAL", spareNum1 = 2.0),
            // Level 2 & 3: Cable
            DropdownItem(401, 400, 2, "CABLE_OVERHEAD", "Overhead Line", "Aerial cable span issue", 10, true, null, "USD", "AERIAL"),
            DropdownItem(402, 400, 2, "CABLE_UNDERGROUND", "Underground Conduit", "Buried duct damage", 20, true, null, "USD", "DUCT"),
            DropdownItem(4011, 401, 3, "CABLE_OH_SAG", "Low Sag Clearance", "Cable below safe clearance", 10, true, 310.0, "USD", "SAFETY", spareNum1 = 2.5),
            DropdownItem(4012, 401, 3, "CABLE_OH_JACKET", "Outer Jacket Torn", "Damaged cable sheath", 20, true, 240.0, "USD", "SPLICE", spareNum1 = 2.0),
            DropdownItem(4021, 402, 3, "CABLE_UG_EXPOSED", "Exposed Conduit", "Excavation exposed buried duct", 10, true, 480.0, "USD", "CIVIL", spareNum1 = 4.0)
        )
        defaults.forEach { insertDropdownRow(db, it) }
    }

    private fun insertDropdownRow(db: SQLiteDatabase, item: DropdownItem) {
        val cv = ContentValues().apply {
            put("id", item.id)
            if (item.parentId != null) put("parent_id", item.parentId) else putNull("parent_id")
            put("level_no", item.levelNo)
            put("code", item.code)
            put("name", item.name)
            put("description", item.description)
            put("sort_order", item.sortOrder)
            put("is_active", if (item.isActive) 1 else 0)
            if (item.defaultUnitCost != null) put("default_unit_cost", item.defaultUnitCost) else putNull("default_unit_cost")
            put("currency_code", item.currencyCode)
            put("spare_str_1", item.spareStr1)
            put("spare_str_2", item.spareStr2)
            put("spare_str_3", item.spareStr3)
            if (item.spareNum1 != null) put("spare_num_1", item.spareNum1) else putNull("spare_num_1")
            if (item.spareNum2 != null) put("spare_num_2", item.spareNum2) else putNull("spare_num_2")
            if (item.spareNum3 != null) put("spare_num_3", item.spareNum3) else putNull("spare_num_3")
            if (item.spareFlag1 != null) put("spare_flag_1", if (item.spareFlag1) 1 else 0) else putNull("spare_flag_1")
            if (item.spareFlag2 != null) put("spare_flag_2", if (item.spareFlag2) 1 else 0) else putNull("spare_flag_2")
            put("extra_json", item.extraJson)
        }
        db.insertWithOnConflict("dropdown_items", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    override fun getAllDropdownItems(): List<DropdownItem> {
        val list = mutableListOf<DropdownItem>()
        readableDatabase.rawQuery(
            "SELECT * FROM dropdown_items WHERE is_active = 1 ORDER BY level_no ASC, sort_order ASC, id ASC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    DropdownItem(
                        id = c.getLong(c.getColumnIndexOrThrow("id")),
                        parentId = if (c.isNull(c.getColumnIndexOrThrow("parent_id"))) null else c.getLong(c.getColumnIndexOrThrow("parent_id")),
                        levelNo = c.getInt(c.getColumnIndexOrThrow("level_no")),
                        code = c.getString(c.getColumnIndexOrThrow("code")),
                        name = c.getString(c.getColumnIndexOrThrow("name")),
                        description = c.getString(c.getColumnIndexOrThrow("description")),
                        sortOrder = c.getInt(c.getColumnIndexOrThrow("sort_order")),
                        isActive = c.getInt(c.getColumnIndexOrThrow("is_active")) == 1,
                        defaultUnitCost = if (c.isNull(c.getColumnIndexOrThrow("default_unit_cost"))) null else c.getDouble(c.getColumnIndexOrThrow("default_unit_cost")),
                        currencyCode = c.getString(c.getColumnIndexOrThrow("currency_code")) ?: "USD",
                        spareStr1 = c.getString(c.getColumnIndexOrThrow("spare_str_1")),
                        spareStr2 = c.getString(c.getColumnIndexOrThrow("spare_str_2")),
                        spareStr3 = c.getString(c.getColumnIndexOrThrow("spare_str_3")),
                        spareNum1 = if (c.isNull(c.getColumnIndexOrThrow("spare_num_1"))) null else c.getDouble(c.getColumnIndexOrThrow("spare_num_1")),
                        spareNum2 = if (c.isNull(c.getColumnIndexOrThrow("spare_num_2"))) null else c.getDouble(c.getColumnIndexOrThrow("spare_num_2")),
                        spareNum3 = if (c.isNull(c.getColumnIndexOrThrow("spare_num_3"))) null else c.getDouble(c.getColumnIndexOrThrow("spare_num_3")),
                        spareFlag1 = if (c.isNull(c.getColumnIndexOrThrow("spare_flag_1"))) null else c.getInt(c.getColumnIndexOrThrow("spare_flag_1")) == 1,
                        spareFlag2 = if (c.isNull(c.getColumnIndexOrThrow("spare_flag_2"))) null else c.getInt(c.getColumnIndexOrThrow("spare_flag_2")) == 1,
                        extraJson = c.getString(c.getColumnIndexOrThrow("extra_json"))
                    )
                )
            }
        }
        return list
    }

    override fun replaceDropdownItems(items: List<DropdownItem>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("dropdown_items", null, null)
            items.forEach { insertDropdownRow(db, it) }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    override fun getAppConfig(): AppConfig {
        val lastSync = prefs.getLong("last_bootstrap_sync", -1L)
        return AppConfig(
            apiBaseUrl = prefs.getString("api_base_url", "http://10.0.2.2:5000") ?: "http://10.0.2.2:5000",
            authEnabled = prefs.getBoolean("auth_enabled", false),
            authSessionValidityHours = prefs.getInt("auth_session_hours", 16),
            authSmsOtpExpiryMinutes = prefs.getInt("auth_otp_minutes", 5),
            authMaxOtpAttempts = prefs.getInt("auth_max_otp_attempts", 5),
            photoRetentionDays = prefs.getInt("photo_retention_days", 30),
            photoQualityLevel = prefs.getString("photo_quality_level", PhotoQualityLevel.BALANCED.name)
                ?: PhotoQualityLevel.BALANCED.name,
            cameraAfTimeoutMs = prefs.getInt("camera_af_timeout_ms", 900),
            gpsRequiredAccuracyMeters = prefs.getFloat("gps_req_acc", 15.0f).toDouble(),
            gpsBlockOnPoorAccuracy = prefs.getBoolean("gps_block_poor", false),
            gpsBreadcrumbIntervalSeconds = prefs.getInt("gps_crumb_sec", 10),
            gpsLiveFreshnessSeconds = prefs.getInt("gps_live_fresh_sec", 30),
            gpsBreadcrumbRetentionMinutes = prefs.getInt("gps_crumb_ret_min", 60),
            gpsCacheFallbackEnabled = prefs.getBoolean("gps_cache_fallback_enabled", true),
            gpsCacheMaxAgeMinutes = prefs.getInt("gps_cache_max_min", 15),
            gpsRecoveryEnabled = prefs.getBoolean("gps_recovery_enabled", true),
            gpsRecoveryWindowMinutes = prefs.getInt("gps_recovery_win_min", 10),
            syncMinNetworkType = prefs.getString("sync_min_net", "CELLULAR_4G") ?: "CELLULAR_4G",
            syncRequireValidatedInternet = prefs.getBoolean("sync_req_valid", true),
            syncMinSignalLevel = prefs.getInt("sync_min_signal", 2),
            syncMinDownstreamKbps = prefs.getInt("sync_min_kbps", 500),
            syncMinUpstreamKbps = prefs.getInt("sync_min_up_kbps", 250),
            syncIntervalMinutes = prefs.getInt("sync_interval_min", 15),
            syncMinPeriodicIntervalMinutes = prefs.getInt("sync_min_periodic_min", 15),
            httpConnectTimeoutMs = prefs.getInt("http_connect_timeout_ms", 8000),
            httpReadTimeoutMs = prefs.getInt("http_read_timeout_ms", 15000),
            mapTileUrlTemplate = prefs.getString("map_tile_url", "https://tile.openstreetmap.org/{z}/{x}/{y}.png")
                ?: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
            mapDefaultCenterLat = prefs.getFloat("map_center_lat", 39.9208f).toDouble(),
            mapDefaultCenterLon = prefs.getFloat("map_center_lon", 32.8541f).toDouble(),
            fileUploadEnabled = prefs.getBoolean("file_upload_enabled", false),
            fileUploadApiUrl = prefs.getString("file_upload_url", "https://files.example.local/api/v1/fileupload")
                ?: "https://files.example.local/api/v1/fileupload",
            showDebugTabs = prefs.getBoolean("show_debug_tabs", BuildConfig.DEFAULT_SHOW_DEBUG_TABS),
            telemetryEnabled = prefs.getBoolean("telemetry_enabled", true),
            telemetryMinLogLevel = prefs.getString("telemetry_min_level", "INFO") ?: "INFO",
            telemetryAnalyticsEnabled = prefs.getBoolean("telemetry_analytics_enabled", true),
            telemetryBatchSize = prefs.getInt("telemetry_batch_size", 100),
            telemetryLocalMaxRows = prefs.getInt("telemetry_local_max_rows", 2000),
            apiLogEnabled = prefs.getBoolean("api_log_enabled", true),
            themeMode = prefs.getString("theme_mode", ThemeMode.SYSTEM.name) ?: ThemeMode.SYSTEM.name,
            colorScheme = prefs.getString("color_scheme", AppColorScheme.OCEAN.name) ?: AppColorScheme.OCEAN.name,
            lastBootstrapSyncMillis = if (lastSync > 0L) lastSync else null
        )
    }

    override fun saveAppConfig(config: AppConfig) {
        prefs.edit()
            .putString("api_base_url", config.apiBaseUrl)
            .putBoolean("auth_enabled", config.authEnabled)
            .putInt("auth_session_hours", config.authSessionValidityHours)
            .putInt("auth_otp_minutes", config.authSmsOtpExpiryMinutes)
            .putInt("auth_max_otp_attempts", config.authMaxOtpAttempts)
            .putInt("photo_retention_days", config.photoRetentionDays)
            .putString("photo_quality_level", config.photoQualityLevel)
            .putInt("camera_af_timeout_ms", config.cameraAfTimeoutMs)
            .putFloat("gps_req_acc", config.gpsRequiredAccuracyMeters.toFloat())
            .putBoolean("gps_block_poor", config.gpsBlockOnPoorAccuracy)
            .putInt("gps_crumb_sec", config.gpsBreadcrumbIntervalSeconds)
            .putInt("gps_live_fresh_sec", config.gpsLiveFreshnessSeconds)
            .putInt("gps_crumb_ret_min", config.gpsBreadcrumbRetentionMinutes)
            .putBoolean("gps_cache_fallback_enabled", config.gpsCacheFallbackEnabled)
            .putInt("gps_cache_max_min", config.gpsCacheMaxAgeMinutes)
            .putBoolean("gps_recovery_enabled", config.gpsRecoveryEnabled)
            .putInt("gps_recovery_win_min", config.gpsRecoveryWindowMinutes)
            .putString("sync_min_net", config.syncMinNetworkType)
            .putBoolean("sync_req_valid", config.syncRequireValidatedInternet)
            .putInt("sync_min_signal", config.syncMinSignalLevel)
            .putInt("sync_min_kbps", config.syncMinDownstreamKbps)
            .putInt("sync_min_up_kbps", config.syncMinUpstreamKbps)
            .putInt("sync_interval_min", config.syncIntervalMinutes)
            .putInt("sync_min_periodic_min", config.syncMinPeriodicIntervalMinutes)
            .putInt("http_connect_timeout_ms", config.httpConnectTimeoutMs)
            .putInt("http_read_timeout_ms", config.httpReadTimeoutMs)
            .putString("map_tile_url", config.mapTileUrlTemplate)
            .putFloat("map_center_lat", config.mapDefaultCenterLat.toFloat())
            .putFloat("map_center_lon", config.mapDefaultCenterLon.toFloat())
            .putBoolean("file_upload_enabled", config.fileUploadEnabled)
            .putString("file_upload_url", config.fileUploadApiUrl)
            .putBoolean("show_debug_tabs", config.showDebugTabs)
            .putBoolean("telemetry_enabled", config.telemetryEnabled)
            .putString("telemetry_min_level", config.telemetryMinLogLevel)
            .putBoolean("telemetry_analytics_enabled", config.telemetryAnalyticsEnabled)
            .putInt("telemetry_batch_size", config.telemetryBatchSize)
            .putInt("telemetry_local_max_rows", config.telemetryLocalMaxRows)
            .putBoolean("api_log_enabled", config.apiLogEnabled)
            .putString("theme_mode", config.themeMode)
            .putString("color_scheme", config.colorScheme)
            .apply()
        if (config.lastBootstrapSyncMillis != null) {
            prefs.edit().putLong("last_bootstrap_sync", config.lastBootstrapSyncMillis).apply()
        }
    }

    override fun saveFieldRecord(record: FieldRecordEntity) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val cv = ContentValues().apply {
                put("record_guid", record.recordGuid)
                put("level1_item_id", record.level1ItemId)
                if (record.level2ItemId != null) put("level2_item_id", record.level2ItemId) else putNull("level2_item_id")
                if (record.level3ItemId != null) put("level3_item_id", record.level3ItemId) else putNull("level3_item_id")
                put("selected_item_id", record.selectedItemId)
                put("dropdown_path_label", record.dropdownPathLabel)
                put("dropdown_path_json", record.dropdownPathJson)
                put("notes", record.notes)
                put("amount", record.amount)
                if (record.estimatedCost != null) put("estimated_cost", record.estimatedCost) else putNull("estimated_cost")
                put("currency_code", record.currencyCode)
                if (record.latitude != null) put("latitude", record.latitude) else putNull("latitude")
                if (record.longitude != null) put("longitude", record.longitude) else putNull("longitude")
                if (record.altitudeMeters != null) put("altitude_meters", record.altitudeMeters) else putNull("altitude_meters")
                if (record.accuracyMeters != null) put("accuracy_meters", record.accuracyMeters) else putNull("accuracy_meters")
                put("location_provider", record.locationProvider)
                put("location_source", record.locationSource)
                if (record.locationFixAgeSeconds != null) put("location_fix_age_seconds", record.locationFixAgeSeconds) else putNull("location_fix_age_seconds")
                if (record.origLatitude != null) put("orig_latitude", record.origLatitude) else putNull("orig_latitude")
                if (record.origLongitude != null) put("orig_longitude", record.origLongitude) else putNull("orig_longitude")
                if (record.origAccuracyMeters != null) put("orig_accuracy_meters", record.origAccuracyMeters) else putNull("orig_accuracy_meters")
                put("orig_location_provider", record.origLocationProvider)
                put("orig_location_source", record.origLocationSource)
                if (record.usedSatellites != null) put("used_satellites", record.usedSatellites) else putNull("used_satellites")
                if (record.totalSatellites != null) put("total_satellites", record.totalSatellites) else putNull("total_satellites")
                if (record.recoveryLatitude != null) put("recovery_latitude", record.recoveryLatitude) else putNull("recovery_latitude")
                if (record.recoveryLongitude != null) put("recovery_longitude", record.recoveryLongitude) else putNull("recovery_longitude")
                if (record.recoveryAccuracyMeters != null) put("recovery_accuracy_meters", record.recoveryAccuracyMeters) else putNull("recovery_accuracy_meters")
                if (record.recoveryCapturedAtMillis != null) put("recovery_captured_at_millis", record.recoveryCapturedAtMillis) else putNull("recovery_captured_at_millis")
                put("network_transport", record.networkTransport)
                put("network_quality_label", record.networkQualityLabel)
                put("cellular_type", record.cellularType)
                if (record.signalDbm != null) put("signal_dbm", record.signalDbm) else putNull("signal_dbm")
                if (record.signalLevel != null) put("signal_level", record.signalLevel) else putNull("signal_level")
                if (record.downstreamKbps != null) put("downstream_kbps", record.downstreamKbps) else putNull("downstream_kbps")
                if (record.upstreamKbps != null) put("upstream_kbps", record.upstreamKbps) else putNull("upstream_kbps")
                put("captured_at_millis", record.capturedAtMillis)
                put("sync_status", record.syncStatus.name)
                put("sync_error", record.syncError)
            }
            db.insertWithOnConflict("field_records", null, cv, SQLiteDatabase.CONFLICT_REPLACE)

            db.delete("field_photos", "record_guid = ?", arrayOf(record.recordGuid))
            record.photos.forEach { photo ->
                val pcv = ContentValues().apply {
                    put("photo_guid", photo.photoGuid)
                    put("record_guid", record.recordGuid)
                    put("sequence_no", photo.sequenceNo)
                    put("file_name", photo.fileName)
                    put("local_uri", photo.localUri)
                    put("file_size_bytes", photo.fileSizeBytes)
                    if (photo.latitude != null) put("latitude", photo.latitude) else putNull("latitude")
                    if (photo.longitude != null) put("longitude", photo.longitude) else putNull("longitude")
                    if (photo.altitudeMeters != null) put("altitude_meters", photo.altitudeMeters) else putNull("altitude_meters")
                    if (photo.accuracyMeters != null) put("accuracy_meters", photo.accuracyMeters) else putNull("accuracy_meters")
                    put("location_provider", photo.locationProvider)
                    put("location_source", photo.locationSource)
                    if (photo.locationFixAgeSeconds != null) put("location_fix_age_seconds", photo.locationFixAgeSeconds) else putNull("location_fix_age_seconds")
                    put("is_primary_location", if (photo.isPrimaryLocation) 1 else 0)
                    put("upload_status", photo.uploadStatus)
                    put("captured_at_millis", photo.capturedAtMillis)
                    put("local_deleted", 0)
                }
                db.insertWithOnConflict("field_photos", null, pcv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    override fun deleteFieldRecord(recordGuid: String) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("field_photos", "record_guid = ?", arrayOf(recordGuid))
            db.delete("field_records", "record_guid = ?", arrayOf(recordGuid))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    override fun getAllFieldRecords(): List<FieldRecordEntity> = queryRecords(null, null)

    override fun getPendingFieldRecords(): List<FieldRecordEntity> =
        queryRecords("sync_status != ?", arrayOf(SyncStatus.SYNCED.name))

    private fun queryRecords(selection: String?, args: Array<String>?): List<FieldRecordEntity> {
        val db = readableDatabase
        val records = mutableListOf<FieldRecordEntity>()
        val whereClause = if (selection != null) "WHERE $selection" else ""
        db.rawQuery("SELECT * FROM field_records $whereClause ORDER BY captured_at_millis DESC", args).use { c ->
            while (c.moveToNext()) {
                val guid = c.getString(c.getColumnIndexOrThrow("record_guid"))
                val photos = queryPhotosForRecord(db, guid)
                records.add(
                    FieldRecordEntity(
                        recordGuid = guid,
                        level1ItemId = c.getLong(c.getColumnIndexOrThrow("level1_item_id")),
                        level2ItemId = if (c.isNull(c.getColumnIndexOrThrow("level2_item_id"))) null else c.getLong(c.getColumnIndexOrThrow("level2_item_id")),
                        level3ItemId = if (c.isNull(c.getColumnIndexOrThrow("level3_item_id"))) null else c.getLong(c.getColumnIndexOrThrow("level3_item_id")),
                        selectedItemId = c.getLong(c.getColumnIndexOrThrow("selected_item_id")),
                        dropdownPathLabel = c.getString(c.getColumnIndexOrThrow("dropdown_path_label")),
                        dropdownPathJson = c.getString(c.getColumnIndexOrThrow("dropdown_path_json")),
                        notes = c.getString(c.getColumnIndexOrThrow("notes")),
                        amount = c.getInt(c.getColumnIndexOrThrow("amount")),
                        estimatedCost = if (c.isNull(c.getColumnIndexOrThrow("estimated_cost"))) null else c.getDouble(c.getColumnIndexOrThrow("estimated_cost")),
                        currencyCode = c.getString(c.getColumnIndexOrThrow("currency_code")) ?: "USD",
                        latitude = if (c.isNull(c.getColumnIndexOrThrow("latitude"))) null else c.getDouble(c.getColumnIndexOrThrow("latitude")),
                        longitude = if (c.isNull(c.getColumnIndexOrThrow("longitude"))) null else c.getDouble(c.getColumnIndexOrThrow("longitude")),
                        altitudeMeters = if (c.isNull(c.getColumnIndexOrThrow("altitude_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("altitude_meters")),
                        accuracyMeters = if (c.isNull(c.getColumnIndexOrThrow("accuracy_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("accuracy_meters")),
                        locationProvider = c.getString(c.getColumnIndexOrThrow("location_provider")),
                        locationSource = c.getString(c.getColumnIndexOrThrow("location_source")) ?: LocationSource.LIVE_GPS.name,
                        locationFixAgeSeconds = if (c.isNull(c.getColumnIndexOrThrow("location_fix_age_seconds"))) null else c.getInt(c.getColumnIndexOrThrow("location_fix_age_seconds")),
                        origLatitude = if (c.isNull(c.getColumnIndexOrThrow("orig_latitude"))) null else c.getDouble(c.getColumnIndexOrThrow("orig_latitude")),
                        origLongitude = if (c.isNull(c.getColumnIndexOrThrow("orig_longitude"))) null else c.getDouble(c.getColumnIndexOrThrow("orig_longitude")),
                        origAccuracyMeters = if (c.isNull(c.getColumnIndexOrThrow("orig_accuracy_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("orig_accuracy_meters")),
                        origLocationProvider = c.getString(c.getColumnIndexOrThrow("orig_location_provider")),
                        origLocationSource = c.getString(c.getColumnIndexOrThrow("orig_location_source")),
                        usedSatellites = if (c.isNull(c.getColumnIndexOrThrow("used_satellites"))) null else c.getInt(c.getColumnIndexOrThrow("used_satellites")),
                        totalSatellites = if (c.isNull(c.getColumnIndexOrThrow("total_satellites"))) null else c.getInt(c.getColumnIndexOrThrow("total_satellites")),
                        recoveryLatitude = if (c.isNull(c.getColumnIndexOrThrow("recovery_latitude"))) null else c.getDouble(c.getColumnIndexOrThrow("recovery_latitude")),
                        recoveryLongitude = if (c.isNull(c.getColumnIndexOrThrow("recovery_longitude"))) null else c.getDouble(c.getColumnIndexOrThrow("recovery_longitude")),
                        recoveryAccuracyMeters = if (c.isNull(c.getColumnIndexOrThrow("recovery_accuracy_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("recovery_accuracy_meters")),
                        recoveryCapturedAtMillis = if (c.isNull(c.getColumnIndexOrThrow("recovery_captured_at_millis"))) null else c.getLong(c.getColumnIndexOrThrow("recovery_captured_at_millis")),
                        networkTransport = c.getString(c.getColumnIndexOrThrow("network_transport")),
                        networkQualityLabel = c.getString(c.getColumnIndexOrThrow("network_quality_label")),
                        cellularType = c.getString(c.getColumnIndexOrThrow("cellular_type")),
                        signalDbm = if (c.isNull(c.getColumnIndexOrThrow("signal_dbm"))) null else c.getInt(c.getColumnIndexOrThrow("signal_dbm")),
                        signalLevel = if (c.isNull(c.getColumnIndexOrThrow("signal_level"))) null else c.getInt(c.getColumnIndexOrThrow("signal_level")),
                        downstreamKbps = if (c.isNull(c.getColumnIndexOrThrow("downstream_kbps"))) null else c.getInt(c.getColumnIndexOrThrow("downstream_kbps")),
                        upstreamKbps = if (c.isNull(c.getColumnIndexOrThrow("upstream_kbps"))) null else c.getInt(c.getColumnIndexOrThrow("upstream_kbps")),
                        capturedAtMillis = c.getLong(c.getColumnIndexOrThrow("captured_at_millis")),
                        syncStatus = runCatching { SyncStatus.valueOf(c.getString(c.getColumnIndexOrThrow("sync_status"))) }.getOrDefault(SyncStatus.PENDING),
                        syncError = c.getString(c.getColumnIndexOrThrow("sync_error")),
                        photos = photos
                    )
                )
            }
        }
        return records
    }

    private fun queryPhotosForRecord(db: SQLiteDatabase, recordGuid: String): List<FieldPhotoEntity> {
        val list = mutableListOf<FieldPhotoEntity>()
        db.rawQuery(
            "SELECT * FROM field_photos WHERE record_guid = ? ORDER BY sequence_no ASC",
            arrayOf(recordGuid)
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    FieldPhotoEntity(
                        photoGuid = c.getString(c.getColumnIndexOrThrow("photo_guid")),
                        recordGuid = recordGuid,
                        sequenceNo = c.getInt(c.getColumnIndexOrThrow("sequence_no")),
                        fileName = c.getString(c.getColumnIndexOrThrow("file_name")),
                        localUri = c.getString(c.getColumnIndexOrThrow("local_uri")),
                        fileSizeBytes = c.getLong(c.getColumnIndexOrThrow("file_size_bytes")),
                        latitude = if (c.isNull(c.getColumnIndexOrThrow("latitude"))) null else c.getDouble(c.getColumnIndexOrThrow("latitude")),
                        longitude = if (c.isNull(c.getColumnIndexOrThrow("longitude"))) null else c.getDouble(c.getColumnIndexOrThrow("longitude")),
                        altitudeMeters = if (c.isNull(c.getColumnIndexOrThrow("altitude_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("altitude_meters")),
                        accuracyMeters = if (c.isNull(c.getColumnIndexOrThrow("accuracy_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("accuracy_meters")),
                        locationProvider = c.getString(c.getColumnIndexOrThrow("location_provider")),
                        locationSource = c.getString(c.getColumnIndexOrThrow("location_source")) ?: LocationSource.LIVE_GPS.name,
                        locationFixAgeSeconds = if (c.isNull(c.getColumnIndexOrThrow("location_fix_age_seconds"))) null else c.getInt(c.getColumnIndexOrThrow("location_fix_age_seconds")),
                        isPrimaryLocation = c.getInt(c.getColumnIndexOrThrow("is_primary_location")) == 1,
                        uploadStatus = c.getString(c.getColumnIndexOrThrow("upload_status")) ?: "LOCAL_ONLY",
                        capturedAtMillis = c.getLong(c.getColumnIndexOrThrow("captured_at_millis"))
                    )
                )
            }
        }
        return list
    }

    override fun updateRecordSyncStatus(recordGuid: String, status: SyncStatus, error: String?) {
        val cv = ContentValues().apply {
            put("sync_status", status.name)
            put("sync_error", error)
        }
        writableDatabase.update("field_records", cv, "record_guid = ?", arrayOf(recordGuid))
    }

    override fun getExpiredSyncedPhotos(cutoffMillis: Long): List<FieldPhotoEntity> {
        val list = mutableListOf<FieldPhotoEntity>()
        readableDatabase.rawQuery(
            """
            SELECT p.* FROM field_photos p
            INNER JOIN field_records r ON r.record_guid = p.record_guid
            WHERE r.sync_status = 'SYNCED' AND p.local_deleted = 0 AND p.captured_at_millis < ?
            """.trimIndent(),
            arrayOf(cutoffMillis.toString())
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    FieldPhotoEntity(
                        photoGuid = c.getString(c.getColumnIndexOrThrow("photo_guid")),
                        recordGuid = c.getString(c.getColumnIndexOrThrow("record_guid")),
                        sequenceNo = c.getInt(c.getColumnIndexOrThrow("sequence_no")),
                        fileName = c.getString(c.getColumnIndexOrThrow("file_name")),
                        localUri = c.getString(c.getColumnIndexOrThrow("local_uri")),
                        fileSizeBytes = c.getLong(c.getColumnIndexOrThrow("file_size_bytes")),
                        latitude = null,
                        longitude = null,
                        altitudeMeters = null,
                        accuracyMeters = null,
                        locationProvider = null,
                        isPrimaryLocation = false,
                        uploadStatus = c.getString(c.getColumnIndexOrThrow("upload_status")) ?: "LOCAL_ONLY",
                        capturedAtMillis = c.getLong(c.getColumnIndexOrThrow("captured_at_millis"))
                    )
                )
            }
        }
        return list
    }

    override fun markPhotoLocalFileDeleted(photoGuid: String) {
        val cv = ContentValues().apply { put("local_deleted", 1) }
        writableDatabase.update("field_photos", cv, "photo_guid = ?", arrayOf(photoGuid))
    }

    override fun saveGpsBreadcrumb(breadcrumb: GpsBreadcrumb, retentionMillis: Long) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("latitude", breadcrumb.latitude)
            put("longitude", breadcrumb.longitude)
            if (breadcrumb.altitudeMeters != null) put("altitude_meters", breadcrumb.altitudeMeters) else putNull("altitude_meters")
            put("accuracy_meters", breadcrumb.accuracyMeters)
            put("provider", breadcrumb.provider)
            put("captured_at_millis", breadcrumb.capturedAtMillis)
        }
        db.insert("gps_breadcrumbs", null, cv)
        val pruneBefore = breadcrumb.capturedAtMillis - retentionMillis
        db.delete("gps_breadcrumbs", "captured_at_millis < ?", arrayOf(pruneBefore.toString()))
    }

    override fun getLatestGoodBreadcrumb(maxAgeMillis: Long, nowMillis: Long): GpsBreadcrumb? {
        val minTime = nowMillis - maxAgeMillis
        readableDatabase.rawQuery(
            "SELECT * FROM gps_breadcrumbs WHERE captured_at_millis >= ? ORDER BY captured_at_millis DESC LIMIT 1",
            arrayOf(minTime.toString())
        ).use { c ->
            if (!c.moveToFirst()) return null
            return GpsBreadcrumb(
                id = c.getLong(c.getColumnIndexOrThrow("id")),
                latitude = c.getDouble(c.getColumnIndexOrThrow("latitude")),
                longitude = c.getDouble(c.getColumnIndexOrThrow("longitude")),
                altitudeMeters = if (c.isNull(c.getColumnIndexOrThrow("altitude_meters"))) null else c.getDouble(c.getColumnIndexOrThrow("altitude_meters")),
                accuracyMeters = c.getDouble(c.getColumnIndexOrThrow("accuracy_meters")),
                provider = c.getString(c.getColumnIndexOrThrow("provider")),
                capturedAtMillis = c.getLong(c.getColumnIndexOrThrow("captured_at_millis"))
            )
        }
    }

    override fun attachRecoveryLocationToRecentRecords(
        nowMillis: Long,
        windowMillis: Long,
        latitude: Double,
        longitude: Double,
        accuracyMeters: Double
    ): Int {
        val minCaptureTime = nowMillis - windowMillis
        val cv = ContentValues().apply {
            put("recovery_latitude", latitude)
            put("recovery_longitude", longitude)
            put("recovery_accuracy_meters", accuracyMeters)
            put("recovery_captured_at_millis", nowMillis)
            put("sync_status", SyncStatus.PENDING.name)
        }
        return writableDatabase.update(
            "field_records",
            cv,
            "location_source != ? AND recovery_captured_at_millis IS NULL AND captured_at_millis >= ?",
            arrayOf(LocationSource.LIVE_GPS.name, minCaptureTime.toString())
        )
    }

    override fun getAuthSession(): AuthSessionState {
        val exp = prefs.getLong("auth_expires_at", 0L)
        val token = prefs.getString("auth_token", null)
        val user = prefs.getString("auth_user", null)
        val sid = prefs.getString("auth_sid", null)
        return AuthSessionState(
            isAuthenticated = !token.isNullOrBlank() && exp > System.currentTimeMillis(),
            username = user,
            accessToken = token,
            sessionGuid = sid,
            expiresAtMillis = if (exp > 0L) exp else null
        )
    }

    override fun saveAuthSession(session: AuthSessionState) {
        prefs.edit()
            .putString("auth_user", session.username)
            .putString("auth_token", session.accessToken)
            .putString("auth_sid", session.sessionGuid)
            .putLong("auth_expires_at", session.expiresAtMillis ?: 0L)
            .apply()
    }

    override fun clearAuthSession() {
        prefs.edit()
            .remove("auth_user")
            .remove("auth_token")
            .remove("auth_sid")
            .remove("auth_expires_at")
            .apply()
    }

    override fun insertTelemetryLog(entry: TelemetryLogEntity, maxRows: Int) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("log_guid", entry.logGuid)
            put("layer", entry.layer)
            put("log_level", entry.logLevel)
            put("category", entry.category)
            put("event_name", entry.eventName)
            put("message", entry.message)
            put("stack_trace", entry.stackTrace)
            put("payload_json", entry.payloadJson)
            put("username", entry.username)
            put("device_id", entry.deviceId)
            put("app_version", entry.appVersion)
            put("os_version", entry.osVersion)
            put("screen_name", entry.screenName)
            put("http_method", entry.httpMethod)
            put("http_path", entry.httpPath)
            if (entry.httpStatusCode != null) put("http_status_code", entry.httpStatusCode) else putNull("http_status_code")
            if (entry.durationMs != null) put("duration_ms", entry.durationMs) else putNull("duration_ms")
            put("occurred_at_millis", entry.occurredAtMillis)
        }
        db.insertWithOnConflict("app_telemetry_logs", null, cv, SQLiteDatabase.CONFLICT_REPLACE)

        // Ring-buffer cap: keep CRASH rows intact and trim oldest non-crash rows beyond cap
        val safeMax = maxRows.coerceAtLeast(100)
        db.execSQL(
            """
            DELETE FROM app_telemetry_logs
            WHERE log_guid IN (
                SELECT log_guid FROM app_telemetry_logs
                WHERE layer != 'CRASH'
                ORDER BY occurred_at_millis DESC
                LIMIT -1 OFFSET $safeMax
            )
            """.trimIndent()
        )
    }

    override fun getPendingTelemetryLogs(layers: List<String>, limit: Int): List<TelemetryLogEntity> {
        if (layers.isEmpty()) return emptyList()
        val placeholders = layers.joinToString(",") { "?" }
        val args = layers.toTypedArray() + limit.coerceIn(1, 500).toString()
        val list = mutableListOf<TelemetryLogEntity>()
        readableDatabase.rawQuery(
            "SELECT * FROM app_telemetry_logs WHERE layer IN ($placeholders) ORDER BY occurred_at_millis ASC LIMIT ?",
            args
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    TelemetryLogEntity(
                        logGuid = c.getString(c.getColumnIndexOrThrow("log_guid")),
                        layer = c.getString(c.getColumnIndexOrThrow("layer")),
                        logLevel = c.getString(c.getColumnIndexOrThrow("log_level")),
                        category = c.getString(c.getColumnIndexOrThrow("category")),
                        eventName = c.getString(c.getColumnIndexOrThrow("event_name")),
                        message = c.getString(c.getColumnIndexOrThrow("message")),
                        stackTrace = c.getString(c.getColumnIndexOrThrow("stack_trace")),
                        payloadJson = c.getString(c.getColumnIndexOrThrow("payload_json")),
                        username = c.getString(c.getColumnIndexOrThrow("username")),
                        deviceId = c.getString(c.getColumnIndexOrThrow("device_id")),
                        appVersion = c.getString(c.getColumnIndexOrThrow("app_version")),
                        osVersion = c.getString(c.getColumnIndexOrThrow("os_version")),
                        screenName = c.getString(c.getColumnIndexOrThrow("screen_name")),
                        httpMethod = c.getString(c.getColumnIndexOrThrow("http_method")),
                        httpPath = c.getString(c.getColumnIndexOrThrow("http_path")),
                        httpStatusCode = if (c.isNull(c.getColumnIndexOrThrow("http_status_code"))) null else c.getInt(c.getColumnIndexOrThrow("http_status_code")),
                        durationMs = if (c.isNull(c.getColumnIndexOrThrow("duration_ms"))) null else c.getLong(c.getColumnIndexOrThrow("duration_ms")),
                        occurredAtMillis = c.getLong(c.getColumnIndexOrThrow("occurred_at_millis"))
                    )
                )
            }
        }
        return list
    }

    override fun deleteTelemetryLogsByGuids(guids: List<String>) {
        if (guids.isEmpty()) return
        val db = writableDatabase
        db.beginTransaction()
        try {
            guids.chunked(200).forEach { chunk ->
                val placeholders = chunk.joinToString(",") { "?" }
                db.delete("app_telemetry_logs", "log_guid IN ($placeholders)", chunk.toTypedArray())
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    companion object {
        private const val DB_NAME = "infotrack_local.db"
        private const val DB_VERSION = 5
        private const val PREFS_NAME = "infotrack_config_prefs"
    }
}
