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
    public int GpsCacheMaxDistanceMeters { get; set; } = 150;
    public bool GpsRecoveryEnabled { get; set; } = true;
    public int GpsRecoveryWindowMinutes { get; set; } = 10;
    public string SyncMinNetworkType { get; set; } = "CELLULAR_4G";
    public bool SyncRequireValidatedInternet { get; set; } = true;
    public int SyncMinSignalLevel { get; set; } = 2;
    public int SyncMinDownstreamKbps { get; set; } = 500;
    public int SyncMinUpstreamKbps { get; set; } = 250;
    public int SyncIntervalMinutes { get; set; } = 15;
    public int SyncMinPeriodicIntervalMinutes { get; set; } = 15;
    public int SyncRetryCooldownMinutes { get; set; } = 5;
    public int HttpConnectTimeoutMs { get; set; } = 8000;
    public int HttpReadTimeoutMs { get; set; } = 15000;
    public string MapTileUrlTemplate { get; set; } = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    public double MapDefaultCenterLat { get; set; } = 39.9208;
    public double MapDefaultCenterLon { get; set; } = 32.8541;
    public int MapNearbyRadiusMeters { get; set; } = 5000;
    public int MapNearbyMaxRecords { get; set; } = 200;
    public int MapNearbyDaysWindow { get; set; } = 30;
    public int MaxManualLocationDistanceMeters { get; set; } = 250;
    public int FiberMinPhotoCount { get; set; } = 0;
    public bool FiberAllowPhotoAnnotation { get; set; } = false;
    public bool FiberAllowGeomPoint { get; set; } = true;
    public bool FiberAllowGeomLineString { get; set; } = false;
    public bool FiberAllowGeomPolygon { get; set; } = false;
    public string AppMinRequiredVersion { get; set; } = "1.0.0";
    public bool AppForceUpdate { get; set; } = false;
    public string AppUpdateMessage { get; set; } = "Yeni SİZ sürümü yayınlandı. Lütfen uygulamayı güncelleyin.";
    public string AppUpdateUrl { get; set; } = string.Empty;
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
    public List<TaskTypeDto> TaskTypes { get; set; } = [];
    public List<TaskDefinitionDto> Tasks { get; set; } = [];
    public List<RecordStatusDto> RecordStatuses { get; set; } = [];
    public List<FiberColorStandardDto> FiberColorStandards { get; set; } = [];
    public List<OfdcHeightOptionDto> OfdcHeightOptions { get; set; } = [];
    public List<OfdcShelfTypeDto> OfdcShelfTypes { get; set; } = [];
    public List<OfdcCapacityOptionDto> OfdcCapacityOptions { get; set; } = [];
    public UserAccessProfileDto? UserAccess { get; set; }
}

