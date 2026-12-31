using System.Globalization;
using InfoTrack.Api.Models;

namespace InfoTrack.Api.Services;

public static class ConfigMapper
{
    public static TypedAppConfigDto ToTypedConfig(
        IEnumerable<AppConfigEntryDto> entries,
        IConfiguration fallback,
        bool? userShowDebugTabsOverride = null)
    {
        var map = entries.ToDictionary(e => e.ConfigKey, e => e.ConfigValue, StringComparer.OrdinalIgnoreCase);

        bool GetBool(string key, bool def) =>
            map.TryGetValue(key, out var v) && bool.TryParse(v, out var parsed) ? parsed : def;

        int GetInt(string key, int def) =>
            map.TryGetValue(key, out var v) && int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) ? parsed : def;

        double GetDouble(string key, double def) =>
            map.TryGetValue(key, out var v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed) ? parsed : def;

        string GetString(string key, string def) =>
            map.TryGetValue(key, out var v) && !string.IsNullOrWhiteSpace(v) ? v : def;

        var globalShowDebug = GetBool("SHOW_DEBUG_TABS", false);
        var serverAuthEnabled = fallback.GetValue<bool>("Auth:Enabled");

        return new TypedAppConfigDto
        {
            // Server Auth:Enabled=true is authoritative and cannot be downgraded by a stale DB APP_CONFIG row
            AuthEnabled = serverAuthEnabled || GetBool("AUTH_ENABLED", false),
            AuthSessionValidityHours = GetInt("AUTH_SESSION_VALIDITY_HOURS", fallback.GetValue<int>("Auth:SessionValidityHours", 16)),
            AuthSmsOtpExpiryMinutes = GetInt("AUTH_SMS_OTP_EXPIRY_MINUTES", fallback.GetValue<int>("Auth:OtpExpiryMinutes", 5)),
            AuthMaxOtpAttempts = GetInt("AUTH_MAX_OTP_ATTEMPTS", 5),
            PhotoRetentionDays = GetInt("PHOTO_RETENTION_DAYS", 30),
            PhotoQualityLevel = GetString("PHOTO_QUALITY_LEVEL", "BALANCED"),
            CameraAfTimeoutMs = GetInt("CAMERA_AF_TIMEOUT_MS", 900),
            GpsRequiredAccuracyMeters = GetDouble("GPS_REQUIRED_ACCURACY_METERS", 15.0),
            GpsBlockOnPoorAccuracy = GetBool("GPS_BLOCK_ON_POOR_ACCURACY", false),
            GpsBreadcrumbIntervalSeconds = GetInt("GPS_BREADCRUMB_INTERVAL_SECONDS", 10),
            GpsLiveFreshnessSeconds = GetInt("GPS_LIVE_FRESHNESS_SECONDS", 30),
            GpsBreadcrumbRetentionMinutes = GetInt("GPS_BREADCRUMB_RETENTION_MINUTES", 60),
            GpsCacheFallbackEnabled = GetBool("GPS_CACHE_FALLBACK_ENABLED", true),
            GpsCacheMaxAgeMinutes = GetInt("GPS_CACHE_MAX_AGE_MINUTES", 15),
            GpsCacheMaxDistanceMeters = GetInt("GPS_CACHE_MAX_DISTANCE_METERS", 150),
            GpsRecoveryEnabled = GetBool("GPS_RECOVERY_ENABLED", true),
            GpsRecoveryWindowMinutes = GetInt("GPS_RECOVERY_WINDOW_MINUTES", 10),
            SyncMinNetworkType = GetString("SYNC_MIN_NETWORK_TYPE", "CELLULAR_4G"),
            SyncRequireValidatedInternet = GetBool("SYNC_REQUIRE_VALIDATED_INTERNET", true),
            SyncMinSignalLevel = GetInt("SYNC_MIN_SIGNAL_LEVEL", 2),
            SyncMinDownstreamKbps = GetInt("SYNC_MIN_DOWNSTREAM_KBPS", 500),
            SyncMinUpstreamKbps = GetInt("SYNC_MIN_UPSTREAM_KBPS", 250),
            SyncIntervalMinutes = GetInt("SYNC_INTERVAL_MINUTES", 15),
            SyncMinPeriodicIntervalMinutes = GetInt("SYNC_MIN_PERIODIC_INTERVAL_MINUTES", 15),
            SyncRetryCooldownMinutes = GetInt("SYNC_RETRY_COOLDOWN_MINUTES", 5),
            HttpConnectTimeoutMs = GetInt("HTTP_CONNECT_TIMEOUT_MS", 8000),
            HttpReadTimeoutMs = GetInt("HTTP_READ_TIMEOUT_MS", 15000),
            MapTileUrlTemplate = GetString("MAP_TILE_URL_TEMPLATE", "https://tile.openstreetmap.org/{z}/{x}/{y}.png"),
            MapDefaultCenterLat = GetDouble("MAP_DEFAULT_CENTER_LAT", 39.9208),
            MapDefaultCenterLon = GetDouble("MAP_DEFAULT_CENTER_LON", 32.8541),
            MapNearbyRadiusMeters = GetInt("MAP_NEARBY_RADIUS_METERS", 5000),
            MapNearbyMaxRecords = GetInt("MAP_NEARBY_MAX_RECORDS", 200),
            MapNearbyDaysWindow = GetInt("MAP_NEARBY_DAYS_WINDOW", 30),
            MaxManualLocationDistanceMeters = GetInt("MAX_MANUAL_LOCATION_DISTANCE_METERS", 250),
            FiberMinPhotoCount = GetInt("FIBER_MIN_PHOTO_COUNT", 0),
            FiberAllowPhotoAnnotation = GetBool("FIBER_ALLOW_PHOTO_ANNOTATION", false),
            FiberAllowGeomPoint = GetBool("FIBER_ALLOW_GEOM_POINT", true),
            FiberAllowGeomLineString = GetBool("FIBER_ALLOW_GEOM_LINESTRING", false),
            FiberAllowGeomPolygon = GetBool("FIBER_ALLOW_GEOM_POLYGON", false),
            AppMinRequiredVersion = GetString("APP_MIN_REQUIRED_VERSION", "1.0.0"),
            AppForceUpdate = GetBool("APP_FORCE_UPDATE", false),
            AppUpdateMessage = GetString("APP_UPDATE_MESSAGE", "Yeni SİZ sürümü yayınlandı. Lütfen uygulamayı güncelleyin."),
            AppUpdateUrl = GetString("APP_UPDATE_URL", string.Empty),
            FileUploadEnabled = GetBool("FILE_UPLOAD_ENABLED", fallback.GetValue<bool>("FileUpload:Enabled")),
            FileUploadApiUrl = GetString("FILE_UPLOAD_API_URL", fallback["FileUpload:ExternalUploadUrl"] ?? "https://files.example.local/api/v1/fileupload"),
            ShowDebugTabs = userShowDebugTabsOverride ?? globalShowDebug,
            TelemetryEnabled = GetBool("TELEMETRY_ENABLED", true),
            TelemetryMinLogLevel = GetString("TELEMETRY_MIN_LOG_LEVEL", "INFO"),
            TelemetryAnalyticsEnabled = GetBool("TELEMETRY_ANALYTICS_ENABLED", true),
            TelemetryBatchSize = GetInt("TELEMETRY_BATCH_SIZE", 100),
            TelemetryLocalMaxRows = GetInt("TELEMETRY_LOCAL_MAX_ROWS", 2000),
            ApiLogEnabled = GetBool("API_LOG_ENABLED", true)
        };
    }
}
