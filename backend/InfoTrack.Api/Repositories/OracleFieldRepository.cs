using Dapper;
using InfoTrack.Api.Models;
using Oracle.ManagedDataAccess.Client;

namespace InfoTrack.Api.Repositories;

/// <summary>
/// Production Oracle repository targeting the tables defined in database/01_ddl_schema.sql.
/// </summary>
public sealed class OracleFieldRepository : IFieldRepository
{
    private readonly string _connectionString;

    public OracleFieldRepository(IConfiguration configuration)
    {
        _connectionString = configuration["Database:OracleConnectionString"]
            ?? throw new InvalidOperationException("Database:OracleConnectionString is not configured.");
    }

    private OracleConnection CreateConnection() => new(_connectionString);

    public async Task<List<DropdownItemDto>> GetActiveDropdownItemsAsync(CancellationToken ct = default)
    {
        const string sql = """
            SELECT
                ID                AS Id,
                PARENT_ID         AS ParentId,
                LEVEL_NO          AS LevelNo,
                CODE              AS Code,
                NAME              AS Name,
                DESCRIPTION       AS Description,
                SORT_ORDER        AS SortOrder,
                IS_ACTIVE         AS IsActive,
                DEFAULT_UNIT_COST AS DefaultUnitCost,
                CURRENCY_CODE     AS CurrencyCode,
                SPARE_STR_1       AS SpareStr1,
                SPARE_STR_2       AS SpareStr2,
                SPARE_STR_3       AS SpareStr3,
                SPARE_NUM_1       AS SpareNum1,
                SPARE_NUM_2       AS SpareNum2,
                SPARE_NUM_3       AS SpareNum3,
                SPARE_FLAG_1      AS SpareFlag1,
                SPARE_FLAG_2      AS SpareFlag2,
                EXTRA_JSON        AS ExtraJson
            FROM IT_DROPDOWN_ITEM
            WHERE IS_ACTIVE = 1
            ORDER BY LEVEL_NO ASC, SORT_ORDER ASC, ID ASC
            """;

        await using var conn = CreateConnection();
        var rows = await conn.QueryAsync<DropdownItemDto>(new CommandDefinition(sql, cancellationToken: ct));
        return rows.ToList();
    }

    public async Task<List<AppConfigEntryDto>> GetAppConfigEntriesAsync(CancellationToken ct = default)
    {
        const string sql = """
            SELECT
                CONFIG_KEY   AS ConfigKey,
                CONFIG_VALUE AS ConfigValue,
                VALUE_TYPE   AS ValueType,
                CATEGORY     AS Category,
                DESCRIPTION  AS Description
            FROM IT_APP_CONFIG
            ORDER BY CATEGORY ASC, CONFIG_KEY ASC
            """;

        await using var conn = CreateConnection();
        var rows = await conn.QueryAsync<AppConfigEntryDto>(new CommandDefinition(sql, cancellationToken: ct));
        return rows.ToList();
    }