public sealed class RecordStatusDto
{
    public string Code { get; set; } = "ACIK";
    public string Name { get; set; } = "Açık";
    public string ColorHex { get; set; } = "#0284C7";
    public bool IncludeInMobileSync { get; set; } = true;
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class UpdateRecordStatusRequestDto
{
    public string RecordStatus { get; set; } = "ACIK";
}

// --- Dynamic Task / Form & Role-Location Scope DTOs ---
public sealed class TaskTypeDto
{
    public long Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string ColorHex { get; set; } = "#0284C7";
    public string IconCode { get; set; } = "INFO_CIRCLE";
    public int SortOrder { get; set; }
}

public sealed class TaskFieldDto
{
    public long Id { get; set; }
    public long TaskId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string FieldType { get; set; } = "TEXT"; // TEXT | TEXTAREA | NUMBER | DATE | DROPDOWN | CASCADING_DROPDOWN | RADIO | CHECKBOX
    public int SortOrder { get; set; }
    public bool IsRequired { get; set; }
    public string? Placeholder { get; set; }
    public string? DefaultValue { get; set; }
    public string? UnitLabel { get; set; }
    public long? DropdownRootId { get; set; }
    public string? OptionsJson { get; set; }
    public long? ParentFieldId { get; set; }
    public string? VisibleWhenValue { get; set; }
    public decimal? MinValue { get; set; }
    public decimal? MaxValue { get; set; }
}

public sealed class TaskDefinitionDto
{
    public long Id { get; set; }
    public long TaskTypeId { get; set; }
    public string TaskTypeCode { get; set; } = string.Empty;
    public string TaskTypeName { get; set; } = string.Empty;
    public string TaskTypeColorHex { get; set; } = "#0284C7";
    public string TaskTypeIconCode { get; set; } = "INFO_CIRCLE";
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int MinPhotoCount { get; set; } = 1;
    public bool ShowAmountCost { get; set; } = true;
    public int SortOrder { get; set; }
    public bool CanCreate { get; set; } = true;
    public bool CanView { get; set; } = true;
    public bool CanEditLocation { get; set; } = false;
    public bool CanDrawOnPhoto { get; set; } = false;
    public bool AllowGeomPoint { get; set; } = true;
    public bool AllowGeomLineString { get; set; } = false;
    public bool AllowGeomPolygon { get; set; } = false;
    public bool AllowMultiGeometry { get; set; } = false;
    public List<TaskFieldDto> Fields { get; set; } = [];
}

public sealed class UserAccessProfileDto
{
    public string Username { get; set; } = string.Empty;
    public string RoleCode { get; set; } = "NORMAL_USER";
    public string RoleName { get; set; } = "Saha Kullanıcısı";
    public long OrgUnitId { get; set; }
    public string OrgUnitScopeType { get; set; } = "GENEL"; // GENEL | BOLGE | IL | MUDURLUK
    public string OrgUnitName { get; set; } = "Genel Merkez";
    public bool CanViewAllInScope { get; set; } = true;
    public bool CanDeleteAnyInScope { get; set; } = false;
    public bool CanChangeRecordStatus { get; set; } = false;
    public bool CanAccessFiber { get; set; } = false;
    public bool CanEditLocation { get; set; } = false;
    public bool CanEditFiberLocation { get; set; } = false;
    public bool CanEditSavedLocation { get; set; } = false;
    public bool CanEditSavedFiberLocation { get; set; } = false;
    public List<long> AllowedOrgUnitIds { get; set; } = [];
    public List<long> AllowedViewTaskIds { get; set; } = [];
}

public sealed class FieldRecordValueDto
{
    public long? FieldId { get; set; }
    public string FieldCode { get; set; } = string.Empty;
    public string FieldLabel { get; set; } = string.Empty;
    public string FieldType { get; set; } = "TEXT";
    public string? ValueText { get; set; }
    public decimal? ValueNum { get; set; }
    public DateTimeOffset? ValueDate { get; set; }
    public long? SelectedItemId { get; set; }
    public string? ValueJson { get; set; }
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
    public long? TaskId { get; set; }
    public string? TaskTypeCode { get; set; }
    public string? TaskName { get; set; }
    public long? OrgUnitId { get; set; }
    public long? Level1ItemId { get; set; }
    public long? Level2ItemId { get; set; }
    public long? Level3ItemId { get; set; }
    public long? SelectedItemId { get; set; }
    public string? DropdownPathJson { get; set; }
    public string? DynamicValuesJson { get; set; }
    public List<FieldRecordValueDto> DynamicValues { get; set; } = [];
    public string? Notes { get; set; }
    public string RecordStatus { get; set; } = "ACIK";
    public decimal Amount { get; set; } = 1;
    public decimal? EstimatedCost { get; set; }
    public string CurrencyCode { get; set; } = "USD";

