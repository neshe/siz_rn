package com.androsensor.data

import com.androsensor.BuildConfig

data class DropdownItem(
    val id: Long,
    val parentId: Long?,
    val levelNo: Int,
    val code: String,
    val name: String,
    val description: String? = null,
    val sortOrder: Int = 0,
    val isActive: Boolean = true,
    val defaultUnitCost: Double? = null,
    val currencyCode: String = "USD",
    val spareStr1: String? = null,
    val spareStr2: String? = null,
    val spareStr3: String? = null,
    val spareNum1: Double? = null,
    val spareNum2: Double? = null,
    val spareNum3: Double? = null,
    val spareFlag1: Boolean? = null,
    val spareFlag2: Boolean? = null,
    val extraJson: String? = null
)

enum class ThemeMode(val labelTr: String) {
    SYSTEM("Sistem"),
    LIGHT("Açık"),
    DARK("Koyu")
}

enum class AppColorScheme(val labelTr: String, val previewHex: Long) {
    OCEAN("Okyanus", 0xFF0284C7),
    EMERALD("Zümrüt", 0xFF059669),
    AMBER("Kehribar", 0xFFD97706),
    CRIMSON("Yakut", 0xFFDC2626),
    VIOLET("Mor", 0xFF7C3AED)
}

enum class PhotoQualityLevel(
    val labelTr: String,
    val jpegQuality: Int,
    val maxDimensionPx: Int,
    val summaryTr: String
) {
    MAXIMUM("Maksimum", 100, Int.MAX_VALUE, "Tam Çöz. • %100"),
    HIGH("Yüksek", 90, 2560, "%90 • 2560px"),
    BALANCED("Dengeli", 82, 1920, "%82 • 1920px"),
    COMPACT("Ekonomik", 72, 1280, "%72 • 1280px");

    companion object {
        fun fromName(name: String?): PhotoQualityLevel =
            entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: BALANCED
    }
}

data class AppConfig(
    val apiBaseUrl: String = "http://10.0.2.2:5000",
    val authEnabled: Boolean = false,
    val authSessionValidityHours: Int = 16,
    val authSmsOtpExpiryMinutes: Int = 5,
    val authMaxOtpAttempts: Int = 5,
    val photoRetentionDays: Int = 30,
    val photoQualityLevel: String = PhotoQualityLevel.BALANCED.name,
    val cameraAfTimeoutMs: Int = 900,
    val gpsRequiredAccuracyMeters: Double = 15.0,
    val gpsBlockOnPoorAccuracy: Boolean = false,
    val gpsBreadcrumbIntervalSeconds: Int = 10,
    val gpsLiveFreshnessSeconds: Int = 30,
    val gpsBreadcrumbRetentionMinutes: Int = 60,
    val gpsCacheFallbackEnabled: Boolean = true,
    val gpsCacheMaxAgeMinutes: Int = 15,
    val gpsRecoveryEnabled: Boolean = true,
    val gpsRecoveryWindowMinutes: Int = 10,
    val syncMinNetworkType: String = "CELLULAR_4G", // ANY, CELLULAR_3G, CELLULAR_4G, WIFI_ONLY
    val syncRequireValidatedInternet: Boolean = true,
    val syncMinSignalLevel: Int = 2,
    val syncMinDownstreamKbps: Int = 500,
    val syncMinUpstreamKbps: Int = 250,
    val syncIntervalMinutes: Int = 15,
    val syncMinPeriodicIntervalMinutes: Int = 15,
    val httpConnectTimeoutMs: Int = 8000,
    val httpReadTimeoutMs: Int = 15000,
    val mapTileUrlTemplate: String = "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    val mapDefaultCenterLat: Double = 39.9208,
    val mapDefaultCenterLon: Double = 32.8541,
    val fileUploadEnabled: Boolean = false,
    val fileUploadApiUrl: String = "https://files.example.local/api/v1/fileupload",
    val showDebugTabs: Boolean = BuildConfig.DEFAULT_SHOW_DEBUG_TABS,
    val telemetryEnabled: Boolean = true,
    val telemetryMinLogLevel: String = "INFO",
    val telemetryAnalyticsEnabled: Boolean = true,
    val telemetryBatchSize: Int = 100,
    val telemetryLocalMaxRows: Int = 2000,
    val apiLogEnabled: Boolean = true,
    val themeMode: String = ThemeMode.SYSTEM.name,
    val colorScheme: String = AppColorScheme.OCEAN.name,
    val lastBootstrapSyncMillis: Long? = null
)