    public async Task<FieldRecordResponseDto> UpsertFieldRecordAsync(
        FieldRecordRequestDto request,
        string username,
        CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        const string mergeRecordSql = """
            MERGE INTO IT_FIELD_RECORD t
            USING (SELECT :RecordGuid AS RECORD_GUID FROM DUAL) s
            ON (t.RECORD_GUID = s.RECORD_GUID)
            WHEN MATCHED THEN
                UPDATE SET
                    LEVEL1_ITEM_ID        = :Level1ItemId,
                    LEVEL2_ITEM_ID        = :Level2ItemId,
                    LEVEL3_ITEM_ID        = :Level3ItemId,
                    SELECTED_ITEM_ID      = :SelectedItemId,
                    DROPDOWN_PATH_JSON    = :DropdownPathJson,
                    NOTES                 = :Notes,
                    AMOUNT                = :Amount,
                    ESTIMATED_COST        = :EstimatedCost,
                    CURRENCY_CODE         = :CurrencyCode,
                    LATITUDE                 = :Latitude,
                    LONGITUDE                = :Longitude,
                    ALTITUDE_METERS          = :AltitudeMeters,
                    ACCURACY_METERS          = :AccuracyMeters,
                    LOCATION_PROVIDER        = :LocationProvider,
                    LOCATION_SOURCE          = :LocationSource,
                    LOCATION_FIX_AGE_SECONDS = :LocationFixAgeSeconds,
                    ORIG_LATITUDE            = :OrigLatitude,
                    ORIG_LONGITUDE           = :OrigLongitude,
                    ORIG_ACCURACY_METERS     = :OrigAccuracyMeters,
                    ORIG_LOCATION_PROVIDER   = :OrigLocationProvider,
                    ORIG_LOCATION_SOURCE     = :OrigLocationSource,
                    USED_SATELLITES          = :UsedSatellites,
                    TOTAL_SATELLITES         = :TotalSatellites,
                    RECOVERY_LATITUDE        = :RecoveryLatitude,
                    RECOVERY_LONGITUDE       = :RecoveryLongitude,
                    RECOVERY_ACCURACY_METERS = :RecoveryAccuracyMeters,
                    RECOVERY_CAPTURED_AT     = :RecoveryCapturedAt,
                    NETWORK_TRANSPORT     = :NetworkTransport,
                    NETWORK_QUALITY_LABEL = :NetworkQualityLabel,
                    CELLULAR_TYPE         = :CellularType,
                    SIGNAL_DBM            = :SignalDbm,
                    SIGNAL_LEVEL          = :SignalLevel,
                    DOWNSTREAM_KBPS       = :DownstreamKbps,
                    UPSTREAM_KBPS         = :UpstreamKbps,
                    SYNCED_AT             = SYSTIMESTAMP
            WHEN NOT MATCHED THEN
                INSERT (
                    RECORD_GUID, USERNAME, DEVICE_ID,
                    LEVEL1_ITEM_ID, LEVEL2_ITEM_ID, LEVEL3_ITEM_ID, SELECTED_ITEM_ID, DROPDOWN_PATH_JSON,
                    NOTES, AMOUNT, ESTIMATED_COST, CURRENCY_CODE,
                    LATITUDE, LONGITUDE, ALTITUDE_METERS, ACCURACY_METERS, LOCATION_PROVIDER,
                    LOCATION_SOURCE, LOCATION_FIX_AGE_SECONDS,
                    ORIG_LATITUDE, ORIG_LONGITUDE, ORIG_ACCURACY_METERS, ORIG_LOCATION_PROVIDER, ORIG_LOCATION_SOURCE,
                    USED_SATELLITES, TOTAL_SATELLITES,
                    RECOVERY_LATITUDE, RECOVERY_LONGITUDE, RECOVERY_ACCURACY_METERS, RECOVERY_CAPTURED_AT,
                    NETWORK_TRANSPORT, NETWORK_QUALITY_LABEL, CELLULAR_TYPE, SIGNAL_DBM, SIGNAL_LEVEL, DOWNSTREAM_KBPS, UPSTREAM_KBPS,
                    CAPTURED_AT, SYNCED_AT, STATUS
                ) VALUES (
                    :RecordGuid, :Username, :DeviceId,
                    :Level1ItemId, :Level2ItemId, :Level3ItemId, :SelectedItemId, :DropdownPathJson,
                    :Notes, :Amount, :EstimatedCost, :CurrencyCode,
                    :Latitude, :Longitude, :AltitudeMeters, :AccuracyMeters, :LocationProvider,
                    :LocationSource, :LocationFixAgeSeconds,
                    :OrigLatitude, :OrigLongitude, :OrigAccuracyMeters, :OrigLocationProvider, :OrigLocationSource,
                    :UsedSatellites, :TotalSatellites,
                    :RecoveryLatitude, :RecoveryLongitude, :RecoveryAccuracyMeters, :RecoveryCapturedAt,
                    :NetworkTransport, :NetworkQualityLabel, :CellularType, :SignalDbm, :SignalLevel, :DownstreamKbps, :UpstreamKbps,
                    :CapturedAt, SYSTIMESTAMP, 'SUBMITTED'
                )
            """;

        await conn.ExecuteAsync(new CommandDefinition(mergeRecordSql, new
        {
            request.RecordGuid,
            Username = username,
            request.DeviceId,
            request.Level1ItemId,
            request.Level2ItemId,
            request.Level3ItemId,
            request.SelectedItemId,
            request.DropdownPathJson,
            request.Notes,
            Amount = request.Amount <= 0 ? 1 : request.Amount,
            request.EstimatedCost,
            request.CurrencyCode,
            request.Latitude,
            request.Longitude,
            request.AltitudeMeters,
            request.AccuracyMeters,
            request.LocationProvider,
            LocationSource = string.IsNullOrWhiteSpace(request.LocationSource) ? "LIVE_GPS" : request.LocationSource,
            request.LocationFixAgeSeconds,
            request.OrigLatitude,
            request.OrigLongitude,
            request.OrigAccuracyMeters,
            request.OrigLocationProvider,
            request.OrigLocationSource,
            request.UsedSatellites,
            request.TotalSatellites,
            request.RecoveryLatitude,
            request.RecoveryLongitude,
            request.RecoveryAccuracyMeters,
            RecoveryCapturedAt = request.RecoveryCapturedAt?.UtcDateTime,
            request.NetworkTransport,
            request.NetworkQualityLabel,
            request.CellularType,
            request.SignalDbm,
            request.SignalLevel,
            request.DownstreamKbps,
            request.UpstreamKbps,
            CapturedAt = request.CapturedAt.UtcDateTime
        }, transaction: tx, cancellationToken: ct));

        const string deletePhotosSql = "DELETE FROM IT_FIELD_PHOTO WHERE RECORD_GUID = :RecordGuid";
        await conn.ExecuteAsync(new CommandDefinition(deletePhotosSql, new { request.RecordGuid }, transaction: tx, cancellationToken: ct));

        const string insertPhotoSql = """
            INSERT INTO IT_FIELD_PHOTO (
                PHOTO_GUID, RECORD_GUID, SEQUENCE_NO, FILE_NAME, LOCAL_DEVICE_PATH,
                FILE_SIZE_BYTES, MIME_TYPE,
                LATITUDE, LONGITUDE, ALTITUDE_METERS, ACCURACY_METERS, LOCATION_PROVIDER,
                LOCATION_SOURCE, LOCATION_FIX_AGE_SECONDS,
                IS_PRIMARY_LOCATION, UPLOAD_STATUS, REMOTE_FILE_URL, CAPTURED_AT
            ) VALUES (
                :PhotoGuid, :RecordGuid, :SequenceNo, :FileName, :LocalDevicePath,
                :FileSizeBytes, :MimeType,
                :Latitude, :Longitude, :AltitudeMeters, :AccuracyMeters, :LocationProvider,
                :LocationSource, :LocationFixAgeSeconds,
                :IsPrimaryLocation, :UploadStatus, :RemoteFileUrl, :CapturedAt
            )
            """;

        foreach (var photo in request.Photos)
        {
            await conn.ExecuteAsync(new CommandDefinition(insertPhotoSql, new
            {
                photo.PhotoGuid,
                request.RecordGuid,
                photo.SequenceNo,
                photo.FileName,
                photo.LocalDevicePath,
                photo.FileSizeBytes,
                photo.MimeType,
                photo.Latitude,
                photo.Longitude,
                photo.AltitudeMeters,
                photo.AccuracyMeters,
                photo.LocationProvider,
                LocationSource = string.IsNullOrWhiteSpace(photo.LocationSource) ? "LIVE_GPS" : photo.LocationSource,
                photo.LocationFixAgeSeconds,
                IsPrimaryLocation = photo.IsPrimaryLocation ? 1 : 0,
                UploadStatus = string.IsNullOrWhiteSpace(photo.UploadStatus) ? "LOCAL_ONLY" : photo.UploadStatus,
                photo.RemoteFileUrl,
                CapturedAt = photo.CapturedAt.UtcDateTime
            }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);

        return new FieldRecordResponseDto
        {
            RecordGuid = request.RecordGuid,
            Username = username,
            Status = "SUBMITTED",
            SyncedAtUtc = DateTimeOffset.UtcNow,
            PhotoCount = request.Photos.Count
        };
    }

    public async Task<bool> DeleteFieldRecordAsync(string recordGuid, CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        const string softDeleteRecordSql = """
            UPDATE IT_FIELD_RECORD
            SET IS_DELETED = 1,
                DELETED_AT = SYSTIMESTAMP
            WHERE RECORD_GUID = :RecordGuid
              AND IS_DELETED = 0
            """;

        const string softDeletePhotosSql = """
            UPDATE IT_FIELD_PHOTO
            SET IS_DELETED = 1
            WHERE RECORD_GUID = :RecordGuid
              AND IS_DELETED = 0
            """;

        var affected = await conn.ExecuteAsync(new CommandDefinition(softDeleteRecordSql, new { RecordGuid = recordGuid }, transaction: tx, cancellationToken: ct));
        if (affected > 0)
        {
            await conn.ExecuteAsync(new CommandDefinition(softDeletePhotosSql, new { RecordGuid = recordGuid }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
        return affected > 0;
    }

    public async Task<bool?> GetUserShowDebugTabsAsync(string username, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(username)) return null;
        const string sql = "SELECT SHOW_DEBUG_TABS FROM IT_USER_CONFIG WHERE UPPER(USERNAME) = UPPER(:Username)";
        try
        {
            await using var conn = CreateConnection();
            var val = await conn.QueryFirstOrDefaultAsync<int?>(new CommandDefinition(sql, new { Username = username }, cancellationToken: ct));
            return val.HasValue ? val.Value == 1 : null;
        }
        catch (OracleException ex) when (ex.Number == 942) // ORA-00942: table does not exist yet
        {
            return null;
        }
    }

    public async Task<List<FieldRecordResponseDto>> GetRecentRecordsAsync(int limit = 50, CancellationToken ct = default)
    {
        const string sql = """
            SELECT
                r.RECORD_GUID AS RecordGuid,
                r.USERNAME    AS Username,
                r.STATUS      AS Status,
                r.SYNCED_AT   AS SyncedAtUtc,
                (SELECT COUNT(*) FROM IT_FIELD_PHOTO p WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PhotoCount
            FROM IT_FIELD_RECORD r
            WHERE r.IS_DELETED = 0
            ORDER BY r.CAPTURED_AT DESC
            FETCH FIRST :Limit ROWS ONLY
            """;

        await using var conn = CreateConnection();
        var rows = await conn.QueryAsync<FieldRecordResponseDto>(new CommandDefinition(sql, new { Limit = limit }, cancellationToken: ct));
        return rows.ToList();
    }

    public async Task SaveSmsOtpAsync(string otpId, string username, string phoneNumber, string otpHash, DateTimeOffset expiresAt, CancellationToken ct = default)
    {
        const string sql = """
            INSERT INTO IT_SMS_OTP (OTP_ID, USERNAME, PHONE_NUMBER, OTP_HASH, EXPIRES_AT)
            VALUES (:OtpId, :Username, :PhoneNumber, :OtpHash, :ExpiresAt)
            """;

        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            OtpId = otpId,
            Username = username,
            PhoneNumber = phoneNumber,
            OtpHash = otpHash,
            ExpiresAt = expiresAt.UtcDateTime
        }, cancellationToken: ct));
    }

    public async Task<(string OtpHash, DateTimeOffset ExpiresAt, DateTimeOffset? VerifiedAt, int AttemptCount, string PhoneNumber)?> GetSmsOtpAsync(
        string otpId,
        string username,
        CancellationToken ct = default)
    {
        const string sql = """
            SELECT OTP_HASH, EXPIRES_AT, VERIFIED_AT, ATTEMPT_COUNT, PHONE_NUMBER
            FROM IT_SMS_OTP
            WHERE OTP_ID = :OtpId AND USERNAME = :Username
            """;

        await using var conn = CreateConnection();
        var row = await conn.QueryFirstOrDefaultAsync(new CommandDefinition(sql, new { OtpId = otpId, Username = username }, cancellationToken: ct));
        if (row is null) return null;

        return (
            (string)row.OTP_HASH,
            new DateTimeOffset((DateTime)row.EXPIRES_AT, TimeSpan.Zero),
            row.VERIFIED_AT is null ? null : new DateTimeOffset((DateTime)row.VERIFIED_AT, TimeSpan.Zero),
            Convert.ToInt32(row.ATTEMPT_COUNT),
            (string)row.PHONE_NUMBER
        );
    }

    public async Task MarkSmsOtpVerifiedAsync(string otpId, CancellationToken ct = default)
    {
        const string sql = "UPDATE IT_SMS_OTP SET VERIFIED_AT = SYSTIMESTAMP WHERE OTP_ID = :OtpId";
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new { OtpId = otpId }, cancellationToken: ct));
    }

    public async Task IncrementOtpAttemptAsync(string otpId, CancellationToken ct = default)
    {
        const string sql = "UPDATE IT_SMS_OTP SET ATTEMPT_COUNT = ATTEMPT_COUNT + 1 WHERE OTP_ID = :OtpId";
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new { OtpId = otpId }, cancellationToken: ct));
    }

    public async Task SaveAuthSessionAsync(string sessionGuid, string username, string? displayName, string? phoneNumber, string? deviceId, DateTimeOffset expiresAt, CancellationToken ct = default)
    {
        const string sql = """
            INSERT INTO IT_AUTH_SESSION (SESSION_GUID, USERNAME, DISPLAY_NAME, PHONE_NUMBER, DEVICE_ID, EXPIRES_AT)
            VALUES (:SessionGuid, :Username, :DisplayName, :PhoneNumber, :DeviceId, :ExpiresAt)
            """;

        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            SessionGuid = sessionGuid,
            Username = username,
            DisplayName = displayName,
            PhoneNumber = phoneNumber,
            DeviceId = deviceId,
            ExpiresAt = expiresAt.UtcDateTime
        }, cancellationToken: ct));
    }

    public async Task<List<string>> InsertSystemLogsAsync(IEnumerable<SystemLogItemDto> logs, CancellationToken ct = default)
    {
        var items = logs.Where(l => !string.IsNullOrWhiteSpace(l.LogGuid)).ToList();
        if (items.Count == 0) return [];

        const string mergeSql = """
            MERGE INTO IT_SYSTEM_LOG t
            USING (SELECT :LogGuid AS LOG_GUID FROM DUAL) s
            ON (t.LOG_GUID = s.LOG_GUID)
            WHEN NOT MATCHED THEN
                INSERT (
                    LOG_GUID, SOURCE, LAYER, LOG_LEVEL, CATEGORY, EVENT_NAME,
                    MESSAGE, STACK_TRACE, PAYLOAD_JSON,
                    USERNAME, DEVICE_ID, APP_VERSION, OS_VERSION, SCREEN_NAME,
                    CORRELATION_ID, HTTP_METHOD, HTTP_PATH, HTTP_STATUS_CODE, DURATION_MS,
                    OCCURRED_AT, RECEIVED_AT
                ) VALUES (
                    :LogGuid, :Source, :Layer, :LogLevel, :Category, :EventName,
                    :Message, :StackTrace, :PayloadJson,
                    :Username, :DeviceId, :AppVersion, :OsVersion, :ScreenName,
                    :CorrelationId, :HttpMethod, :HttpPath, :HttpStatusCode, :DurationMs,
                    :OccurredAt, SYSTIMESTAMP
                )
            """;

        var accepted = new List<string>(items.Count);
        try
        {
            await using var conn = CreateConnection();
            await conn.OpenAsync(ct);
            await using var tx = await conn.BeginTransactionAsync(ct);

            foreach (var item in items)
            {
                var safeSource = item.Source?.ToUpperInvariant() is "ANDROID" or "API" ? item.Source.ToUpperInvariant() : "ANDROID";
                var safeLayer = item.Layer?.ToUpperInvariant() is "CRASH" or "OPERATIONAL" or "ANALYTICS" or "API" ? item.Layer.ToUpperInvariant() : "OPERATIONAL";
                var safeLevel = item.LogLevel?.ToUpperInvariant() is "TRACE" or "DEBUG" or "INFO" or "WARN" or "ERROR" or "FATAL" ? item.LogLevel.ToUpperInvariant() : "INFO";

                await conn.ExecuteAsync(new CommandDefinition(mergeSql, new
                {
                    item.LogGuid,
                    Source = safeSource,
                    Layer = safeLayer,
                    LogLevel = safeLevel,
                    Category = Truncate(item.Category, 64),
                    EventName = Truncate(item.EventName, 120),
                    Message = Truncate(item.Message, 2000),
                    item.StackTrace,
                    item.PayloadJson,
                    Username = Truncate(item.Username, 100),
                    DeviceId = Truncate(item.DeviceId, 128),
                    AppVersion = Truncate(item.AppVersion, 32),
                    OsVersion = Truncate(item.OsVersion, 64),
                    ScreenName = Truncate(item.ScreenName, 64),
                    CorrelationId = Truncate(item.CorrelationId, 64),
                    HttpMethod = Truncate(item.HttpMethod, 12),
                    HttpPath = Truncate(item.HttpPath, 300),
                    item.HttpStatusCode,
                    item.DurationMs,
                    OccurredAt = item.OccurredAt.UtcDateTime
                }, transaction: tx, cancellationToken: ct));

                accepted.Add(item.LogGuid);
            }

            await tx.CommitAsync(ct);
        }
        catch (OracleException ex) when (ex.Number == 942) // IT_SYSTEM_LOG not migrated yet
        {
            return [];
        }

        return accepted;
    }

    public async Task<List<SystemLogItemDto>> GetRecentSystemLogsAsync(string? layer = null, string? level = null, int limit = 100, CancellationToken ct = default)
    {
        const string sql = """
            SELECT
                LOG_GUID         AS LogGuid,
                SOURCE           AS Source,
                LAYER            AS Layer,
                LOG_LEVEL        AS LogLevel,
                CATEGORY         AS Category,
                EVENT_NAME       AS EventName,
                MESSAGE          AS Message,
                STACK_TRACE      AS StackTrace,
                PAYLOAD_JSON     AS PayloadJson,
                USERNAME         AS Username,
                DEVICE_ID        AS DeviceId,
                APP_VERSION      AS AppVersion,
                OS_VERSION       AS OsVersion,
                SCREEN_NAME      AS ScreenName,
                CORRELATION_ID   AS CorrelationId,
                HTTP_METHOD      AS HttpMethod,
                HTTP_PATH        AS HttpPath,
                HTTP_STATUS_CODE AS HttpStatusCode,
                DURATION_MS      AS DurationMs,
                OCCURRED_AT      AS OccurredAt
            FROM IT_SYSTEM_LOG
            WHERE (:Layer IS NULL OR LAYER = UPPER(:Layer))
              AND (:LogLevel IS NULL OR LOG_LEVEL = UPPER(:LogLevel))
            ORDER BY OCCURRED_AT DESC
            FETCH FIRST :Limit ROWS ONLY
            """;

        try
        {
            await using var conn = CreateConnection();
            var rows = await conn.QueryAsync<SystemLogItemDto>(new CommandDefinition(sql, new
            {
                Layer = string.IsNullOrWhiteSpace(layer) ? null : layer,
                LogLevel = string.IsNullOrWhiteSpace(level) ? null : level,
                Limit = Math.Clamp(limit, 1, 500)
            }, cancellationToken: ct));
            return rows.ToList();
        }
        catch (OracleException ex) when (ex.Number == 942)
        {
            return [];
        }
    }

    private static string? Truncate(string? value, int maxLen)
        => string.IsNullOrEmpty(value) || value.Length <= maxLen ? value : value[..maxLen];
}
