namespace InfoTrack.Api.Models;

public sealed class DropdownItemDto
{
    public long Id { get; set; }
    public long? ParentId { get; set; }
    public int LevelNo { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;

    // Repair cost & spare fields
    public decimal? DefaultUnitCost { get; set; }
    public string CurrencyCode { get; set; } = "USD";
    public string? SpareStr1 { get; set; }
    public string? SpareStr2 { get; set; }
    public string? SpareStr3 { get; set; }
    public decimal? SpareNum1 { get; set; }
    public decimal? SpareNum2 { get; set; }
    public decimal? SpareNum3 { get; set; }
    public bool? SpareFlag1 { get; set; }
    public bool? SpareFlag2 { get; set; }
    public string? ExtraJson { get; set; }
}

public sealed class AppConfigEntryDto
{
    public string ConfigKey { get; set; } = string.Empty;
    public string ConfigValue { get; set; } = string.Empty;
    public string ValueType { get; set; } = "STRING";
    public string Category { get; set; } = "GENERAL";
    public string? Description { get; set; }
}

public sealed class TypedAppConfigDto
{
    public bool AuthEnabled { get; set; } = false;
    public int AuthSessionValidityHours { get; set; } = 16;
    public int AuthSmsOtpExpiryMinutes { get; set; } = 5;
    public int AuthMaxOtpAttempts { get; set; } = 5;
    public int PhotoRetentionDays { get; set; } = 30;
    public string PhotoQualityLevel { get; set; } = "BALANCED";
    public int CameraAfTimeoutMs { get; set; } = 900;
    public double GpsRequiredAccuracyMeters { get; set; } = 15.0;
    public bool GpsBlockOnPoorAccuracy { get; set; } = false;
    public int GpsBreadcrumbIntervalSeconds { get; set; } = 10;
    public int GpsLiveFreshnessSeconds { get; set; } = 30;
    public int GpsBreadcrumbRetentionMinutes { get; set; } = 60;
    public bool GpsCacheFallbackEnabled { get; set; } = true;
    public int GpsCacheMaxAgeMinutes { get; set; } = 15;
    public bool GpsRecoveryEnabled { get; set; } = true;
    public int GpsRecoveryWindowMinutes { get; set; } = 10;
    public string SyncMinNetworkType { get; set; } = "CELLULAR_4G";
    public bool SyncRequireValidatedInternet { get; set; } = true;
    public int SyncMinSignalLevel { get; set; } = 2;
    public int SyncMinDownstreamKbps { get; set; } = 500;
    public int SyncMinUpstreamKbps { get; set; } = 250;
    public int SyncIntervalMinutes { get; set; } = 15;
    public int SyncMinPeriodicIntervalMinutes { get; set; } = 15;
    public int HttpConnectTimeoutMs { get; set; } = 8000;
    public int HttpReadTimeoutMs { get; set; } = 15000;
    public string MapTileUrlTemplate { get; set; } = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    public double MapDefaultCenterLat { get; set; } = 39.9208;
    public double MapDefaultCenterLon { get; set; } = 32.8541;
    public bool FileUploadEnabled { get; set; } = false;
    public string FileUploadApiUrl { get; set; } = "https://files.example.local/api/v1/fileupload";
    public bool ShowDebugTabs { get; set; } = false;
    public bool TelemetryEnabled { get; set; } = true;
    public string TelemetryMinLogLevel { get; set; } = "INFO";
    public bool TelemetryAnalyticsEnabled { get; set; } = true;
    public int TelemetryBatchSize { get; set; } = 100;
    public int TelemetryLocalMaxRows { get; set; } = 2000;
    public bool ApiLogEnabled { get; set; } = true;
}

public sealed class BootstrapResponseDto
{
    public DateTimeOffset ServerTimestampUtc { get; set; } = DateTimeOffset.UtcNow;
    public TypedAppConfigDto Config { get; set; } = new();
    public List<AppConfigEntryDto> RawConfig { get; set; } = [];
    public List<DropdownItemDto> DropdownItems { get; set; } = [];
}

public sealed class FieldPhotoDto
{
    public string PhotoGuid { get; set; } = string.Empty;
    public int SequenceNo { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string? LocalDevicePath { get; set; }
    public long? FileSizeBytes { get; set; }
    public string MimeType { get; set; } = "image/jpeg";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public double? AltitudeMeters { get; set; }
    public double? AccuracyMeters { get; set; }
    public string? LocationProvider { get; set; }
    public string LocationSource { get; set; } = "LIVE_GPS";
    public int? LocationFixAgeSeconds { get; set; }
    public bool IsPrimaryLocation { get; set; }
    public string UploadStatus { get; set; } = "LOCAL_ONLY";
    public string? RemoteFileUrl { get; set; }
    public DateTimeOffset CapturedAt { get; set; }
}

public sealed class FieldRecordRequestDto
{
    public string RecordGuid { get; set; } = string.Empty;
    public string? DeviceId { get; set; }
    public long Level1ItemId { get; set; }
    public long? Level2ItemId { get; set; }
    public long? Level3ItemId { get; set; }
    public long SelectedItemId { get; set; }
    public string? DropdownPathJson { get; set; }
    public string? Notes { get; set; }
    public decimal Amount { get; set; } = 1;
    public decimal? EstimatedCost { get; set; }
    public string CurrencyCode { get; set; } = "USD";

