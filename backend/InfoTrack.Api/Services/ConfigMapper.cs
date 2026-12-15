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

        return new TypedAppConfigDto
        {
            AuthEnabled = GetBool("AUTH_ENABLED", fallback.GetValue<bool>("Auth:Enabled")),
            AuthSessionValidityHours = GetInt("AUTH_SESSION_VALIDITY_HOURS", fallback.GetValue<int>("Auth:SessionValidityHours", 16)),
            AuthSmsOtpExpiryMinutes = GetInt("AUTH_SMS_OTP_EXPIRY_MINUTES", fallback.GetValue<int>("Auth:OtpExpiryMinutes", 5)),
            PhotoRetentionDays = GetInt("PHOTO_RETENTION_DAYS", 30),
            PhotoQualityLevel = GetString("PHOTO_QUALITY_LEVEL", "BALANCED"),
            GpsRequiredAccuracyMeters = GetDouble("GPS_REQUIRED_ACCURACY_METERS", 15.0),
            GpsBlockOnPoorAccuracy = GetBool("GPS_BLOCK_ON_POOR_ACCURACY", false),
            GpsBreadcrumbIntervalSeconds = GetInt("GPS_BREADCRUMB_INTERVAL_SECONDS", 10),
            GpsCacheMaxAgeMinutes = GetInt("GPS_CACHE_MAX_AGE_MINUTES", 15),
            GpsRecoveryWindowMinutes = GetInt("GPS_RECOVERY_WINDOW_MINUTES", 10),
            SyncMinNetworkType = GetString("SYNC_MIN_NETWORK_TYPE", "CELLULAR_4G"),
            SyncRequireValidatedInternet = GetBool("SYNC_REQUIRE_VALIDATED_INTERNET", true),
            SyncMinSignalLevel = GetInt("SYNC_MIN_SIGNAL_LEVEL", 2),
            SyncMinDownstreamKbps = GetInt("SYNC_MIN_DOWNSTREAM_KBPS", 500),
            SyncMinUpstreamKbps = GetInt("SYNC_MIN_UPSTREAM_KBPS", 250),
            SyncIntervalMinutes = GetInt("SYNC_INTERVAL_MINUTES", 15),
            FileUploadEnabled = GetBool("FILE_UPLOAD_ENABLED", fallback.GetValue<bool>("FileUpload:Enabled")),
            FileUploadApiUrl = GetString("FILE_UPLOAD_API_URL", fallback["FileUpload:ExternalUploadUrl"] ?? "https://files.example.local/api/v1/fileupload"),
            ShowDebugTabs = userShowDebugTabsOverride ?? globalShowDebug
        };
    }
}