    // Location of the total record = location of FIRST UNDELETED photo (plus OGC WKT for POINT/LINESTRING/POLYGON)
    public string GeometryType { get; set; } = "POINT";
    public string? GeometryWkt { get; set; }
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

public sealed class NearbyFieldRecordDto
{
    public string RecordGuid { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public long? TaskId { get; set; }
    public string? TaskTypeCode { get; set; }
    public string? TaskName { get; set; }
    public long? OrgUnitId { get; set; }
    public long? Level1ItemId { get; set; }
    public long? Level2ItemId { get; set; }
    public long? Level3ItemId { get; set; }
    public long? SelectedItemId { get; set; }
    public string DropdownPathLabel { get; set; } = string.Empty;
    public string? DropdownPathJson { get; set; }
    public string? DynamicValuesJson { get; set; }
    public string Notes { get; set; } = string.Empty;
    public decimal Amount { get; set; } = 1;
    public decimal? EstimatedCost { get; set; }
    public string CurrencyCode { get; set; } = "USD";
    public string GeometryType { get; set; } = "POINT";
    public string? GeometryWkt { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public double? AccuracyMeters { get; set; }
    public string LocationSource { get; set; } = "LIVE_GPS";
    public double? RecoveryLatitude { get; set; }
    public double? RecoveryLongitude { get; set; }
    public double? RecoveryAccuracyMeters { get; set; }
    public DateTimeOffset CapturedAt { get; set; }
    public DateTimeOffset? SyncedAtUtc { get; set; }
    public string Status { get; set; } = "SUBMITTED";
    public string RecordStatus { get; set; } = "ACIK";
    public int PhotoCount { get; set; }
    public double? DistanceMeters { get; set; }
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

public sealed class RecordPhotoMetaDto
{
    public string PhotoGuid { get; set; } = string.Empty;
    public string RecordGuid { get; set; } = string.Empty;
    public int SequenceNo { get; set; }
    public string FileName { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public string MimeType { get; set; } = "image/jpeg";
    public string UploadStatus { get; set; } = "LOCAL_ONLY";
    public string? RemoteFileUrl { get; set; }
    public string? FileSha256 { get; set; }
    public DateTimeOffset? CapturedAt { get; set; }
}

// --- Admin Configuration Studio DTOs ---
public sealed class OrgUnitDto
{
    public long Id { get; set; }
    public long? ParentId { get; set; }
    public string ScopeType { get; set; } = "IL"; // GENEL | BOLGE | IL | MUDURLUK
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
}

public sealed class RoleDto
{
    public long Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int ScopeType { get; set; } = 4; // 4:Turkiye, 3:Bolge, 2:Il, 5:Mudurluk
    public bool CanViewAllInScope { get; set; } = true;
    public bool CanDeleteAnyInScope { get; set; } = false;
    public bool CanChangeRecordStatus { get; set; } = false;
    public bool CanAccessFiber { get; set; } = false;
    public bool CanEditLocation { get; set; } = false;
    public bool CanEditFiberLocation { get; set; } = false;
    public bool CanEditSavedLocation { get; set; } = false;
    public bool CanEditSavedFiberLocation { get; set; } = false;
    public bool ShowDebugTabs { get; set; } = false;
    public bool IsActive { get; set; } = true;
}

public sealed class UserRoleScopeDto
{
    public long Id { get; set; }
    public long UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? DisplayName { get; set; }
    public long RoleId { get; set; }
    public int ScopeType { get; set; } = 4; // 4:Turkiye, 3:Bolge, 2:Il, 5:Mudurluk
    public long OrgUnitId { get; set; } // SUBID (0, COUNTY_ID, CITY_ID, or MUDURLUK_ID)
    public bool IsActive { get; set; } = true;
}

public sealed class UserConfigDto
{
    public long UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public string? DisplayName { get; set; }
    public bool ShowDebugTabs { get; set; } = false;
    public string? Notes { get; set; }
}

public sealed class TaskRoleAccessDto
{
    public long TaskId { get; set; }
    public long RoleId { get; set; }
    public long? OrgUnitId { get; set; }
    public bool CanCreate { get; set; } = true;
    public bool CanView { get; set; } = true;
    public bool CanEditLocation { get; set; } = false;
}

public sealed class AdminSnapshotDto
{
    public List<AppConfigEntryDto> Configs { get; set; } = [];
    public List<OrgUnitDto> OrgUnits { get; set; } = [];
    public List<RoleDto> Roles { get; set; } = [];
    public List<UserRoleScopeDto> UserRoleScopes { get; set; } = [];
    public List<UserConfigDto> UserConfigs { get; set; } = [];
    public List<TaskTypeDto> TaskTypes { get; set; } = [];
    public List<TaskDefinitionDto> Tasks { get; set; } = [];
    public List<TaskRoleAccessDto> TaskRoleAccess { get; set; } = [];
    public List<DropdownItemDto> DropdownItems { get; set; } = [];
    public List<FiberColorStandardDto> FiberColorStandards { get; set; } = [];
    public List<RecordStatusDto> RecordStatuses { get; set; } = [];
}
