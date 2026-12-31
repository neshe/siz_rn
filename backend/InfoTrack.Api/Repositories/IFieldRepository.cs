using InfoTrack.Api.Models;

namespace InfoTrack.Api.Repositories;

public interface IFieldRepository
{
    Task<List<DropdownItemDto>> GetActiveDropdownItemsAsync(CancellationToken ct = default);
    Task<List<AppConfigEntryDto>> GetAppConfigEntriesAsync(CancellationToken ct = default);
    Task<List<TaskTypeDto>> GetTaskTypesAsync(CancellationToken ct = default);
    Task<List<RecordStatusDto>> GetRecordStatusesAsync(CancellationToken ct = default);
    Task<UserAccessProfileDto> GetUserAccessProfileAsync(string username, CancellationToken ct = default);
    Task<List<TaskDefinitionDto>> GetTasksForUserAsync(string username, CancellationToken ct = default);
    Task<(UserAccessProfileDto UserAccess, List<TaskTypeDto> TaskTypes, List<TaskDefinitionDto> Tasks, bool? ShowDebugTabsOverride)> GetUserBootstrapAsync(string username, CancellationToken ct = default);
    Task<FieldRecordResponseDto> UpsertFieldRecordAsync(FieldRecordRequestDto request, string username, CancellationToken ct = default);
    Task<(bool Deleted, bool Forbidden, string? OwnerUsername)> DeleteFieldRecordAsync(string recordGuid, string requestingUsername, CancellationToken ct = default);
    Task<string> UpdateRecordStatusAsync(string recordGuid, string requestingUsername, string recordStatus, CancellationToken ct = default);
    Task<List<FieldRecordResponseDto>> GetRecentRecordsAsync(int limit = 50, CancellationToken ct = default);
    Task<List<NearbyFieldRecordDto>> GetNearbyRecordsAsync(string requestingUsername, double? latitude, double? longitude, double radiusMeters, int limit = 200, CancellationToken ct = default);
    Task<bool?> GetUserShowDebugTabsAsync(string username, CancellationToken ct = default);

    // Auth persistence
    Task SaveSmsOtpAsync(string otpId, string username, string phoneNumber, string otpHash, DateTimeOffset expiresAt, CancellationToken ct = default);
    Task<(string OtpHash, DateTimeOffset ExpiresAt, DateTimeOffset? VerifiedAt, int AttemptCount, string PhoneNumber)?> GetSmsOtpAsync(string otpId, string username, CancellationToken ct = default);
    Task MarkSmsOtpVerifiedAsync(string otpId, CancellationToken ct = default);
    Task IncrementOtpAttemptAsync(string otpId, CancellationToken ct = default);
    Task SaveAuthSessionAsync(string sessionGuid, string username, string? displayName, string? phoneNumber, string? deviceId, DateTimeOffset expiresAt, CancellationToken ct = default);
    Task RevokeUserAuthSessionsAsync(string username, CancellationToken ct = default);
    Task<bool> IsAuthSessionRevokedAsync(string sessionGuid, CancellationToken ct = default);
    Task<(bool Allowed, string? Reason)> IsUserAllowedToLoginAsync(string username, bool requireRegisteredUser, CancellationToken ct = default);
    Task MarkPhotoUploadedAsync(string photoGuid, string sha256, string remoteUrl, CancellationToken ct = default);
    Task<List<RecordPhotoMetaDto>> GetRecordPhotosAsync(string recordGuid, CancellationToken ct = default);
    Task<RecordPhotoMetaDto?> GetPhotoByGuidAsync(string photoGuid, CancellationToken ct = default);
    Task<(string Status, string? PhoneNumber, DateTimeOffset? ExpiresAt)> VerifySmsOtpAtomicAsync(
        string otpId, string username, string otpHash, string? deviceId, string sessionGuid, int validityHours, int maxAttempts, CancellationToken ct = default);

    // Unified Telemetry & API Logging (IT_SYSTEM_LOG)
    Task<List<string>> InsertSystemLogsAsync(IEnumerable<SystemLogItemDto> logs, CancellationToken ct = default);
    Task<List<SystemLogItemDto>> GetRecentSystemLogsAsync(string? layer = null, string? level = null, int limit = 100, CancellationToken ct = default);

    // Admin Configuration Studio CRUD
    Task<AdminSnapshotDto> GetAdminSnapshotAsync(CancellationToken ct = default);
    Task SaveAdminConfigsAsync(List<AppConfigEntryDto> configs, CancellationToken ct = default);
    Task UpsertOrgUnitAsync(OrgUnitDto unit, CancellationToken ct = default);
    Task UpsertRoleAsync(RoleDto role, CancellationToken ct = default);
    Task UpsertUserRoleScopeAsync(UserRoleScopeDto scope, CancellationToken ct = default);
    Task DeleteUserRoleScopeAsync(long id, CancellationToken ct = default);
    Task<List<UserConfigDto>> SearchCorporateUsersAsync(string query, CancellationToken ct = default);
    Task UpsertUserConfigAsync(UserConfigDto userCfg, CancellationToken ct = default);
    Task UpsertTaskTypeAsync(TaskTypeDto taskType, CancellationToken ct = default);
    Task UpsertTaskWithFieldsAsync(TaskDefinitionDto task, CancellationToken ct = default);
    Task ReplaceTaskRoleAccessForRoleAsync(long roleId, List<TaskRoleAccessDto> entries, CancellationToken ct = default);
    Task UpsertDropdownItemAsync(DropdownItemDto item, CancellationToken ct = default);
    Task<List<RecordStatusDto>> GetAllRecordStatusesAsync(CancellationToken ct = default);
    Task UpsertRecordStatusAsync(RecordStatusDto status, CancellationToken ct = default);

    // Fiber Splice & ODF Tracking + DB-Configurable Color Standards
    Task<List<FiberColorStandardDto>> GetFiberColorStandardsAsync(CancellationToken ct = default);
    Task<List<OfdcHeightOptionDto>> GetOfdcHeightOptionsAsync(CancellationToken ct = default);
    Task<List<OfdcShelfTypeDto>> GetOfdcShelfTypesAsync(CancellationToken ct = default);
    Task<List<OfdcCapacityOptionDto>> GetOfdcCapacityOptionsAsync(CancellationToken ct = default);
    Task UpsertFiberColorStandardAsync(FiberColorStandardDto standard, CancellationToken ct = default);
    Task<List<FiberEnclosureSummaryDto>> GetFiberEnclosuresAsync(
        string requestingUsername,
        double? latitude = null,
        double? longitude = null,
        double? radiusMeters = null,
        CancellationToken ct = default);
    Task<FiberEnclosureBundleDto?> GetFiberEnclosureBundleAsync(string enclosureGuid, CancellationToken ct = default);
    Task<FiberEnclosureBundleDto> UpsertFiberEnclosureBundleAsync(FiberEnclosureBundleDto bundle, string username, CancellationToken ct = default);
    Task<(bool Deleted, bool Forbidden)> DeleteFiberEnclosureAsync(string enclosureGuid, string requestingUsername, CancellationToken ct = default);
    Task<string> UpdateFiberStatusAsync(string enclosureGuid, string requestingUsername, string recordStatus, CancellationToken ct = default);
}