enum class LocationSource {
    LIVE_GPS,
    CACHED_LAST_GOOD,
    MANUAL_ADJUSTED,
    NONE
}

data class GpsBreadcrumb(
    val id: Long = 0L,
    val latitude: Double,
    val longitude: Double,
    val altitudeMeters: Double?,
    val accuracyMeters: Double,
    val provider: String?,
    val capturedAtMillis: Long
)

enum class SyncStatus {
    PENDING,
    SYNCED,
    FAILED
}

data class FieldPhotoEntity(
    val photoGuid: String,
    val recordGuid: String,
    val sequenceNo: Int,
    val fileName: String,
    val localUri: String,
    val fileSizeBytes: Long,
    val latitude: Double?,
    val longitude: Double?,
    val altitudeMeters: Double?,
    val accuracyMeters: Double?,
    val locationProvider: String?,
    val locationSource: String = LocationSource.LIVE_GPS.name,
    val locationFixAgeSeconds: Int? = 0,
    val isPrimaryLocation: Boolean,
    val uploadStatus: String = "LOCAL_ONLY",
    val capturedAtMillis: Long
)

data class FieldRecordEntity(
    val recordGuid: String,
    val level1ItemId: Long,
    val level2ItemId: Long?,
    val level3ItemId: Long?,
    val selectedItemId: Long,
    val dropdownPathLabel: String,
    val dropdownPathJson: String,
    val notes: String,
    val amount: Int = 1,
    val estimatedCost: Double?,
    val currencyCode: String = "USD",
    // Primary location (taken from FIRST UNDELETED photo)
    val latitude: Double?,
    val longitude: Double?,
    val altitudeMeters: Double?,
    val accuracyMeters: Double?,
    val locationProvider: String?,
    val locationSource: String = LocationSource.LIVE_GPS.name,
    val locationFixAgeSeconds: Int? = 0,
    // Backup of original system-provided GPS when manually adjusted on map
    val origLatitude: Double? = null,
    val origLongitude: Double? = null,
    val origAccuracyMeters: Double? = null,
    val origLocationProvider: String? = null,
    val origLocationSource: String? = null,
    val usedSatellites: Int?,
    val totalSatellites: Int?,
    // Recovery GPS fix attached automatically when GNSS returns within recovery window
    val recoveryLatitude: Double? = null,
    val recoveryLongitude: Double? = null,
    val recoveryAccuracyMeters: Double? = null,
    val recoveryCapturedAtMillis: Long? = null,
    // Network telemetry snapshot
    val networkTransport: String?,
    val networkQualityLabel: String?,
    val cellularType: String?,
    val signalDbm: Int?,
    val signalLevel: Int?,
    val downstreamKbps: Int?,
    val upstreamKbps: Int? = null,
    val capturedAtMillis: Long,
    val syncStatus: SyncStatus = SyncStatus.PENDING,
    val syncError: String? = null,
    val photos: List<FieldPhotoEntity> = emptyList()
)

data class AuthSessionState(
    val isAuthenticated: Boolean = false,
    val username: String? = null,
    val accessToken: String? = null,
    val sessionGuid: String? = null,
    val expiresAtMillis: Long? = null
) {
    fun isValidNow(nowMillis: Long = System.currentTimeMillis()): Boolean {
        return isAuthenticated && !accessToken.isNullOrBlank() && (expiresAtMillis ?: 0L) > nowMillis
    }
}

enum class TelemetryLayer {
    CRASH,
    OPERATIONAL,
    ANALYTICS
}

enum class TelemetryLevel(val rank: Int) {
    DEBUG(1),
    INFO(2),
    WARN(3),
    ERROR(4),
    FATAL(5);

    companion object {
        fun fromName(name: String?): TelemetryLevel =
            entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: INFO
    }
}

data class TelemetryLogEntity(
    val logGuid: String,
    val layer: String,
    val logLevel: String,
    val category: String?,
    val eventName: String?,
    val message: String?,
    val stackTrace: String?,
    val payloadJson: String?,
    val username: String?,
    val deviceId: String?,
    val appVersion: String?,
    val osVersion: String?,
    val screenName: String?,
    val httpMethod: String?,
    val httpPath: String?,
    val httpStatusCode: Int?,
    val durationMs: Long?,
    val occurredAtMillis: Long
)