    // Location of the total record = location of FIRST UNDELETED photo
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public double? AltitudeMeters { get; set; }
    public double? AccuracyMeters { get; set; }
    public string? LocationProvider { get; set; }
    public string LocationSource { get; set; } = "LIVE_GPS";
    public int? LocationFixAgeSeconds { get; set; }
    // Backup of original system-provided GPS when manually adjusted
    public double? OrigLatitude { get; set; }
    public double? OrigLongitude { get; set; }
    public double? OrigAccuracyMeters { get; set; }
    public string? OrigLocationProvider { get; set; }
    public string? OrigLocationSource { get; set; }
    public int? UsedSatellites { get; set; }
    public int? TotalSatellites { get; set; }

    // Recovery GPS fix when GNSS returns within recovery window
    public double? RecoveryLatitude { get; set; }
    public double? RecoveryLongitude { get; set; }
    public double? RecoveryAccuracyMeters { get; set; }
    public DateTimeOffset? RecoveryCapturedAt { get; set; }

    // Network telemetry snapshot
    public string? NetworkTransport { get; set; }
    public string? NetworkQualityLabel { get; set; }
    public string? CellularType { get; set; }
    public int? SignalDbm { get; set; }
    public int? SignalLevel { get; set; }
    public int? DownstreamKbps { get; set; }
    public int? UpstreamKbps { get; set; }

    public DateTimeOffset CapturedAt { get; set; }
    public List<FieldPhotoDto> Photos { get; set; } = [];
}

public sealed class FieldRecordResponseDto
{
    public string RecordGuid { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public string Status { get; set; } = "SUBMITTED";
    public DateTimeOffset SyncedAtUtc { get; set; }
    public int PhotoCount { get; set; }
}

public sealed class BatchSyncRequestDto
{
    public List<FieldRecordRequestDto> Records { get; set; } = [];
}

public sealed class BatchSyncResponseDto
{
    public int AcceptedCount { get; set; }
    public List<string> SyncedRecordGuids { get; set; } = [];
    public List<string> Errors { get; set; } = [];
}

// --- Auth DTOs ---
public sealed class AuthStatusDto
{
    public bool AuthEnabled { get; set; }
    public int SessionValidityHours { get; set; }
    public string Message { get; set; } = string.Empty;
}

public sealed class LdapLoginRequestDto
{
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string? DeviceId { get; set; }
}

public sealed class LdapLoginResponseDto
{
    public string OtpId { get; set; } = string.Empty;
    public string MaskedPhone { get; set; } = string.Empty;
    public int ExpiresInSeconds { get; set; }
    public string? DebugOtpCode { get; set; }
}

public sealed class VerifySmsRequestDto
{
    public string OtpId { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string? DeviceId { get; set; }
}

public sealed class AuthTokenResponseDto
{
    public string AccessToken { get; set; } = string.Empty;
    public string SessionGuid { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public DateTimeOffset ExpiresAtUtc { get; set; }
}

// --- Unified Three-Layer Telemetry & API Log DTOs (IT_SYSTEM_LOG) ---
public sealed class SystemLogItemDto
{
    public string LogGuid { get; set; } = Guid.NewGuid().ToString("D");
    public string Source { get; set; } = "ANDROID";        // ANDROID | API
    public string Layer { get; set; } = "OPERATIONAL";     // CRASH | OPERATIONAL | ANALYTICS | API
    public string LogLevel { get; set; } = "INFO";         // TRACE | DEBUG | INFO | WARN | ERROR | FATAL
    public string? Category { get; set; }
    public string? EventName { get; set; }
    public string? Message { get; set; }
    public string? StackTrace { get; set; }
    public string? PayloadJson { get; set; }
    public string? Username { get; set; }
    public string? DeviceId { get; set; }
    public string? AppVersion { get; set; }
    public string? OsVersion { get; set; }
    public string? ScreenName { get; set; }
    public string? CorrelationId { get; set; }
    public string? HttpMethod { get; set; }
    public string? HttpPath { get; set; }
    public int? HttpStatusCode { get; set; }
    public long? DurationMs { get; set; }
    public DateTimeOffset OccurredAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class TelemetryBatchRequestDto
{
    public List<SystemLogItemDto> Logs { get; set; } = [];
}

public sealed class TelemetryBatchResponseDto
{
    public int AcceptedCount { get; set; }
    public List<string> AcceptedGuids { get; set; } = [];
}
