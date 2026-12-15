using InfoTrack.Api.Models;

namespace InfoTrack.Api.Repositories;

public interface IFieldRepository
{
    Task<List<DropdownItemDto>> GetActiveDropdownItemsAsync(CancellationToken ct = default);
    Task<List<AppConfigEntryDto>> GetAppConfigEntriesAsync(CancellationToken ct = default);
    Task<FieldRecordResponseDto> UpsertFieldRecordAsync(FieldRecordRequestDto request, string username, CancellationToken ct = default);
    Task<bool> DeleteFieldRecordAsync(string recordGuid, CancellationToken ct = default);
    Task<List<FieldRecordResponseDto>> GetRecentRecordsAsync(int limit = 50, CancellationToken ct = default);
    Task<bool?> GetUserShowDebugTabsAsync(string username, CancellationToken ct = default);

    // Auth persistence
    Task SaveSmsOtpAsync(string otpId, string username, string phoneNumber, string otpHash, DateTimeOffset expiresAt, CancellationToken ct = default);
    Task<(string OtpHash, DateTimeOffset ExpiresAt, DateTimeOffset? VerifiedAt, int AttemptCount, string PhoneNumber)?> GetSmsOtpAsync(string otpId, string username, CancellationToken ct = default);
    Task MarkSmsOtpVerifiedAsync(string otpId, CancellationToken ct = default);
    Task IncrementOtpAttemptAsync(string otpId, CancellationToken ct = default);
    Task SaveAuthSessionAsync(string sessionGuid, string username, string? displayName, string? phoneNumber, string? deviceId, DateTimeOffset expiresAt, CancellationToken ct = default);
}
