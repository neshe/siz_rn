using System.Data;
using System.Globalization;
using System.Text.Json;
using Dapper;
using InfoTrack.Api.Models;
using Oracle.ManagedDataAccess.Client;
using Oracle.ManagedDataAccess.Types;

namespace InfoTrack.Api.Repositories;

/// <summary>
/// Production Oracle repository targeting the tables defined in database/01_ddl_schema.sql.
/// </summary>
public sealed partial class OracleFieldRepository : IFieldRepository
{
    private readonly string _connectionString;
    private readonly string? _schemaName;
    private readonly ILogger<OracleFieldRepository>? _logger;

    public OracleFieldRepository(IConfiguration configuration, ILogger<OracleFieldRepository>? logger = null)
    {
        _logger = logger;
        _connectionString = configuration["Database:OracleConnectionString"]
            ?? throw new InvalidOperationException("Database:OracleConnectionString is not configured.");
        var rawSchema = configuration["Database:SchemaName"]?.Trim();
        if (!string.IsNullOrWhiteSpace(rawSchema))
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(rawSchema, @"^[A-Za-z][A-Za-z0-9_$#]{0,127}$"))
                throw new InvalidOperationException($"Invalid Database:SchemaName '{rawSchema}'.");
            _schemaName = rawSchema.ToUpperInvariant();
        }
    }

    private OracleConnection CreateConnection()
    {
        var conn = new OracleConnection(_connectionString);
        if (!string.IsNullOrEmpty(_schemaName))
        {
            conn.StateChange += (_, args) =>
            {
                if (args.CurrentState == ConnectionState.Open)
                {
                    using var cmd = conn.CreateCommand();
                    cmd.CommandText = $"ALTER SESSION SET CURRENT_SCHEMA = {_schemaName}";
                    cmd.ExecuteNonQuery();
                }
            };
        }
        return conn;
    }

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
            FROM DROPDOWN_ITEM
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
            FROM APP_CONFIG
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

        // Part 8: Server-side PL/SQL validation (WARN default or STRICT via APP_CONFIG.SERVER_VALIDATION_MODE)
        try
        {
            await using var valCmd = conn.CreateCommand();
            valCmd.CommandType = CommandType.StoredProcedure;
            valCmd.CommandText = "PKG_FIELD_TRACK.VALIDATE_FIELD_RECORD";
            valCmd.BindByName = true;
            valCmd.Parameters.Add("p_record_guid", OracleDbType.Varchar2, request.RecordGuid, ParameterDirection.Input);
            valCmd.Parameters.Add("p_username", OracleDbType.Varchar2, username, ParameterDirection.Input);
            valCmd.Parameters.Add("p_task_id", OracleDbType.Int64, request.TaskId.HasValue ? request.TaskId.Value : DBNull.Value, ParameterDirection.Input);
            valCmd.Parameters.Add("p_photo_count", OracleDbType.Int32, request.Photos.Count, ParameterDirection.Input);
            valCmd.Parameters.Add("p_level1_item_id", OracleDbType.Int64, request.Level1ItemId.HasValue ? request.Level1ItemId.Value : DBNull.Value, ParameterDirection.Input);
            var dynJson = !string.IsNullOrWhiteSpace(request.DynamicValuesJson)
                ? request.DynamicValuesJson
                : (request.DynamicValues.Count > 0 ? JsonSerializer.Serialize(request.DynamicValues, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase }) : null);
            valCmd.Parameters.Add("p_dynamic_values_json", OracleDbType.Clob, (object?)dynJson ?? DBNull.Value, ParameterDirection.Input);
            var pIsValid = valCmd.Parameters.Add("o_is_valid", OracleDbType.Int32, ParameterDirection.Output);
            valCmd.Parameters.Add("o_mode", OracleDbType.Varchar2, 16, null, ParameterDirection.Output);
            var pMsg = valCmd.Parameters.Add("o_message", OracleDbType.Varchar2, 4000, null, ParameterDirection.Output);

            await valCmd.ExecuteNonQueryAsync(ct);

            var isValid = pIsValid.Value is OracleDecimal od && !od.IsNull ? od.ToInt32() : 1;
            if (isValid == 0)
            {
                var errMsg = pMsg.Value?.ToString() ?? "Sunucu tarafı doğrulama başarısız.";
                throw new InvalidOperationException(errMsg);
            }
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // PKG_FIELD_TRACK not yet deployed; continue without server validation
        }

        await using var tx = await conn.BeginTransactionAsync(ct);

        const string mergeRecordSql = """
            MERGE INTO FIELD_RECORD t
            USING (SELECT :RecordGuid AS RECORD_GUID FROM DUAL) s
            ON (t.RECORD_GUID = s.RECORD_GUID)
            WHEN MATCHED THEN
                UPDATE SET
                    LEVEL1_ITEM_ID        = :Level1ItemId,
                    LEVEL2_ITEM_ID        = :Level2ItemId,
                    LEVEL3_ITEM_ID        = :Level3ItemId,
                    SELECTED_ITEM_ID      = :SelectedItemId,
                    DROPDOWN_PATH_JSON    = :DropdownPathJson,
                    TASK_ID               = :TaskId,
                    TASK_TYPE_CODE        = :TaskTypeCode,
                    TASK_NAME             = :TaskName,
                    ORG_UNIT_ID           = :OrgUnitId,
                    SCOPE_TYPE            = :ScopeType,
                    DYNAMIC_VALUES_JSON   = :DynamicValuesJson,
                    NOTES                 = :Notes,
                    AMOUNT                = :Amount,
                    ESTIMATED_COST        = :EstimatedCost,
                    CURRENCY_CODE         = :CurrencyCode,
                    LATITUDE                 = :Latitude,
                    LONGITUDE                = :Longitude,
                    GEOMETRY_TYPE            = :GeometryType,
                    GEOMETRY_WKT             = :GeometryWkt,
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
                    TASK_ID, TASK_TYPE_CODE, TASK_NAME, ORG_UNIT_ID, SCOPE_TYPE, DYNAMIC_VALUES_JSON,
                    LEVEL1_ITEM_ID, LEVEL2_ITEM_ID, LEVEL3_ITEM_ID, SELECTED_ITEM_ID, DROPDOWN_PATH_JSON,
                    NOTES, AMOUNT, ESTIMATED_COST, CURRENCY_CODE,
                    LATITUDE, LONGITUDE, GEOMETRY_TYPE, GEOMETRY_WKT, ALTITUDE_METERS, ACCURACY_METERS, LOCATION_PROVIDER,
                    LOCATION_SOURCE, LOCATION_FIX_AGE_SECONDS,
                    ORIG_LATITUDE, ORIG_LONGITUDE, ORIG_ACCURACY_METERS, ORIG_LOCATION_PROVIDER, ORIG_LOCATION_SOURCE,
                    USED_SATELLITES, TOTAL_SATELLITES,
                    RECOVERY_LATITUDE, RECOVERY_LONGITUDE, RECOVERY_ACCURACY_METERS, RECOVERY_CAPTURED_AT,
                    NETWORK_TRANSPORT, NETWORK_QUALITY_LABEL, CELLULAR_TYPE, SIGNAL_DBM, SIGNAL_LEVEL, DOWNSTREAM_KBPS, UPSTREAM_KBPS,
                    CAPTURED_AT, SYNCED_AT, STATUS
                ) VALUES (
                    :RecordGuid, :Username, :DeviceId,
                    :TaskId, :TaskTypeCode, :TaskName, :OrgUnitId, :ScopeType, :DynamicValuesJson,
                    :Level1ItemId, :Level2ItemId, :Level3ItemId, :SelectedItemId, :DropdownPathJson,
                    :Notes, :Amount, :EstimatedCost, :CurrencyCode,
                    :Latitude, :Longitude, :GeometryType, :GeometryWkt, :AltitudeMeters, :AccuracyMeters, :LocationProvider,
                    :LocationSource, :LocationFixAgeSeconds,
                    :OrigLatitude, :OrigLongitude, :OrigAccuracyMeters, :OrigLocationProvider, :OrigLocationSource,
                    :UsedSatellites, :TotalSatellites,
                    :RecoveryLatitude, :RecoveryLongitude, :RecoveryAccuracyMeters, :RecoveryCapturedAt,
                    :NetworkTransport, :NetworkQualityLabel, :CellularType, :SignalDbm, :SignalLevel, :DownstreamKbps, :UpstreamKbps,
                    :CapturedAt, SYSTIMESTAMP, 'SUBMITTED'
                )
            """;

        var access = await GetUserAccessProfileAsync(username, ct);
        var effectiveOrgUnitId = request.OrgUnitId ?? access.OrgUnitId;
        var effectiveScopeType = MapScopeTypeNameToCode(access.OrgUnitScopeType);
        var effectiveGeomType = string.IsNullOrWhiteSpace(request.GeometryType) ? "POINT" : request.GeometryType.Trim().ToUpperInvariant();
        var effectiveGeomWkt = !string.IsNullOrWhiteSpace(request.GeometryWkt)
            ? request.GeometryWkt.Trim()
            : (request.Longitude.HasValue && request.Latitude.HasValue
                ? string.Format(CultureInfo.InvariantCulture, "{{\"type\":\"Point\",\"coordinates\":[{0:0.#######},{1:0.#######}]}}", request.Longitude.Value, request.Latitude.Value)
                : null);

        await conn.ExecuteAsync(new CommandDefinition(mergeRecordSql, new
        {
            request.RecordGuid,
            Username = username,
            request.DeviceId,
            request.TaskId,
            request.TaskTypeCode,
            request.TaskName,
            OrgUnitId = effectiveOrgUnitId,
            ScopeType = effectiveScopeType,
            request.DynamicValuesJson,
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
            GeometryType = effectiveGeomType,
            GeometryWkt = effectiveGeomWkt,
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

        const string deletePhotosSql = "DELETE FROM FIELD_PHOTO WHERE RECORD_GUID = :RecordGuid";
        await conn.ExecuteAsync(new CommandDefinition(deletePhotosSql, new { request.RecordGuid }, transaction: tx, cancellationToken: ct));

        const string insertPhotoSql = """
            INSERT INTO FIELD_PHOTO (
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

        // Persist normalized dynamic field values in FIELD_RECORD_VALUE (if migration 13 applied)
        if (request.DynamicValues.Count > 0)
        {
            try
            {
                await conn.ExecuteAsync(
                    new CommandDefinition("DELETE FROM FIELD_RECORD_VALUE WHERE RECORD_GUID = :RecordGuid",
                        new { request.RecordGuid }, transaction: tx, cancellationToken: ct));

                const string insertValSql = """
                    INSERT INTO FIELD_RECORD_VALUE (
                        RECORD_GUID, FIELD_ID, FIELD_CODE, FIELD_LABEL, FIELD_TYPE,
                        VALUE_TEXT, VALUE_NUM, VALUE_DATE, SELECTED_ITEM_ID, VALUE_JSON
                    ) VALUES (
                        :RecordGuid, :FieldId, :FieldCode, :FieldLabel, :FieldType,
                        :ValueText, :ValueNum, :ValueDate, :SelectedItemId, :ValueJson
                    )
                    """;

                foreach (var val in request.DynamicValues)
                {
                    await conn.ExecuteAsync(new CommandDefinition(insertValSql, new
                    {
                        request.RecordGuid,
                        val.FieldId,
                        val.FieldCode,
                        val.FieldLabel,
                        val.FieldType,
                        val.ValueText,
                        val.ValueNum,
                        ValueDate = val.ValueDate?.UtcDateTime,
                        val.SelectedItemId,
                        val.ValueJson
                    }, transaction: tx, cancellationToken: ct));
                }
            }
            catch (OracleException ex) when (ex.Number == 942)
            {
                // Table not created yet; JSON copy on FIELD_RECORD still holds values
            }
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

    public async Task<(bool Deleted, bool Forbidden, string? OwnerUsername)> DeleteFieldRecordAsync(
        string recordGuid,
        string requestingUsername,
        CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);

        // Part 2: Atomic PL/SQL soft-delete (owner or in-scope Admin)
        try
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.SOFT_DELETE_RECORD";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_record_guid", OracleDbType.Varchar2, recordGuid, ParameterDirection.Input);
            cmd.Parameters.Add("p_username", OracleDbType.Varchar2, requestingUsername, ParameterDirection.Input);
            var pStatus = cmd.Parameters.Add("o_status", OracleDbType.Varchar2, 32, null, ParameterDirection.Output);
            var pOwner = cmd.Parameters.Add("o_owner_username", OracleDbType.Varchar2, 128, null, ParameterDirection.Output);

            await cmd.ExecuteNonQueryAsync(ct);

            var status = pStatus.Value?.ToString() ?? "NOT_FOUND";
            var ownerStr = pOwner.Value is OracleString os && !os.IsNull ? os.Value : null;
            return status switch
            {
                "DELETED" => (true, false, ownerStr),
                "FORBIDDEN" => (false, true, ownerStr),
                _ => (false, false, null)
            };
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // Fallback if migration 18 (PKG_FIELD_TRACK) not yet applied
        }

        const string ownerSql = """
            SELECT USERNAME AS Username, ORG_UNIT_ID AS OrgUnitId
            FROM FIELD_RECORD
            WHERE RECORD_GUID = :RecordGuid
              AND IS_DELETED = 0
            """;

        var row = await conn.QueryFirstOrDefaultAsync<dynamic>(
            new CommandDefinition(ownerSql, new { RecordGuid = recordGuid }, cancellationToken: ct));

        if (row is null)
        {
            return (false, false, null);
        }

        string owner = (string)row.USERNAME;
        long? recordOrgUnitId = row.ORGUNITID == null ? null : Convert.ToInt64(row.ORGUNITID);
        var isOwner = string.Equals(owner, requestingUsername, StringComparison.OrdinalIgnoreCase);

        if (!isOwner)
        {
            var access = await GetUserAccessProfileAsync(requestingUsername, ct);
            var adminInScope = access.CanDeleteAnyInScope &&
                (!recordOrgUnitId.HasValue || access.AllowedOrgUnitIds.Count == 0 || access.AllowedOrgUnitIds.Contains(recordOrgUnitId.Value));
            if (!adminInScope)
            {
                return (false, true, owner);
            }
        }

        await using var tx = await conn.BeginTransactionAsync(ct);

        const string softDeleteRecordSql = """
            UPDATE FIELD_RECORD
            SET IS_DELETED = 1,
                DELETED_AT = SYSTIMESTAMP
            WHERE RECORD_GUID = :RecordGuid
              AND IS_DELETED = 0
            """;

        const string softDeletePhotosSql = """
            UPDATE FIELD_PHOTO
            SET IS_DELETED = 1
            WHERE RECORD_GUID = :RecordGuid
              AND IS_DELETED = 0
            """;

        var affected = await conn.ExecuteAsync(
            new CommandDefinition(softDeleteRecordSql, new { RecordGuid = recordGuid }, transaction: tx, cancellationToken: ct));
        if (affected > 0)
        {
            await conn.ExecuteAsync(new CommandDefinition(softDeletePhotosSql, new { RecordGuid = recordGuid }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
        return (affected > 0, false, owner);
    }

    public async Task<List<TaskTypeDto>> GetTaskTypesAsync(CancellationToken ct = default)
    {
        const string sql = """
            SELECT ID AS Id, CODE AS Code, NAME AS Name, COLOR_HEX AS ColorHex,
                   NVL(ICON_CODE, CASE WHEN UPPER(CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END) AS IconCode,
                   SORT_ORDER AS SortOrder
            FROM TASK_TYPE
            WHERE IS_ACTIVE = 1
            ORDER BY SORT_ORDER ASC, ID ASC
            """;
        const string fallbackSql = """
            SELECT ID AS Id, CODE AS Code, NAME AS Name, COLOR_HEX AS ColorHex,
                   CASE WHEN UPPER(CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END AS IconCode,
                   SORT_ORDER AS SortOrder
            FROM TASK_TYPE
            WHERE IS_ACTIVE = 1
            ORDER BY SORT_ORDER ASC, ID ASC
            """;
        try
        {
            await using var conn = CreateConnection();
            try
            {
                return (await conn.QueryAsync<TaskTypeDto>(new CommandDefinition(sql, cancellationToken: ct))).ToList();
            }
            catch (OracleException ex) when (ex.Number == 904)
            {
                return (await conn.QueryAsync<TaskTypeDto>(new CommandDefinition(fallbackSql, cancellationToken: ct))).ToList();
            }
        }
        catch (OracleException ex) when (ex.Number == 942)
        {
            return [];
        }
    }

    private static int MapScopeTypeNameToCode(string? scopeTypeName) => (scopeTypeName ?? string.Empty).Trim().ToUpperInvariant() switch
    {
        "GENEL" or "TURKIYE" => 4,
        "BOLGE" => 3,
        "IL" => 2,
        "MUDURLUK" => 5,
        "SANTRAL" => 1,
        _ => 4
    };

    private sealed record CorporateAccessCheckResult(
        bool IsAllowed,
        string? DenyReason,
        long? UserId,
        string DisplayName,
        long? RoleId,
        string RoleCode,
        string RoleName,
        int ScopeType,
        string ScopeTypeName,
        long SubId,
        string ScopeName,
        bool CanViewAllInScope,
        bool CanDeleteAnyInScope,
        bool CanChangeRecordStatus,
        bool CanAccessFiber,
        bool ShowDebugTabs,
        bool CanEditLocation,
        bool CanEditFiberLocation,
        bool CanEditSavedLocation,
        bool CanEditSavedFiberLocation);

    private static async Task<CorporateAccessCheckResult?> CheckUserAccessViaPackageAsync(
        OracleConnection conn,
        string username,
        CancellationToken ct)
    {
        try
        {
            if (conn.State != ConnectionState.Open)
                await conn.OpenAsync(ct);

            await using var cmd = conn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.CHECK_USER_ACCESS";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_username", OracleDbType.Varchar2, username, ParameterDirection.Input);
            var pAllowed = cmd.Parameters.Add("o_is_allowed", OracleDbType.Int32, ParameterDirection.Output);
            var pDeny = cmd.Parameters.Add("o_deny_reason", OracleDbType.Varchar2, 500, null, ParameterDirection.Output);
            var pUserId = cmd.Parameters.Add("o_user_id", OracleDbType.Int64, ParameterDirection.Output);
            var pDisp = cmd.Parameters.Add("o_display_name", OracleDbType.Varchar2, 200, null, ParameterDirection.Output);
            var pRoleId = cmd.Parameters.Add("o_role_id", OracleDbType.Int64, ParameterDirection.Output);
            var pRoleCode = cmd.Parameters.Add("o_role_code", OracleDbType.Varchar2, 100, null, ParameterDirection.Output);
            var pRoleName = cmd.Parameters.Add("o_role_name", OracleDbType.Varchar2, 200, null, ParameterDirection.Output);
            var pScopeType = cmd.Parameters.Add("o_scope_type", OracleDbType.Int32, ParameterDirection.Output);
            var pScopeTypeName = cmd.Parameters.Add("o_scope_type_name", OracleDbType.Varchar2, 32, null, ParameterDirection.Output);
            var pSubId = cmd.Parameters.Add("o_sub_id", OracleDbType.Int64, ParameterDirection.Output);
            var pScopeName = cmd.Parameters.Add("o_scope_name", OracleDbType.Varchar2, 200, null, ParameterDirection.Output);
            var pViewAll = cmd.Parameters.Add("o_can_view_all", OracleDbType.Int32, ParameterDirection.Output);
            var pDelAny = cmd.Parameters.Add("o_can_delete_any", OracleDbType.Int32, ParameterDirection.Output);
            var pChgStat = cmd.Parameters.Add("o_can_change_status", OracleDbType.Int32, ParameterDirection.Output);
            var pFiber = cmd.Parameters.Add("o_can_access_fiber", OracleDbType.Int32, ParameterDirection.Output);
            var pDebug = cmd.Parameters.Add("o_show_debug_tabs", OracleDbType.Int32, ParameterDirection.Output);
            var pEditLoc = cmd.Parameters.Add("o_can_edit_location", OracleDbType.Int32, ParameterDirection.Output);
            var pEditFiberLoc = cmd.Parameters.Add("o_can_edit_fiber_loc", OracleDbType.Int32, ParameterDirection.Output);
            var pEditSavedLoc = cmd.Parameters.Add("o_can_edit_saved_loc", OracleDbType.Int32, ParameterDirection.Output);
            var pEditSavedFiberLoc = cmd.Parameters.Add("o_can_edit_saved_floc", OracleDbType.Int32, ParameterDirection.Output);

            await cmd.ExecuteNonQueryAsync(ct);

            static int OutInt(OracleParameter p) => p.Value is OracleDecimal od && !od.IsNull ? od.ToInt32() : 0;
            static long? OutLong(OracleParameter p) => p.Value is OracleDecimal od && !od.IsNull ? od.ToInt64() : null;
            static string? OutStr(OracleParameter p) => p.Value is OracleString os && !os.IsNull ? os.Value : null;

            return new CorporateAccessCheckResult(
                IsAllowed: OutInt(pAllowed) == 1,
                DenyReason: OutStr(pDeny),
                UserId: OutLong(pUserId),
                DisplayName: OutStr(pDisp) ?? username,
                RoleId: OutLong(pRoleId),
                RoleCode: OutStr(pRoleCode) ?? "NONE",
                RoleName: OutStr(pRoleName) ?? "Yetkisiz",
                ScopeType: OutInt(pScopeType),
                ScopeTypeName: OutStr(pScopeTypeName) ?? "GENEL",
                SubId: OutLong(pSubId) ?? 0,
                ScopeName: OutStr(pScopeName) ?? "Türkiye (Genel)",
                CanViewAllInScope: OutInt(pViewAll) == 1,
                CanDeleteAnyInScope: OutInt(pDelAny) == 1,
                CanChangeRecordStatus: OutInt(pChgStat) == 1,
                CanAccessFiber: OutInt(pFiber) == 1,
                ShowDebugTabs: OutInt(pDebug) == 1,
                CanEditLocation: OutInt(pEditLoc) == 1,
                CanEditFiberLocation: OutInt(pEditFiberLoc) == 1,
                CanEditSavedLocation: OutInt(pEditSavedLoc) == 1,
                CanEditSavedFiberLocation: OutInt(pEditSavedFiberLoc) == 1);
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // Migration 28 (PKG_FIELD_TRACK.CHECK_USER_ACCESS) not yet deployed
            return null;
        }
    }

    public async Task<UserAccessProfileDto> GetUserAccessProfileAsync(string username, CancellationToken ct = default)
    {
        var profile = new UserAccessProfileDto
        {
            Username = string.IsNullOrWhiteSpace(username) ? "TEST_USER" : username,
            RoleCode = "ADMIN",
            RoleName = "Yönetici (Admin)",
            OrgUnitId = 0,
            OrgUnitScopeType = "GENEL",
            OrgUnitName = "Türkiye (Genel)",
            CanViewAllInScope = true,
            CanDeleteAnyInScope = false
        };

        try
        {
            await using var conn = CreateConnection();

            // Primary: Corporate RBAC via PKG_FIELD_TRACK.CHECK_USER_ACCESS (GISMASTER + WEB_REPORT)
            var corp = await CheckUserAccessViaPackageAsync(conn, profile.Username, ct);
            if (corp is not null)
            {
                profile.RoleCode = corp.RoleCode;
                profile.RoleName = corp.RoleName;
                profile.OrgUnitId = corp.SubId;
                profile.OrgUnitScopeType = corp.ScopeTypeName;
                profile.OrgUnitName = corp.ScopeName;
                profile.CanViewAllInScope = corp.CanViewAllInScope;
                profile.CanDeleteAnyInScope = corp.CanDeleteAnyInScope;
                profile.CanChangeRecordStatus = corp.CanChangeRecordStatus;
                profile.CanAccessFiber = corp.CanAccessFiber;
                profile.CanEditLocation = corp.CanEditLocation;
                profile.CanEditFiberLocation = corp.CanEditFiberLocation;
                profile.CanEditSavedLocation = corp.CanEditSavedLocation;
                profile.CanEditSavedFiberLocation = corp.CanEditSavedFiberLocation;
                return profile;
            }

            const string userSql = """
                SELECT
                    r.ID                      AS RoleId,
                    r.CODE                    AS RoleCode,
                    r.NAME                    AS RoleName,
                    r.CAN_VIEW_ALL_IN_SCOPE   AS CanViewAllInScope,
                    r.CAN_DELETE_ANY_IN_SCOPE AS CanDeleteAnyInScope,
                    o.ID                      AS OrgUnitId,
                    o.SCOPE_TYPE              AS OrgUnitScopeType,
                    o.NAME                    AS OrgUnitName
                FROM USER_ROLE_SCOPE urs
                INNER JOIN ROLE r ON r.ID = urs.ROLE_ID AND r.IS_ACTIVE = 1
                INNER JOIN ORG_UNIT o ON o.ID = urs.ORG_UNIT_ID AND o.IS_ACTIVE = 1
                WHERE UPPER(urs.USERNAME) = UPPER(:Username)
                  AND urs.IS_ACTIVE = 1
                FETCH FIRST 1 ROWS ONLY
                """;
            var row = await conn.QueryFirstOrDefaultAsync<dynamic>(
                new CommandDefinition(userSql, new { Username = profile.Username }, cancellationToken: ct));

            if (row != null)
            {
                long roleId = Convert.ToInt64(row.ROLEID);
                profile.RoleCode = (string)row.ROLECODE;
                profile.RoleName = (string)row.ROLENAME;
                profile.CanViewAllInScope = Convert.ToInt32(row.CANVIEWALLINSCOPE) == 1;
                profile.CanDeleteAnyInScope = Convert.ToInt32(row.CANDELETEANYINSCOPE) == 1;
                profile.OrgUnitId = Convert.ToInt64(row.ORGUNITID);
                profile.OrgUnitScopeType = (string)row.ORGUNITSCOPETYPE;
                profile.OrgUnitName = (string)row.ORGUNITNAME;

                // Resolve descendant Org Unit IDs using Oracle hierarchical query
                const string orgTreeSql = """
                    SELECT ID
                    FROM ORG_UNIT
                    WHERE IS_ACTIVE = 1
                    START WITH ID = :OrgUnitId
                    CONNECT BY PRIOR ID = PARENT_ID
                    """;
                var orgIds = await conn.QueryAsync<long>(
                    new CommandDefinition(orgTreeSql, new { profile.OrgUnitId }, cancellationToken: ct));
                profile.AllowedOrgUnitIds = orgIds.ToList();

                const string taskAccessSql = """
                    SELECT DISTINCT TASK_ID
                    FROM TASK_ROLE_ACCESS
                    WHERE ROLE_ID = :RoleId
                      AND CAN_VIEW = 1
                      AND (ORG_UNIT_ID IS NULL OR ORG_UNIT_ID = :OrgUnitId)
                    """;
                var taskIds = await conn.QueryAsync<long>(
                    new CommandDefinition(taskAccessSql, new { RoleId = roleId, profile.OrgUnitId }, cancellationToken: ct));
                profile.AllowedViewTaskIds = taskIds.ToList();
            }

            profile.CanAccessFiber = await ResolveUserCanAccessFiberAsync(conn, profile.Username, profile.RoleCode, ct);
        }
        catch (OracleException ex) when (ex.Number == 942)
        {
            // Migration 13 not yet applied; keep default permissive profile
        }

        return profile;
    }

    public async Task<List<TaskDefinitionDto>> GetTasksForUserAsync(string username, CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            const string taskSql = """
                SELECT DISTINCT
                    t.ID               AS Id,
                    t.TASK_TYPE_ID     AS TaskTypeId,
                    tt.CODE            AS TaskTypeCode,
                    tt.NAME            AS TaskTypeName,
                    tt.COLOR_HEX       AS TaskTypeColorHex,
                    NVL(tt.ICON_CODE, CASE WHEN UPPER(tt.CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END) AS TaskTypeIconCode,
                    t.CODE             AS Code,
                    t.NAME             AS Name,
                    t.DESCRIPTION      AS Description,
                    t.MIN_PHOTO_COUNT  AS MinPhotoCount,
                    t.SHOW_AMOUNT_COST AS ShowAmountCost,
                    t.SORT_ORDER       AS SortOrder,
                    NVL(tra.CAN_CREATE, 1) AS CanCreate,
                    NVL(tra.CAN_VIEW, 1)   AS CanView
                FROM TASK_DEFINITION t
                INNER JOIN TASK_TYPE tt ON tt.ID = t.TASK_TYPE_ID AND tt.IS_ACTIVE = 1
                LEFT JOIN USER_ROLE_SCOPE urs ON UPPER(urs.USERNAME) = UPPER(:Username) AND urs.IS_ACTIVE = 1
                LEFT JOIN TASK_ROLE_ACCESS tra ON tra.TASK_ID = t.ID AND tra.ROLE_ID = urs.ROLE_ID
                    AND (tra.ORG_UNIT_ID IS NULL OR tra.ORG_UNIT_ID = urs.ORG_UNIT_ID)
                WHERE t.IS_ACTIVE = 1
                  AND (urs.ID IS NULL OR (tra.ID IS NOT NULL AND tra.CAN_CREATE = 1))
                ORDER BY t.SORT_ORDER ASC, t.ID ASC
                """;
            const string taskFallbackSql = """
                SELECT DISTINCT
                    t.ID               AS Id,
                    t.TASK_TYPE_ID     AS TaskTypeId,
                    tt.CODE            AS TaskTypeCode,
                    tt.NAME            AS TaskTypeName,
                    tt.COLOR_HEX       AS TaskTypeColorHex,
                    CASE WHEN UPPER(tt.CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END AS TaskTypeIconCode,
                    t.CODE             AS Code,
                    t.NAME             AS Name,
                    t.DESCRIPTION      AS Description,
                    t.MIN_PHOTO_COUNT  AS MinPhotoCount,
                    t.SHOW_AMOUNT_COST AS ShowAmountCost,
                    t.SORT_ORDER       AS SortOrder,
                    NVL(tra.CAN_CREATE, 1) AS CanCreate,
                    NVL(tra.CAN_VIEW, 1)   AS CanView
                FROM TASK_DEFINITION t
                INNER JOIN TASK_TYPE tt ON tt.ID = t.TASK_TYPE_ID AND tt.IS_ACTIVE = 1
                LEFT JOIN USER_ROLE_SCOPE urs ON UPPER(urs.USERNAME) = UPPER(:Username) AND urs.IS_ACTIVE = 1
                LEFT JOIN TASK_ROLE_ACCESS tra ON tra.TASK_ID = t.ID AND tra.ROLE_ID = urs.ROLE_ID
                    AND (tra.ORG_UNIT_ID IS NULL OR tra.ORG_UNIT_ID = urs.ORG_UNIT_ID)
                WHERE t.IS_ACTIVE = 1
                  AND (urs.ID IS NULL OR (tra.ID IS NOT NULL AND tra.CAN_CREATE = 1))
                ORDER BY t.SORT_ORDER ASC, t.ID ASC
                """;
            List<TaskDefinitionDto> tasks;
            try
            {
                tasks = (await conn.QueryAsync<TaskDefinitionDto>(
                    new CommandDefinition(taskSql, new { Username = username }, cancellationToken: ct))).ToList();
            }
            catch (OracleException ex) when (ex.Number == 904)
            {
                tasks = (await conn.QueryAsync<TaskDefinitionDto>(
                    new CommandDefinition(taskFallbackSql, new { Username = username }, cancellationToken: ct))).ToList();
            }

            if (tasks.Count == 0) return tasks;

            const string fieldSql = """
                SELECT
                    ID                 AS Id,
                    TASK_ID            AS TaskId,
                    CODE               AS Code,
                    LABEL              AS Label,
                    FIELD_TYPE         AS FieldType,
                    SORT_ORDER         AS SortOrder,
                    IS_REQUIRED        AS IsRequired,
                    PLACEHOLDER        AS Placeholder,
                    DEFAULT_VALUE      AS DefaultValue,
                    UNIT_LABEL         AS UnitLabel,
                    DROPDOWN_ROOT_ID   AS DropdownRootId,
                    OPTIONS_JSON       AS OptionsJson,
                    PARENT_FIELD_ID    AS ParentFieldId,
                    VISIBLE_WHEN_VALUE AS VisibleWhenValue,
                    MIN_VALUE          AS MinValue,
                    MAX_VALUE          AS MaxValue
                FROM TASK_FIELD
                WHERE IS_ACTIVE = 1
                ORDER BY SORT_ORDER ASC, ID ASC
                """;
            var allFields = (await conn.QueryAsync<TaskFieldDto>(new CommandDefinition(fieldSql, cancellationToken: ct))).ToList();
            var byTask = allFields.GroupBy(f => f.TaskId).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var task in tasks)
            {
                if (byTask.TryGetValue(task.Id, out var list))
                {
                    task.Fields = list;
                }
            }
            return tasks;
        }
        catch (OracleException ex) when (ex.Number == 942)
        {
            return [];
        }
    }

    public async Task<List<NearbyFieldRecordDto>> GetNearbyRecordsAsync(
        string requestingUsername,
        double? latitude,
        double? longitude,
        double radiusMeters,
        int limit = 200,
        CancellationToken ct = default)
    {
        // Part 1 & Part 4: Single-call Oracle PL/SQL scoped nearby query + SQL Haversine + JSON_TABLE label
        try
        {
            await using var pkgConn = CreateConnection();
            await pkgConn.OpenAsync(ct);
            await using var cmd = pkgConn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.GET_NEARBY_RECORDS";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_username", OracleDbType.Varchar2, requestingUsername, ParameterDirection.Input);
            cmd.Parameters.Add("p_latitude", OracleDbType.Double, latitude.HasValue ? latitude.Value : DBNull.Value, ParameterDirection.Input);
            cmd.Parameters.Add("p_longitude", OracleDbType.Double, longitude.HasValue ? longitude.Value : DBNull.Value, ParameterDirection.Input);
            cmd.Parameters.Add("p_radius_meters", OracleDbType.Double, radiusMeters, ParameterDirection.Input);
            cmd.Parameters.Add("p_limit", OracleDbType.Int32, Math.Clamp(limit, 1, 500), ParameterDirection.Input);
            var pCur = cmd.Parameters.Add("o_records", OracleDbType.RefCursor, ParameterDirection.Output);

            await cmd.ExecuteNonQueryAsync(ct);

            var list = new List<NearbyFieldRecordDto>();
            if (pCur.Value is OracleRefCursor refCur && !refCur.IsNull)
            {
                await using var reader = refCur.GetDataReader();
                while (await reader.ReadAsync(ct))
                {
                    list.Add(new NearbyFieldRecordDto
                    {
                        RecordGuid = ReadStr(reader, "RECORDGUID") ?? string.Empty,
                        Username = ReadStr(reader, "USERNAME") ?? string.Empty,
                        TaskId = ReadNullableLong(reader, "TASKID"),
                        TaskTypeCode = ReadStr(reader, "TASKTYPECODE"),
                        TaskName = ReadStr(reader, "TASKNAME"),
                        OrgUnitId = ReadNullableLong(reader, "ORGUNITID"),
                        Level1ItemId = ReadNullableLong(reader, "LEVEL1ITEMID"),
                        Level2ItemId = ReadNullableLong(reader, "LEVEL2ITEMID"),
                        Level3ItemId = ReadNullableLong(reader, "LEVEL3ITEMID"),
                        SelectedItemId = ReadNullableLong(reader, "SELECTEDITEMID"),
                        DropdownPathLabel = ReadStr(reader, "DROPDOWNPATHLABEL") ?? "Kayıt",
                        DropdownPathJson = ReadStr(reader, "DROPDOWNPATHJSON"),
                        DynamicValuesJson = ReadStr(reader, "DYNAMICVALUESJSON"),
                        Notes = ReadStr(reader, "NOTES") ?? string.Empty,
                        Amount = ReadDecimal(reader, "AMOUNT", 1m),
                        EstimatedCost = ReadNullableDecimal(reader, "ESTIMATEDCOST"),
                        CurrencyCode = ReadStr(reader, "CURRENCYCODE") ?? "USD",
                        GeometryType = ReadStr(reader, "GEOMETRYTYPE") ?? "POINT",
                        GeometryWkt = ReadStr(reader, "GEOMETRYWKT"),
                        Latitude = ReadNullableDouble(reader, "LATITUDE"),
                        Longitude = ReadNullableDouble(reader, "LONGITUDE"),
                        AccuracyMeters = ReadNullableDouble(reader, "ACCURACYMETERS"),
                        LocationSource = ReadStr(reader, "LOCATIONSOURCE") ?? "LIVE_GPS",
                        RecoveryLatitude = ReadNullableDouble(reader, "RECOVERYLATITUDE"),
                        RecoveryLongitude = ReadNullableDouble(reader, "RECOVERYLONGITUDE"),
                        RecoveryAccuracyMeters = ReadNullableDouble(reader, "RECOVERYACCURACYMETERS"),
                        CapturedAt = ReadDateTimeOffset(reader, "CAPTUREDAT") ?? DateTimeOffset.UtcNow,
                        SyncedAtUtc = ReadDateTimeOffset(reader, "SYNCEDATUTC"),
                        Status = ReadStr(reader, "STATUS") ?? "SUBMITTED",
                        RecordStatus = HasColumn(reader, "RECORDSTATUS") ? (ReadStr(reader, "RECORDSTATUS") ?? "ACIK") : "ACIK",
                        PhotoCount = ReadInt(reader, "PHOTOCOUNT"),
                        DistanceMeters = ReadNullableDouble(reader, "DISTANCEMETERS"),
                    });
                }
            }
            return list;
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // Fallback if migration 18 (PKG_FIELD_TRACK) not yet applied
        }

        var access = await GetUserAccessProfileAsync(requestingUsername, ct);
        var hasCenter = latitude.HasValue && longitude.HasValue && radiusMeters > 0;
        double minLat = -90, maxLat = 90, minLon = -180, maxLon = 180;
        if (hasCenter)
        {
            var latDeg = radiusMeters / 111_320.0;
            var cosLat = Math.Max(0.1, Math.Cos(latitude!.Value * Math.PI / 180.0));
            var lonDeg = radiusMeters / (111_320.0 * cosLat);
            minLat = latitude.Value - latDeg;
            maxLat = latitude.Value + latDeg;
            minLon = longitude!.Value - lonDeg;
            maxLon = longitude.Value + lonDeg;
        }

        const string sql = """
            SELECT
                r.RECORD_GUID              AS RecordGuid,
                r.USERNAME                 AS Username,
                r.TASK_ID                  AS TaskId,
                r.TASK_TYPE_CODE           AS TaskTypeCode,
                r.TASK_NAME                AS TaskName,
                r.ORG_UNIT_ID              AS OrgUnitId,
                r.LEVEL1_ITEM_ID           AS Level1ItemId,
                r.LEVEL2_ITEM_ID           AS Level2ItemId,
                r.LEVEL3_ITEM_ID           AS Level3ItemId,
                r.SELECTED_ITEM_ID         AS SelectedItemId,
                r.DROPDOWN_PATH_JSON       AS DropdownPathJson,
                r.DYNAMIC_VALUES_JSON      AS DynamicValuesJson,
                NVL(r.NOTES, '')           AS Notes,
                NVL(r.AMOUNT, 1)           AS Amount,
                r.ESTIMATED_COST           AS EstimatedCost,
                NVL(r.CURRENCY_CODE, 'USD') AS CurrencyCode,
                NVL(r.GEOMETRY_TYPE, 'POINT') AS GeometryType,
                r.GEOMETRY_WKT             AS GeometryWkt,
                r.LATITUDE                 AS Latitude,
                r.LONGITUDE                AS Longitude,
                r.ACCURACY_METERS          AS AccuracyMeters,
                NVL(r.LOCATION_SOURCE, 'LIVE_GPS') AS LocationSource,
                r.RECOVERY_LATITUDE        AS RecoveryLatitude,
                r.RECOVERY_LONGITUDE       AS RecoveryLongitude,
                r.RECOVERY_ACCURACY_METERS AS RecoveryAccuracyMeters,
                r.CAPTURED_AT              AS CapturedAt,
                r.SYNCED_AT                AS SyncedAtUtc,
                NVL(r.STATUS, 'SUBMITTED') AS Status,
                NVL(r.RECORD_STATUS, 'ACIK') AS RecordStatus,
                (SELECT COUNT(*) FROM FIELD_PHOTO p WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PhotoCount
            FROM FIELD_RECORD r
            LEFT JOIN RECORD_STATUS rs ON rs.CODE = NVL(r.RECORD_STATUS, 'ACIK')
            WHERE r.IS_DELETED = 0
              AND NVL(rs.INCLUDE_IN_MOBILE_SYNC, 1) = 1
              AND r.LATITUDE IS NOT NULL
              AND r.LONGITUDE IS NOT NULL
              AND (:HasCenter = 0 OR (r.LATITUDE BETWEEN :MinLat AND :MaxLat AND r.LONGITUDE BETWEEN :MinLon AND :MaxLon))
            ORDER BY r.CAPTURED_AT DESC
            """;

        await using var conn = CreateConnection();
        var rows = (await conn.QueryAsync<NearbyFieldRecordDto>(
            new CommandDefinition(sql, new
            {
                HasCenter = hasCenter ? 1 : 0,
                MinLat = minLat,
                MaxLat = maxLat,
                MinLon = minLon,
                MaxLon = maxLon
            }, cancellationToken: ct))).ToList();

        var allowedOrgs = new HashSet<long>(access.AllowedOrgUnitIds);
        var allowedTasks = new HashSet<long>(access.AllowedViewTaskIds);

        var scoped = new List<NearbyFieldRecordDto>();
        foreach (var row in rows)
        {
            var isOwner = string.Equals(row.Username, requestingUsername, StringComparison.OrdinalIgnoreCase);

            // Role/Location scope enforcement
            if (!isOwner)
            {
                if (!access.CanViewAllInScope) continue;
                var isGenel = string.Equals(access.OrgUnitScopeType, "GENEL", StringComparison.OrdinalIgnoreCase);
                if (allowedOrgs.Count > 0)
                {
                    if (!row.OrgUnitId.HasValue)
                    {
                        if (!isGenel) continue;
                    }
                    else if (!allowedOrgs.Contains(row.OrgUnitId.Value))
                    {
                        continue;
                    }
                }
                if (allowedTasks.Count > 0 && row.TaskId.HasValue && !allowedTasks.Contains(row.TaskId.Value))
                    continue;
            }

            row.DropdownPathLabel = !string.IsNullOrWhiteSpace(row.DropdownPathJson)
                ? ParseDropdownPathLabel(row.DropdownPathJson)
                : (!string.IsNullOrWhiteSpace(row.TaskName) ? row.TaskName : "Kayıt");

            if (hasCenter && row.Latitude.HasValue && row.Longitude.HasValue)
            {
                row.DistanceMeters = Math.Round(
                    HaversineMeters(latitude!.Value, longitude!.Value, row.Latitude.Value, row.Longitude.Value), 1);
                if (row.DistanceMeters.Value > radiusMeters) continue;
            }

            scoped.Add(row);
        }

        IEnumerable<NearbyFieldRecordDto> ordered = hasCenter
            ? scoped.OrderBy(r => r.DistanceMeters ?? double.MaxValue)
            : scoped;

        return ordered.Take(Math.Clamp(limit, 1, 500)).ToList();
    }

    private static string ParseDropdownPathLabel(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return "Kayıt";
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind == JsonValueKind.Array)
            {
                var names = new List<string>();
                foreach (var el in doc.RootElement.EnumerateArray())
                {
                    if (el.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String)
                    {
                        var s = n.GetString();
                        if (!string.IsNullOrWhiteSpace(s)) names.Add(s);
                    }
                }
                if (names.Count > 0) return string.Join(" > ", names);
            }
        }
        catch { }
        return "Kayıt";
    }

    private static double HaversineMeters(double lat1, double lon1, double lat2, double lon2)
    {
        const double R = 6371000.0;
        var dLat = (lat2 - lat1) * Math.PI / 180.0;
        var dLon = (lon2 - lon1) * Math.PI / 180.0;
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(lat1 * Math.PI / 180.0) * Math.Cos(lat2 * Math.PI / 180.0) *
                Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        return R * 2.0 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1.0 - a));
    }

    public async Task<bool?> GetUserShowDebugTabsAsync(string username, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(username)) return null;
        const string sql = "SELECT SHOW_DEBUG_TABS FROM USER_CONFIG WHERE UPPER(USERNAME) = UPPER(:Username)";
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
                (SELECT COUNT(*) FROM FIELD_PHOTO p WHERE p.RECORD_GUID = r.RECORD_GUID AND p.IS_DELETED = 0) AS PhotoCount
            FROM FIELD_RECORD r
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
            INSERT INTO SMS_OTP (OTP_ID, USERNAME, PHONE_NUMBER, OTP_HASH, EXPIRES_AT)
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
            FROM SMS_OTP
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
        const string sql = "UPDATE SMS_OTP SET VERIFIED_AT = SYSTIMESTAMP WHERE OTP_ID = :OtpId";
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new { OtpId = otpId }, cancellationToken: ct));
    }

    public async Task IncrementOtpAttemptAsync(string otpId, CancellationToken ct = default)
    {
        const string sql = "UPDATE SMS_OTP SET ATTEMPT_COUNT = ATTEMPT_COUNT + 1 WHERE OTP_ID = :OtpId";
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new { OtpId = otpId }, cancellationToken: ct));
    }

    public async Task SaveAuthSessionAsync(string sessionGuid, string username, string? displayName, string? phoneNumber, string? deviceId, DateTimeOffset expiresAt, CancellationToken ct = default)
    {
        const string sql = """
            INSERT INTO AUTH_SESSION (SESSION_GUID, USERNAME, DISPLAY_NAME, PHONE_NUMBER, DEVICE_ID, EXPIRES_AT)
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

    public async Task RevokeUserAuthSessionsAsync(string username, CancellationToken ct = default)
    {
        const string sql = """
            UPDATE AUTH_SESSION
            SET IS_REVOKED = 1, REVOKED_AT = SYSTIMESTAMP
            WHERE UPPER(USERNAME) = UPPER(:Username)
              AND NVL(IS_REVOKED, 0) = 0
            """;
        try
        {
            await using var conn = CreateConnection();
            await conn.ExecuteAsync(new CommandDefinition(sql, new { Username = username }, cancellationToken: ct));
        }
        catch (OracleException ex) when (ex.Number is 942 or 904) { }
    }

    public async Task<bool> IsAuthSessionRevokedAsync(string sessionGuid, CancellationToken ct = default)
    {
        const string sql = """
            SELECT NVL(IS_REVOKED, 0)
            FROM AUTH_SESSION
            WHERE SESSION_GUID = :SessionGuid
            """;
        try
        {
            await using var conn = CreateConnection();
            var val = await conn.QueryFirstOrDefaultAsync<int?>(new CommandDefinition(sql, new { SessionGuid = sessionGuid }, cancellationToken: ct));
            return val.HasValue && val.Value == 1;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            return false;
        }
    }

    public async Task MarkPhotoUploadedAsync(string photoGuid, string sha256, string remoteUrl, CancellationToken ct = default)
    {
        const string sql = """
            UPDATE FIELD_PHOTO
            SET UPLOAD_STATUS = 'UPLOADED',
                REMOTE_FILE_URL = :RemoteUrl,
                FILE_SHA256 = :Sha256
            WHERE PHOTO_GUID = :PhotoGuid
            """;
        try
        {
            await using var conn = CreateConnection();
            await conn.ExecuteAsync(new CommandDefinition(sql, new { PhotoGuid = photoGuid, Sha256 = sha256, RemoteUrl = remoteUrl }, cancellationToken: ct));
        }
        catch (OracleException ex) when (ex.Number == 904)
        {
            const string fallback = "UPDATE FIELD_PHOTO SET UPLOAD_STATUS = 'UPLOADED', REMOTE_FILE_URL = :RemoteUrl WHERE PHOTO_GUID = :PhotoGuid";
            await using var conn = CreateConnection();
            await conn.ExecuteAsync(new CommandDefinition(fallback, new { PhotoGuid = photoGuid, RemoteUrl = remoteUrl }, cancellationToken: ct));
        }
    }

    public async Task<List<string>> InsertSystemLogsAsync(IEnumerable<SystemLogItemDto> logs, CancellationToken ct = default)
    {
        var items = logs.Where(l => !string.IsNullOrWhiteSpace(l.LogGuid)).ToList();
        if (items.Count == 0) return [];

        const string mergeSql = """
            MERGE INTO SYSTEM_LOG t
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

        // Part 6A: Single-call PL/SQL JSON_TABLE batch MERGE (preserves ANDROID, IOS, API)
        try
        {
            var payload = items.Select(item => new
            {
                logGuid = item.LogGuid,
                source = item.Source?.ToUpperInvariant() is "ANDROID" or "IOS" or "API" ? item.Source.ToUpperInvariant() : "ANDROID",
                layer = item.Layer?.ToUpperInvariant() is "CRASH" or "OPERATIONAL" or "ANALYTICS" or "API" ? item.Layer.ToUpperInvariant() : "OPERATIONAL",
                logLevel = item.LogLevel?.ToUpperInvariant() is "TRACE" or "DEBUG" or "INFO" or "WARN" or "ERROR" or "FATAL" ? item.LogLevel.ToUpperInvariant() : "INFO",
                category = item.Category,
                eventName = item.EventName,
                message = item.Message,
                stackTrace = item.StackTrace,
                payloadJson = item.PayloadJson,
                username = item.Username,
                deviceId = item.DeviceId,
                appVersion = item.AppVersion,
                osVersion = item.OsVersion,
                screenName = item.ScreenName,
                correlationId = item.CorrelationId,
                httpMethod = item.HttpMethod,
                httpPath = item.HttpPath,
                httpStatusCode = item.HttpStatusCode,
                durationMs = item.DurationMs,
                occurredAt = item.OccurredAt.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture)
            });

            var jsonClob = JsonSerializer.Serialize(payload);
            await using var pkgConn = CreateConnection();
            await pkgConn.OpenAsync(ct);
            await using var cmd = pkgConn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.INSERT_TELEMETRY_BATCH_JSON";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_logs_json", OracleDbType.Clob, jsonClob, ParameterDirection.Input);
            cmd.Parameters.Add("o_accepted_count", OracleDbType.Int32, ParameterDirection.Output);

            await cmd.ExecuteNonQueryAsync(ct);
            return items.Select(i => i.LogGuid).ToList();
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // Fallback if migration 18 (PKG_FIELD_TRACK) not yet applied
        }

        try
        {
            await using var conn = CreateConnection();
            await conn.OpenAsync(ct);
            await using var tx = await conn.BeginTransactionAsync(ct);

            foreach (var item in items)
            {
                var safeSource = item.Source?.ToUpperInvariant() is "ANDROID" or "IOS" or "API" ? item.Source.ToUpperInvariant() : "ANDROID";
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
        catch (OracleException ex) when (ex.Number == 942) // SYSTEM_LOG not migrated yet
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
            FROM SYSTEM_LOG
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

    public async Task<(UserAccessProfileDto UserAccess, List<TaskTypeDto> TaskTypes, List<TaskDefinitionDto> Tasks, bool? ShowDebugTabsOverride)> GetUserBootstrapAsync(
        string username,
        CancellationToken ct = default)
    {
        var effectiveUser = string.IsNullOrWhiteSpace(username) ? "TEST_USER" : username.Trim();
        try
        {
            await using var conn = CreateConnection();
            await conn.OpenAsync(ct);
            await using var cmd = conn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.GET_USER_BOOTSTRAP";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_username", OracleDbType.Varchar2, effectiveUser, ParameterDirection.Input);
            var pProfile = cmd.Parameters.Add("o_profile", OracleDbType.RefCursor, ParameterDirection.Output);
            var pOrgs = cmd.Parameters.Add("o_allowed_orgs", OracleDbType.RefCursor, ParameterDirection.Output);
            var pViewTasks = cmd.Parameters.Add("o_allowed_view_tasks", OracleDbType.RefCursor, ParameterDirection.Output);
            var pTaskTypes = cmd.Parameters.Add("o_task_types", OracleDbType.RefCursor, ParameterDirection.Output);
            var pTasks = cmd.Parameters.Add("o_tasks", OracleDbType.RefCursor, ParameterDirection.Output);
            var pFields = cmd.Parameters.Add("o_fields", OracleDbType.RefCursor, ParameterDirection.Output);

            await cmd.ExecuteNonQueryAsync(ct);

            var profile = new UserAccessProfileDto { Username = effectiveUser };
            bool? showDebugOverride = null;

            if (pProfile.Value is OracleRefCursor curProfile && !curProfile.IsNull)
            {
                await using var r = curProfile.GetDataReader();
                if (await r.ReadAsync(ct))
                {
                    profile.Username = ReadStr(r, "USERNAME") ?? effectiveUser;
                    profile.RoleCode = ReadStr(r, "ROLECODE") ?? "ADMIN";
                    profile.RoleName = ReadStr(r, "ROLENAME") ?? "Yönetici (Admin)";
                    profile.OrgUnitId = ReadNullableLong(r, "ORGUNITID") ?? 1;
                    profile.OrgUnitScopeType = ReadStr(r, "ORGUNITSCOPETYPE") ?? "GENEL";
                    profile.OrgUnitName = ReadStr(r, "ORGUNITNAME") ?? "Genel Merkez";
                    profile.CanViewAllInScope = ReadInt(r, "CANVIEWALLINSCOPE", 1) == 1;
                    profile.CanDeleteAnyInScope = ReadInt(r, "CANDELETEANYINSCOPE", 0) == 1;
                    profile.CanChangeRecordStatus = HasColumn(r, "CANCHANGERECORDSTATUS")
                        ? ReadInt(r, "CANCHANGERECORDSTATUS", 0) == 1
                        : string.Equals(profile.RoleCode, "ADMIN", StringComparison.OrdinalIgnoreCase);
                    if (HasColumn(r, "CANACCESSFIBER"))
                    {
                        profile.CanAccessFiber = ReadInt(r, "CANACCESSFIBER", 0) == 1;
                    }
                    if (HasColumn(r, "CANEDITLOCATION"))
                    {
                        profile.CanEditLocation = ReadInt(r, "CANEDITLOCATION", 0) == 1;
                    }
                    if (HasColumn(r, "CANEDITFIBERLOCATION"))
                    {
                        profile.CanEditFiberLocation = ReadInt(r, "CANEDITFIBERLOCATION", 0) == 1;
                    }
                    if (HasColumn(r, "CANEDITSAVEDLOCATION"))
                    {
                        profile.CanEditSavedLocation = ReadInt(r, "CANEDITSAVEDLOCATION", 0) == 1;
                    }
                    if (HasColumn(r, "CANEDITSAVEDFIBERLOCATION"))
                    {
                        profile.CanEditSavedFiberLocation = ReadInt(r, "CANEDITSAVEDFIBERLOCATION", 0) == 1;
                    }
                    var dbg = ReadNullableLong(r, "SHOWDEBUGTABS");
                    showDebugOverride = dbg.HasValue ? dbg.Value == 1 : null;
                }
            }

            if (pOrgs.Value is OracleRefCursor curOrgs && !curOrgs.IsNull)
            {
                await using var r = curOrgs.GetDataReader();
                while (await r.ReadAsync(ct))
                {
                    var id = ReadNullableLong(r, "ORGUNITID");
                    if (id.HasValue) profile.AllowedOrgUnitIds.Add(id.Value);
                }
            }

            if (pViewTasks.Value is OracleRefCursor curViewTasks && !curViewTasks.IsNull)
            {
                await using var r = curViewTasks.GetDataReader();
                while (await r.ReadAsync(ct))
                {
                    var id = ReadNullableLong(r, "TASKID");
                    if (id.HasValue) profile.AllowedViewTaskIds.Add(id.Value);
                }
            }

            var taskTypes = new List<TaskTypeDto>();
            if (pTaskTypes.Value is OracleRefCursor curTypes && !curTypes.IsNull)
            {
                await using var r = curTypes.GetDataReader();
                while (await r.ReadAsync(ct))
                {
                    taskTypes.Add(new TaskTypeDto
                    {
                        Id = ReadNullableLong(r, "ID") ?? 0,
                        Code = ReadStr(r, "CODE") ?? string.Empty,
                        Name = ReadStr(r, "NAME") ?? string.Empty,
                        ColorHex = ReadStr(r, "COLORHEX") ?? "#0284C7",
                        IconCode = ReadStr(r, "ICONCODE") ?? "INFO_CIRCLE",
                        SortOrder = ReadInt(r, "SORTORDER"),
                    });
                }
            }

            var tasks = new List<TaskDefinitionDto>();
            if (pTasks.Value is OracleRefCursor curTasks && !curTasks.IsNull)
            {
                await using var r = curTasks.GetDataReader();
                while (await r.ReadAsync(ct))
                {
                    tasks.Add(new TaskDefinitionDto
                    {
                        Id = ReadNullableLong(r, "ID") ?? 0,
                        TaskTypeId = ReadNullableLong(r, "TASKTYPEID") ?? 0,
                        TaskTypeCode = ReadStr(r, "TASKTYPECODE") ?? string.Empty,
                        TaskTypeName = ReadStr(r, "TASKTYPENAME") ?? string.Empty,
                        TaskTypeColorHex = ReadStr(r, "TASKTYPECOLORHEX") ?? "#0284C7",
                        TaskTypeIconCode = ReadStr(r, "TASKTYPEICONCODE") ?? "INFO_CIRCLE",
                        Code = ReadStr(r, "CODE") ?? string.Empty,
                        Name = ReadStr(r, "NAME") ?? string.Empty,
                        Description = ReadStr(r, "DESCRIPTION"),
                        MinPhotoCount = ReadInt(r, "MINPHOTOCOUNT", 1),
                        ShowAmountCost = ReadInt(r, "SHOWAMOUNTCOST", 1) == 1,
                        SortOrder = ReadInt(r, "SORTORDER"),
                        CanCreate = ReadInt(r, "CANCREATE", 1) == 1,
                        CanView = ReadInt(r, "CANVIEW", 1) == 1,
                        CanEditLocation = HasColumn(r, "CANEDITLOCATION") && ReadInt(r, "CANEDITLOCATION", 0) == 1,
                        CanDrawOnPhoto = HasColumn(r, "CANDRAWONPHOTO") && ReadInt(r, "CANDRAWONPHOTO", 0) == 1,
                    });
                }
            }

            // Hydrate ALLOW_PHOTO_ANNOTATION & ALLOW_GEOM_* directly if PKG_FIELD_TRACK.GET_BOOTSTRAP predates Migrations 33/34
            if (tasks.Count > 0)
            {
                await HydrateTaskExtraFlagsAsync(conn, tasks, ct);
            }

            var fieldsByTask = new Dictionary<long, List<TaskFieldDto>>();
            if (pFields.Value is OracleRefCursor curFields && !curFields.IsNull)
            {
                await using var r = curFields.GetDataReader();
                while (await r.ReadAsync(ct))
                {
                    var field = new TaskFieldDto
                    {
                        Id = ReadNullableLong(r, "ID") ?? 0,
                        TaskId = ReadNullableLong(r, "TASKID") ?? 0,
                        Code = ReadStr(r, "CODE") ?? string.Empty,
                        Label = ReadStr(r, "LABEL") ?? string.Empty,
                        FieldType = ReadStr(r, "FIELDTYPE") ?? "TEXT",
                        SortOrder = ReadInt(r, "SORTORDER"),
                        IsRequired = ReadInt(r, "ISREQUIRED", 0) == 1,
                        Placeholder = ReadStr(r, "PLACEHOLDER"),
                        DefaultValue = ReadStr(r, "DEFAULTVALUE"),
                        UnitLabel = ReadStr(r, "UNITLABEL"),
                        DropdownRootId = ReadNullableLong(r, "DROPDOWNROOTID"),
                        OptionsJson = ReadStr(r, "OPTIONSJSON"),
                        ParentFieldId = ReadNullableLong(r, "PARENTFIELDID"),
                        VisibleWhenValue = ReadStr(r, "VISIBLEWHENVALUE"),
                        MinValue = ReadNullableDecimal(r, "MINVALUE"),
                        MaxValue = ReadNullableDecimal(r, "MAXVALUE"),
                    };
                    if (!fieldsByTask.TryGetValue(field.TaskId, out var list))
                    {
                        list = [];
                        fieldsByTask[field.TaskId] = list;
                    }
                    list.Add(field);
                }
            }

            foreach (var task in tasks)
            {
                if (fieldsByTask.TryGetValue(task.Id, out var list))
                {
                    task.Fields = list;
                }
            }

            if (!profile.CanAccessFiber && string.Equals(profile.RoleCode, "ADMIN", StringComparison.OrdinalIgnoreCase))
            {
                profile.CanAccessFiber = await ResolveUserCanAccessFiberAsync(conn, effectiveUser, profile.RoleCode, ct);
            }

            return (profile, taskTypes, tasks, showDebugOverride);
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // Fallback if migration 18 (PKG_FIELD_TRACK) not yet applied
            var profile = await GetUserAccessProfileAsync(effectiveUser, ct);
            var types = await GetTaskTypesAsync(ct);
            var tasks = await GetTasksForUserAsync(effectiveUser, ct);
            var debugOverride = await GetUserShowDebugTabsAsync(effectiveUser, ct);
            return (profile, types, tasks, debugOverride);
        }
    }

    public async Task<(string Status, string? PhoneNumber, DateTimeOffset? ExpiresAt)> VerifySmsOtpAtomicAsync(
        string otpId,
        string username,
        string otpHash,
        string? deviceId,
        string sessionGuid,
        int validityHours,
        int maxAttempts,
        CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            await conn.OpenAsync(ct);
            await using var cmd = conn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.VERIFY_SMS_OTP";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_otp_id", OracleDbType.Varchar2, otpId, ParameterDirection.Input);
            cmd.Parameters.Add("p_username", OracleDbType.Varchar2, username, ParameterDirection.Input);
            cmd.Parameters.Add("p_otp_hash", OracleDbType.Varchar2, otpHash, ParameterDirection.Input);
            cmd.Parameters.Add("p_device_id", OracleDbType.Varchar2, (object?)deviceId ?? DBNull.Value, ParameterDirection.Input);
            cmd.Parameters.Add("p_session_guid", OracleDbType.Varchar2, sessionGuid, ParameterDirection.Input);
            cmd.Parameters.Add("p_validity_hours", OracleDbType.Int32, Math.Max(1, validityHours), ParameterDirection.Input);
            cmd.Parameters.Add("p_max_attempts", OracleDbType.Int32, Math.Max(1, maxAttempts), ParameterDirection.Input);
            var pStatus = cmd.Parameters.Add("o_status", OracleDbType.Varchar2, 32, null, ParameterDirection.Output);
            var pPhone = cmd.Parameters.Add("o_phone_number", OracleDbType.Varchar2, 64, null, ParameterDirection.Output);
            var pExp = cmd.Parameters.Add("o_expires_at", OracleDbType.TimeStampTZ, ParameterDirection.Output);

            await cmd.ExecuteNonQueryAsync(ct);

            var status = pStatus.Value?.ToString() ?? "NOT_FOUND";
            var phone = pPhone.Value is OracleString ps && !ps.IsNull ? ps.Value : null;
            DateTimeOffset? expiresAt = null;
            if (pExp.Value is OracleTimeStampTZ tz && !tz.IsNull)
            {
                expiresAt = new DateTimeOffset(tz.Value, tz.GetTimeZoneOffset());
            }
            return (status, phone, expiresAt);
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            // Fallback if migration 18 (PKG_FIELD_TRACK) not yet applied
            var otp = await GetSmsOtpAsync(otpId, username, ct);
            if (otp is null) return ("NOT_FOUND", null, null);
            if (otp.Value.VerifiedAt is not null) return ("ALREADY_USED", otp.Value.PhoneNumber, null);
            if (otp.Value.ExpiresAt < DateTimeOffset.UtcNow) return ("EXPIRED", otp.Value.PhoneNumber, null);
            if (otp.Value.AttemptCount >= Math.Max(1, maxAttempts)) return ("TOO_MANY_ATTEMPTS", otp.Value.PhoneNumber, null);
            if (!string.Equals(otp.Value.OtpHash, otpHash, StringComparison.Ordinal))
            {
                await IncrementOtpAttemptAsync(otpId, ct);
                return ("INVALID_CODE", otp.Value.PhoneNumber, null);
            }
            await MarkSmsOtpVerifiedAsync(otpId, ct);
            var exp = DateTimeOffset.UtcNow.AddHours(Math.Max(1, validityHours));
            await SaveAuthSessionAsync(sessionGuid, username, username, otp.Value.PhoneNumber, deviceId, exp, ct);
            return ("OK", otp.Value.PhoneNumber, exp);
        }
    }

    private static bool HasColumn(OracleDataReader reader, string col)
    {
        for (int i = 0; i < reader.FieldCount; i++)
        {
            if (string.Equals(reader.GetName(i), col, StringComparison.OrdinalIgnoreCase))
                return true;
        }
        return false;
    }

    private sealed class TaskPhotoFlagRow
    {
        public long Id { get; set; }
        public int AllowPhoto { get; set; }
    }

    private sealed class TaskGeomFlagRow
    {
        public long Id { get; set; }
        public int AllowPt { get; set; }
        public int AllowLn { get; set; }
        public int AllowPg { get; set; }
    }

    private sealed class TaskMultiGeomFlagRow
    {
        public long Id { get; set; }
        public int AllowMulti { get; set; }
    }

    private static async Task HydrateTaskExtraFlagsAsync(
        OracleConnection conn,
        List<TaskDefinitionDto> tasks,
        CancellationToken ct)
    {
        if (tasks.Count == 0) return;

        try
        {
            var photoFlags = (await conn.QueryAsync<TaskPhotoFlagRow>(
                new CommandDefinition("SELECT ID AS Id, NVL(ALLOW_PHOTO_ANNOTATION, 0) AS AllowPhoto FROM TASK_DEFINITION WHERE IS_ACTIVE = 1", cancellationToken: ct)))
                .ToDictionary(x => x.Id, x => x.AllowPhoto == 1);
            foreach (var t in tasks)
            {
                if (photoFlags.TryGetValue(t.Id, out var allow))
                    t.CanDrawOnPhoto = allow;
            }
        }
        catch (OracleException ex) when (ex.Number is 904 or 942) { }

        try
        {
            var geomFlags = (await conn.QueryAsync<TaskGeomFlagRow>(
                new CommandDefinition("SELECT ID AS Id, NVL(ALLOW_GEOM_POINT, 1) AS AllowPt, NVL(ALLOW_GEOM_LINESTRING, 0) AS AllowLn, NVL(ALLOW_GEOM_POLYGON, 0) AS AllowPg FROM TASK_DEFINITION WHERE IS_ACTIVE = 1", cancellationToken: ct)))
                .ToDictionary(x => x.Id);
            foreach (var t in tasks)
            {
                if (geomFlags.TryGetValue(t.Id, out var g))
                {
                    t.AllowGeomPoint = g.AllowPt == 1;
                    t.AllowGeomLineString = g.AllowLn == 1;
                    t.AllowGeomPolygon = g.AllowPg == 1;
                }
            }
        }
        catch (OracleException ex) when (ex.Number is 904 or 942) { }

        try
        {
            var multiFlags = (await conn.QueryAsync<TaskMultiGeomFlagRow>(
                new CommandDefinition("SELECT ID AS Id, NVL(ALLOW_MULTI_GEOMETRY, 0) AS AllowMulti FROM TASK_DEFINITION WHERE IS_ACTIVE = 1", cancellationToken: ct)))
                .ToDictionary(x => x.Id);
            foreach (var t in tasks)
            {
                if (multiFlags.TryGetValue(t.Id, out var m))
                {
                    t.AllowMultiGeometry = m.AllowMulti == 1;
                }
            }
        }
        catch (OracleException ex) when (ex.Number is 904 or 942) { }
    }

    public async Task<List<RecordStatusDto>> GetRecordStatusesAsync(CancellationToken ct = default)
    {
        const string sql = """
            SELECT CODE AS Code, NAME AS Name, COLOR_HEX AS ColorHex,
                   INCLUDE_IN_MOBILE_SYNC AS IncludeInMobileSync, SORT_ORDER AS SortOrder,
                   NVL(IS_ACTIVE, 1) AS IsActive
            FROM RECORD_STATUS
            WHERE IS_ACTIVE = 1
            ORDER BY SORT_ORDER ASC, CODE ASC
            """;
        try
        {
            await using var conn = CreateConnection();
            var rows = (await conn.QueryAsync<RecordStatusDto>(new CommandDefinition(sql, cancellationToken: ct))).ToList();
            if (rows.Count > 0) return rows;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904) { }

        return
        [
            new() { Code = "ACIK", Name = "Açık", ColorHex = "#0284C7", IncludeInMobileSync = true, SortOrder = 10, IsActive = true },
            new() { Code = "ISLEMDE", Name = "İşlemde", ColorHex = "#F59E0B", IncludeInMobileSync = true, SortOrder = 20, IsActive = true },
            new() { Code = "TAMAMLANDI", Name = "Tamamlandı", ColorHex = "#10B981", IncludeInMobileSync = false, SortOrder = 30, IsActive = true },
            new() { Code = "IPTAL", Name = "İptal", ColorHex = "#EF4444", IncludeInMobileSync = false, SortOrder = 40, IsActive = true },
        ];
    }

    public async Task<List<RecordStatusDto>> GetAllRecordStatusesAsync(CancellationToken ct = default)
    {
        const string sql = """
            SELECT CODE AS Code, NAME AS Name, COLOR_HEX AS ColorHex,
                   INCLUDE_IN_MOBILE_SYNC AS IncludeInMobileSync, SORT_ORDER AS SortOrder,
                   NVL(IS_ACTIVE, 1) AS IsActive
            FROM RECORD_STATUS
            ORDER BY SORT_ORDER ASC, CODE ASC
            """;
        try
        {
            await using var conn = CreateConnection();
            var rows = (await conn.QueryAsync<RecordStatusDto>(new CommandDefinition(sql, cancellationToken: ct))).ToList();
            if (rows.Count > 0) return rows;
        }
        catch (OracleException ex) when (ex.Number is 942 or 904) { }

        return await GetRecordStatusesAsync(ct);
    }

    public async Task UpsertRecordStatusAsync(RecordStatusDto status, CancellationToken ct = default)
    {
        var code = string.IsNullOrWhiteSpace(status.Code)
            ? throw new ArgumentException("Durum kodu (CODE) gereklidir.")
            : status.Code.Trim().ToUpperInvariant();
        var name = string.IsNullOrWhiteSpace(status.Name) ? code : status.Name.Trim();
        var colorHex = string.IsNullOrWhiteSpace(status.ColorHex) ? "#0284C7" : status.ColorHex.Trim();

        const string sql = """
            MERGE INTO RECORD_STATUS t
            USING (SELECT :Code AS CODE FROM DUAL) s
            ON (UPPER(t.CODE) = UPPER(s.CODE))
            WHEN MATCHED THEN
                UPDATE SET
                    t.NAME = :Name,
                    t.COLOR_HEX = :ColorHex,
                    t.INCLUDE_IN_MOBILE_SYNC = :IncludeInMobileSync,
                    t.SORT_ORDER = :SortOrder,
                    t.IS_ACTIVE = :IsActive
            WHEN NOT MATCHED THEN
                INSERT (CODE, NAME, COLOR_HEX, INCLUDE_IN_MOBILE_SYNC, SORT_ORDER, IS_ACTIVE)
                VALUES (:Code, :Name, :ColorHex, :IncludeInMobileSync, :SortOrder, :IsActive)
            """;
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            Code = code,
            Name = name,
            ColorHex = colorHex,
            IncludeInMobileSync = status.IncludeInMobileSync ? 1 : 0,
            SortOrder = status.SortOrder,
            IsActive = status.IsActive ? 1 : 0
        }, cancellationToken: ct));
    }

    public async Task<string> UpdateRecordStatusAsync(string recordGuid, string requestingUsername, string recordStatus, CancellationToken ct = default)
    {
        try
        {
            await using var conn = CreateConnection();
            await conn.OpenAsync(ct);
            await using var cmd = conn.CreateCommand();
            cmd.CommandType = CommandType.StoredProcedure;
            cmd.CommandText = "PKG_FIELD_TRACK.UPDATE_RECORD_STATUS";
            cmd.BindByName = true;
            cmd.Parameters.Add("p_record_guid", OracleDbType.Varchar2, recordGuid, ParameterDirection.Input);
            cmd.Parameters.Add("p_username", OracleDbType.Varchar2, requestingUsername, ParameterDirection.Input);
            cmd.Parameters.Add("p_record_status", OracleDbType.Varchar2, recordStatus, ParameterDirection.Input);
            var pOut = cmd.Parameters.Add("o_status", OracleDbType.Varchar2, 32, null, ParameterDirection.Output);
            await cmd.ExecuteNonQueryAsync(ct);
            return pOut.Value?.ToString() ?? "NOT_FOUND";
        }
        catch (OracleException ex) when (ex.Number is 6550 or 4063 or 6508)
        {
            return "FORBIDDEN";
        }
    }

    private static string? ReadStr(OracleDataReader reader, string col)
    {
        var ord = reader.GetOrdinal(col);
        return reader.IsDBNull(ord) ? null : reader.GetValue(ord)?.ToString();
    }

    private static int ReadInt(OracleDataReader reader, string col, int fallback = 0)
    {
        var ord = reader.GetOrdinal(col);
        return reader.IsDBNull(ord) ? fallback : Convert.ToInt32(reader.GetValue(ord), CultureInfo.InvariantCulture);
    }

    private static long? ReadNullableLong(OracleDataReader reader, string col)
    {
        var ord = reader.GetOrdinal(col);
        return reader.IsDBNull(ord) ? null : Convert.ToInt64(reader.GetValue(ord), CultureInfo.InvariantCulture);
    }

    private static double? ReadNullableDouble(OracleDataReader reader, string col)
    {
        var ord = reader.GetOrdinal(col);
        return reader.IsDBNull(ord) ? null : Convert.ToDouble(reader.GetValue(ord), CultureInfo.InvariantCulture);
    }

    private static decimal ReadDecimal(OracleDataReader reader, string col, decimal fallback = 0m)
    {
        var ord = reader.GetOrdinal(col);
        return reader.IsDBNull(ord) ? fallback : Convert.ToDecimal(reader.GetValue(ord), CultureInfo.InvariantCulture);
    }

    private static decimal? ReadNullableDecimal(OracleDataReader reader, string col)
    {
        var ord = reader.GetOrdinal(col);
        return reader.IsDBNull(ord) ? null : Convert.ToDecimal(reader.GetValue(ord), CultureInfo.InvariantCulture);
    }

    private static DateTimeOffset? ReadDateTimeOffset(OracleDataReader reader, string col)
    {
        var ord = reader.GetOrdinal(col);
        if (reader.IsDBNull(ord)) return null;
        var val = reader.GetValue(ord);
        return val switch
        {
            DateTimeOffset dto => dto,
            DateTime dt => new DateTimeOffset(DateTime.SpecifyKind(dt, DateTimeKind.Utc)),
            _ => null
        };
    }

    private static string? Truncate(string? value, int maxLen)
        => string.IsNullOrEmpty(value) || value.Length <= maxLen ? value : value[..maxLen];

    // =========================================================================
    // Admin Configuration Studio CRUD (Oracle)
    // =========================================================================

    public async Task<AdminSnapshotDto> GetAdminSnapshotAsync(CancellationToken ct = default)
    {
        var snap = new AdminSnapshotDto();

        async Task RunSection(string name, Func<Task> action)
        {
            try { await action(); }
            catch (Exception ex)
            {
                _logger?.LogError(ex, "[ADMIN_SNAPSHOT] Section '{Section}' failed: {Message}", name, ex.Message);
            }
        }

        await RunSection("Configs", async () => snap.Configs = await GetAppConfigEntriesAsync(ct));
        await RunSection("DropdownItems", async () => snap.DropdownItems = await GetActiveDropdownItemsAsync(ct));
        await RunSection("TaskTypes", async () => snap.TaskTypes = await GetTaskTypesAsync(ct));
        await RunSection("RecordStatuses", async () => snap.RecordStatuses = await GetAllRecordStatusesAsync(ct));

        await using var conn = CreateConnection();

        // 1. Corporate Geographic Scope Hierarchy from GISMASTER.CITY_ATTRIBUTES + WEB_REPORT.MUDURLUK_LISTE
        var orgUnits = new List<OrgUnitDto>
        {
            new() { Id = 0, ParentId = null, ScopeType = "GENEL", Code = "TR", Name = "Türkiye (Genel)", IsActive = true }
        };
        await RunSection("OrgUnits.Bolgeler", async () =>
        {
            var bolgeler = (await conn.QueryAsync<OrgUnitDto>(new CommandDefinition("""
                SELECT DISTINCT COUNTY_ID AS Id, 0 AS ParentId, 'BOLGE' AS ScopeType,
                       'BOLGE_' || COUNTY_ID AS Code,
                       NVL(MAX(COUNTY_NAME), 'Bölge #' || COUNTY_ID) AS Name, 1 AS IsActive
                FROM GISMASTER.CITY_ATTRIBUTES
                WHERE COUNTY_ID IS NOT NULL
                GROUP BY COUNTY_ID
                ORDER BY Name ASC
                """, cancellationToken: ct))).ToList();
            orgUnits.AddRange(bolgeler);
        });
        await RunSection("OrgUnits.Iller", async () =>
        {
            var iller = (await conn.QueryAsync<OrgUnitDto>(new CommandDefinition("""
                SELECT CITY_ID AS Id, COUNTY_ID AS ParentId, 'IL' AS ScopeType,
                       NVL(TO_CHAR(CITY_CODE), TO_CHAR(CITY_ID)) AS Code,
                       NVL(CITY_NAME, 'İl #' || CITY_ID) AS Name, 1 AS IsActive
                FROM GISMASTER.CITY_ATTRIBUTES
                ORDER BY CITY_NAME ASC
                """, cancellationToken: ct))).ToList();
            orgUnits.AddRange(iller);
        });
        await RunSection("OrgUnits.Mudurlukler", async () =>
        {
            var mudurlukler = (await conn.QueryAsync<OrgUnitDto>(new CommandDefinition("""
                SELECT DISTINCT m.MUDURLUK_ID AS Id, ca.CITY_ID AS ParentId, 'MUDURLUK' AS ScopeType,
                       'MUD_' || m.MUDURLUK_ID AS Code,
                       NVL(m.MUDURLUK, 'Müdürlük #' || m.MUDURLUK_ID) || ' (' || NVL(m.IL, '') || ')' AS Name,
                       1 AS IsActive
                FROM WEB_REPORT.MUDURLUK_LISTE m
                LEFT JOIN GISMASTER.CITY_ATTRIBUTES ca ON UPPER(TRIM(ca.CITY_NAME)) = UPPER(TRIM(m.IL))
                WHERE m.MUDURLUK_ID IS NOT NULL
                ORDER BY Name ASC
                """, cancellationToken: ct))).ToList();
            orgUnits.AddRange(mudurlukler);
        });
        snap.OrgUnits = orgUnits;

        // 2. Corporate Roles from WEB_REPORT.TTROLE + WEB_REPORT.TTRESOURCEACTION (APPLICATIONID = 89999)
        await RunSection("Roles", async () =>
        {
            snap.Roles = (await conn.QueryAsync<RoleDto>(new CommandDefinition("""
                SELECT
                    r.ID AS Id,
                    UPPER(TRIM(r.NAME)) AS Code,
                    r.NAME AS Name,
                    NVL(MAX(ra.SCOPETYPE), 4) AS ScopeType,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.READTT    ELSE 0 END), 0) AS CanViewAllInScope,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.DELETETT  ELSE 0 END), 0) AS CanDeleteAnyInScope,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) IN ('ROTA_FIELD_RECORD', 'ROTA_FIBER') THEN ra.APPROVAL ELSE 0 END), 0) AS CanChangeRecordStatus,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.EXECUTETT ELSE 0 END), 0) AS CanEditLocation,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIELD_RECORD' THEN ra.UPDATETT  ELSE 0 END), 0) AS CanEditSavedLocation,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIBER'        THEN ra.READTT    ELSE 0 END), 0) AS CanAccessFiber,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIBER'        THEN ra.EXECUTETT ELSE 0 END), 0) AS CanEditFiberLocation,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_FIBER'        THEN ra.UPDATETT  ELSE 0 END), 0) AS CanEditSavedFiberLocation,
                    NVL(MAX(CASE WHEN UPPER(res.NAME_IN_APP) = 'ROTA_DEBUG_TABS'   THEN ra.READTT    ELSE 0 END), 0) AS ShowDebugTabs,
                    1 AS IsActive
                FROM WEB_REPORT.TTROLE r
                LEFT JOIN WEB_REPORT.TTRESOURCEACTION ra ON ra.ROLEID = r.ID AND ra.APPLICATIONID = 89999
                LEFT JOIN WEB_REPORT.TTRESOURCE res ON res.ID = ra.RESOURCEID AND res.RESOURCETYPEID = 1
                WHERE EXISTS (SELECT 1 FROM WEB_REPORT.TTRESOURCEACTION x WHERE x.ROLEID = r.ID AND x.APPLICATIONID = 89999)
                   OR UPPER(TRIM(r.NAME)) LIKE 'ROTA%'
                GROUP BY r.ID, r.NAME
                ORDER BY r.ID ASC
                """, cancellationToken: ct))).ToList();
        });

        // 3. Corporate User <-> Role <-> Scope from WEB_REPORT.TTUSERROLE + GISMASTER.USER_DEFINITIONS
        await RunSection("UserRoleScopes", async () =>
        {
            snap.UserRoleScopes = (await conn.QueryAsync<UserRoleScopeDto>(new CommandDefinition("""
                SELECT
                    (ur.USERID * 1000000 + ur.ROLEID) AS Id,
                    ur.USERID                         AS UserId,
                    TRIM(u.IDENTITY)                  AS Username,
                    TRIM(u.NAME || ' ' || u.SURNAME)  AS DisplayName,
                    ur.ROLEID                         AS RoleId,
                    NVL(ur.SCOPETYPE, 4)              AS ScopeType,
                    NVL(ur.SUBID, 0)                  AS OrgUnitId,
                    CASE WHEN NVL(u.ACC_STATE, 0) = 0 THEN 1 ELSE 0 END AS IsActive
                FROM WEB_REPORT.TTUSERROLE ur
                INNER JOIN GISMASTER.USER_DEFINITIONS u ON u.ID = ur.USERID
                INNER JOIN WEB_REPORT.TTROLE r ON r.ID = ur.ROLEID
                WHERE EXISTS (SELECT 1 FROM WEB_REPORT.TTRESOURCEACTION x WHERE x.ROLEID = ur.ROLEID AND x.APPLICATIONID = 89999)
                   OR UPPER(TRIM(r.NAME)) LIKE 'ROTA%'
                ORDER BY u.IDENTITY ASC, ur.ROLEID ASC
                """, cancellationToken: ct))).ToList();
        });

        // 4. Task Role Access from TASK_DEFINITION + WEB_REPORT.TTRESOURCE (RESOURCETYPEID=2) + TTRESOURCEACTION (89999)
        await RunSection("TaskRoleAccess", async () =>
        {
            snap.TaskRoleAccess = (await conn.QueryAsync<TaskRoleAccessDto>(new CommandDefinition("""
                SELECT
                    td.ID                       AS TaskId,
                    ra.ROLEID                   AS RoleId,
                    CAST(NULL AS NUMBER)        AS OrgUnitId,
                    MAX(NVL(ra.INSERTT, 0))     AS CanCreate,
                    MAX(NVL(ra.READTT, 0))      AS CanView,
                    MAX(NVL(ra.EXECUTETT, 0))   AS CanEditLocation
                FROM TASK_DEFINITION td
                INNER JOIN WEB_REPORT.TTRESOURCE res
                    ON UPPER(res.NAME_IN_APP) = UPPER(td.CODE) AND res.RESOURCETYPEID = 2
                INNER JOIN WEB_REPORT.TTRESOURCEACTION ra
                    ON ra.RESOURCEID = res.ID AND ra.APPLICATIONID = 89999
                WHERE td.IS_ACTIVE = 1
                GROUP BY td.ID, ra.ROLEID
                ORDER BY ra.ROLEID ASC, td.ID ASC
                """, cancellationToken: ct))).ToList();
        });

        await RunSection("Tasks", async () =>
        {
            var allTasks = (await conn.QueryAsync<TaskDefinitionDto>(new CommandDefinition("""
                SELECT t.ID AS Id, t.TASK_TYPE_ID AS TaskTypeId,
                       tt.CODE AS TaskTypeCode, tt.NAME AS TaskTypeName, tt.COLOR_HEX AS TaskTypeColorHex,
                       NVL(tt.ICON_CODE, CASE WHEN UPPER(tt.CODE) = 'IS_EMRI' THEN 'FAULT_WRENCH' ELSE 'INFO_CIRCLE' END) AS TaskTypeIconCode,
                       t.CODE AS Code, t.NAME AS Name, t.DESCRIPTION AS Description,
                       t.MIN_PHOTO_COUNT AS MinPhotoCount, t.SHOW_AMOUNT_COST AS ShowAmountCost,
                       t.SORT_ORDER AS SortOrder, 1 AS CanCreate, 1 AS CanView, 1 AS CanEditLocation
                FROM TASK_DEFINITION t
                INNER JOIN TASK_TYPE tt ON tt.ID = t.TASK_TYPE_ID
                WHERE t.IS_ACTIVE = 1
                ORDER BY t.SORT_ORDER ASC, t.ID ASC
                """, cancellationToken: ct))).ToList();

            await HydrateTaskExtraFlagsAsync(conn, allTasks, ct);

            var allFields = (await conn.QueryAsync<TaskFieldDto>(new CommandDefinition("""
                SELECT ID AS Id, TASK_ID AS TaskId, CODE AS Code, LABEL AS Label, FIELD_TYPE AS FieldType,
                       SORT_ORDER AS SortOrder, IS_REQUIRED AS IsRequired, PLACEHOLDER AS Placeholder,
                       DEFAULT_VALUE AS DefaultValue, UNIT_LABEL AS UnitLabel, DROPDOWN_ROOT_ID AS DropdownRootId,
                       OPTIONS_JSON AS OptionsJson, PARENT_FIELD_ID AS ParentFieldId,
                       VISIBLE_WHEN_VALUE AS VisibleWhenValue, MIN_VALUE AS MinValue, MAX_VALUE AS MaxValue
                FROM TASK_FIELD WHERE IS_ACTIVE = 1
                ORDER BY TASK_ID ASC, SORT_ORDER ASC, ID ASC
                """, cancellationToken: ct))).ToList();

            var byTask = allFields.GroupBy(f => f.TaskId).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var t in allTasks)
            {
                if (byTask.TryGetValue(t.Id, out var fList)) t.Fields = fList;
            }
            snap.Tasks = allTasks;
        });

        // 5. Do NOT dump GISMASTER.USER_DEFINITIONS in snapshot; users are queried on-demand via /admin/users/search
        snap.UserConfigs = [];

        await RunSection("FiberColorStandards", async () =>
        {
            snap.FiberColorStandards = await GetFiberColorStandardsAsync(ct);
        });

        return snap;
    }

    public async Task SaveAdminConfigsAsync(List<AppConfigEntryDto> configs, CancellationToken ct = default)
    {
        if (configs.Count == 0) return;
        const string sql = """
            MERGE INTO APP_CONFIG t
            USING (SELECT :ConfigKey AS CONFIG_KEY FROM DUAL) s
            ON (t.CONFIG_KEY = s.CONFIG_KEY)
            WHEN MATCHED THEN
                UPDATE SET CONFIG_VALUE = :ConfigValue,
                           VALUE_TYPE   = NVL(:ValueType, t.VALUE_TYPE),
                           CATEGORY     = NVL(:Category, t.CATEGORY),
                           DESCRIPTION  = NVL(:Description, t.DESCRIPTION),
                           UPDATED_AT   = SYSTIMESTAMP
            WHEN NOT MATCHED THEN
                INSERT (CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY, DESCRIPTION)
                VALUES (:ConfigKey, :ConfigValue, NVL(:ValueType, 'STRING'), NVL(:Category, 'GENERAL'), :Description)
            """;
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        foreach (var c in configs)
        {
            await conn.ExecuteAsync(new CommandDefinition(sql, c, transaction: tx, cancellationToken: ct));
        }
        await tx.CommitAsync(ct);
    }

    public async Task UpsertOrgUnitAsync(OrgUnitDto unit, CancellationToken ct = default)
    {
        const string sql = """
            MERGE INTO ORG_UNIT t
            USING (SELECT :Id AS ID FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN
                UPDATE SET PARENT_ID = :ParentId, SCOPE_TYPE = :ScopeType, CODE = :Code, NAME = :Name, IS_ACTIVE = :IsActive
            WHEN NOT MATCHED THEN
                INSERT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME, IS_ACTIVE)
                VALUES (:Id, :ParentId, :ScopeType, :Code, :Name, :IsActive)
            """;
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            unit.Id, unit.ParentId, unit.ScopeType, unit.Code, unit.Name,
            IsActive = unit.IsActive ? 1 : 0
        }, cancellationToken: ct));
    }

    public async Task UpsertRoleAsync(RoleDto role, CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        var roleId = role.Id > 0 ? role.Id : 89901;
        var roleName = string.IsNullOrWhiteSpace(role.Name) ? role.Code : role.Name.Trim();
        var scopeType = role.ScopeType is 1 or 2 or 3 or 4 or 5 ? role.ScopeType : 4;

        // 1. Upsert into WEB_REPORT.TTROLE
        await conn.ExecuteAsync(new CommandDefinition("""
            MERGE INTO WEB_REPORT.TTROLE t
            USING (SELECT :Id AS ID, :Name AS NAME FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN UPDATE SET t.NAME = s.NAME
            WHEN NOT MATCHED THEN INSERT (ID, NAME) VALUES (s.ID, s.NAME)
            """, new { Id = roleId, Name = roleName }, transaction: tx, cancellationToken: ct));

        // 2. Replace module-level TTRESOURCEACTION rows (89901=Field, 89902=Fiber, 89903=Debug) for APPLICATIONID=89999
        await conn.ExecuteAsync(new CommandDefinition("""
            DELETE FROM WEB_REPORT.TTRESOURCEACTION
            WHERE ROLEID = :RoleId
              AND APPLICATIONID = 89999
              AND RESOURCEID IN (89901, 89902, 89903)
            """, new { RoleId = roleId }, transaction: tx, cancellationToken: ct));

        const string insAction = """
            INSERT INTO WEB_REPORT.TTRESOURCEACTION
                (ROLEID, RESOURCEID, READTT, INSERTT, EXECUTETT, EXPORT, APPROVAL, PRM1, PRM2, PRM3, UPDATETT, DELETETT, SCOPETYPE, APPLICATIONID)
            VALUES
                (:RoleId, :ResourceId, :ReadTt, :InsertTt, :ExecuteTt, 0, :Approval, 0, 0, 0, :UpdateTt, :DeleteTt, :ScopeType, 89999)
            """;

        // ROTA_FIELD_RECORD (89901)
        await conn.ExecuteAsync(new CommandDefinition(insAction, new
        {
            RoleId = roleId,
            ResourceId = 89901,
            ReadTt = role.CanViewAllInScope ? 1 : 0,
            InsertTt = 1,
            ExecuteTt = role.CanEditLocation ? 1 : 0,
            Approval = role.CanChangeRecordStatus ? 1 : 0,
            UpdateTt = role.CanEditSavedLocation ? 1 : 0,
            DeleteTt = role.CanDeleteAnyInScope ? 1 : 0,
            ScopeType = scopeType
        }, transaction: tx, cancellationToken: ct));

        // ROTA_FIBER (89902)
        if (role.CanAccessFiber || role.CanEditFiberLocation || role.CanEditSavedFiberLocation)
        {
            await conn.ExecuteAsync(new CommandDefinition(insAction, new
            {
                RoleId = roleId,
                ResourceId = 89902,
                ReadTt = role.CanAccessFiber ? 1 : 0,
                InsertTt = role.CanAccessFiber ? 1 : 0,
                ExecuteTt = role.CanEditFiberLocation ? 1 : 0,
                Approval = role.CanChangeRecordStatus ? 1 : 0,
                UpdateTt = role.CanEditSavedFiberLocation ? 1 : 0,
                DeleteTt = role.CanDeleteAnyInScope ? 1 : 0,
                ScopeType = scopeType
            }, transaction: tx, cancellationToken: ct));
        }

        // ROTA_DEBUG_TABS (89903)
        if (role.ShowDebugTabs)
        {
            await conn.ExecuteAsync(new CommandDefinition(insAction, new
            {
                RoleId = roleId,
                ResourceId = 89903,
                ReadTt = 1,
                InsertTt = 0,
                ExecuteTt = 0,
                Approval = 0,
                UpdateTt = 0,
                DeleteTt = 0,
                ScopeType = scopeType
            }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
    }

    public async Task UpsertUserRoleScopeAsync(UserRoleScopeDto scope, CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        var userId = scope.UserId;
        if (userId <= 0 && !string.IsNullOrWhiteSpace(scope.Username))
        {
            var found = await conn.QueryFirstOrDefaultAsync<long?>(new CommandDefinition(
                "SELECT ID FROM GISMASTER.USER_DEFINITIONS WHERE UPPER(TRIM(IDENTITY)) = UPPER(TRIM(:Identity)) FETCH FIRST 1 ROWS ONLY",
                new { Identity = scope.Username }, cancellationToken: ct));
            if (!found.HasValue)
                throw new InvalidOperationException($"Sicil '{scope.Username}' GISMASTER.USER_DEFINITIONS tablosunda bulunamadı.");
            userId = found.Value;
        }

        var scopeType = scope.ScopeType is 1 or 2 or 3 or 4 or 5 ? scope.ScopeType : 4;
        var subId = scopeType == 4 ? 0 : scope.OrgUnitId;

        const string mergeSql = """
            MERGE INTO WEB_REPORT.TTUSERROLE t
            USING (SELECT :UserId AS USERID, :RoleId AS ROLEID, :SubId AS SUBID, :ScopeType AS SCOPETYPE FROM DUAL) s
            ON (t.USERID = s.USERID AND t.ROLEID = s.ROLEID)
            WHEN MATCHED THEN UPDATE SET t.SUBID = s.SUBID, t.SCOPETYPE = s.SCOPETYPE
            WHEN NOT MATCHED THEN INSERT (USERID, ROLEID, SUBID, SCOPETYPE) VALUES (s.USERID, s.ROLEID, s.SUBID, s.SCOPETYPE)
            """;
        await conn.ExecuteAsync(new CommandDefinition(mergeSql, new
        {
            UserId = userId,
            RoleId = scope.RoleId,
            SubId = subId,
            ScopeType = scopeType
        }, cancellationToken: ct));
    }

    public async Task DeleteUserRoleScopeAsync(long id, CancellationToken ct = default)
    {
        // Composite ID encoded by GetAdminSnapshotAsync as (USERID * 1_000_000 + ROLEID)
        var userId = id / 1_000_000L;
        var roleId = id % 1_000_000L;
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(
            "DELETE FROM WEB_REPORT.TTUSERROLE WHERE USERID = :UserId AND ROLEID = :RoleId",
            new { UserId = userId, RoleId = roleId }, cancellationToken: ct));
    }

    public async Task<List<UserConfigDto>> SearchCorporateUsersAsync(string query, CancellationToken ct = default)
    {
        var q = (query ?? string.Empty).Trim();
        if (q.Length < 2) return [];

        var pattern = $"%{q.ToUpperInvariant()}%";
        await using var conn = CreateConnection();
        const string sql = """
            SELECT
                u.ID AS UserId,
                TRIM(u.IDENTITY) AS Username,
                CASE WHEN NVL(u.ACC_STATE, 0) = 0 THEN 1 ELSE 0 END AS IsActive,
                TRIM(u.NAME || ' ' || u.SURNAME) AS DisplayName,
                0 AS ShowDebugTabs
            FROM GISMASTER.USER_DEFINITIONS u
            WHERE UPPER(TRIM(u.IDENTITY)) LIKE :P1
               OR UPPER(TRIM(u.NAME || ' ' || u.SURNAME)) LIKE :P2
            ORDER BY u.IDENTITY ASC
            FETCH FIRST 25 ROWS ONLY
            """;
        return (await conn.QueryAsync<UserConfigDto>(new CommandDefinition(
            sql, new { P1 = pattern, P2 = pattern }, cancellationToken: ct))).ToList();
    }

    public async Task UpsertUserConfigAsync(UserConfigDto userCfg, CancellationToken ct = default)
    {
        const string sql = """
            MERGE INTO USER_CONFIG t
            USING (SELECT :Username AS USERNAME FROM DUAL) s
            ON (UPPER(t.USERNAME) = UPPER(s.USERNAME))
            WHEN MATCHED THEN
                UPDATE SET IS_ACTIVE = :IsActive,
                           DISPLAY_NAME = :DisplayName,
                           SHOW_DEBUG_TABS = :ShowDebugTabs,
                           NOTES = :Notes,
                           UPDATED_AT = SYSTIMESTAMP
            WHEN NOT MATCHED THEN
                INSERT (USERNAME, IS_ACTIVE, DISPLAY_NAME, SHOW_DEBUG_TABS, NOTES)
                VALUES (:Username, :IsActive, :DisplayName, :ShowDebugTabs, :Notes)
            """;
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            userCfg.Username,
            IsActive = userCfg.IsActive ? 1 : 0,
            userCfg.DisplayName,
            ShowDebugTabs = userCfg.ShowDebugTabs ? 1 : 0,
            userCfg.Notes
        }, cancellationToken: ct));
    }

    public async Task<(bool Allowed, string? Reason)> IsUserAllowedToLoginAsync(
        string username,
        bool requireRegisteredUser,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(username))
            return (false, "Geçersiz kullanıcı adı.");

        await using var conn = CreateConnection();

        // Primary: Centralized Corporate RBAC check via PKG_FIELD_TRACK.CHECK_USER_ACCESS
        // Enforces GISMASTER.USER_DEFINITIONS (ACC_STATE = 0) + active WEB_REPORT.TTUSERROLE (APPLICATIONID = 89999)
        var corp = await CheckUserAccessViaPackageAsync(conn, username.Trim(), ct);
        if (corp is not null)
        {
            return (corp.IsAllowed, corp.DenyReason);
        }

        // Legacy Fallback (only if Migration 28 has not been deployed yet)
        try
        {
            var isActive = await conn.QueryFirstOrDefaultAsync<int?>(new CommandDefinition(
                "SELECT IS_ACTIVE FROM USER_CONFIG WHERE UPPER(USERNAME) = UPPER(:Username)",
                new { Username = username }, cancellationToken: ct));

            if (isActive.HasValue && isActive.Value == 0)
            {
                return (false, "ROTA hesabınız pasif durumdadır. Yönetici ile iletişime geçin.");
            }
        }
        catch (OracleException ex) when (ex.Number is 942 or 904)
        {
            // Column/table not migrated yet -> continue to role scope check
        }

        if (requireRegisteredUser)
        {
            var activeRoleCount = await conn.ExecuteScalarAsync<int>(new CommandDefinition(
                "SELECT COUNT(*) FROM USER_ROLE_SCOPE WHERE UPPER(USERNAME) = UPPER(:Username) AND IS_ACTIVE = 1",
                new { Username = username }, cancellationToken: ct));

            if (activeRoleCount == 0)
            {
                return (false, "Bu sicil için ROTA uygulama erişim yetkisi tanımlı değil. Yönetici ile iletişime geçin.");
            }
        }

        return (true, null);
    }

    public async Task UpsertTaskTypeAsync(TaskTypeDto taskType, CancellationToken ct = default)
    {
        const string sql = """
            MERGE INTO TASK_TYPE t
            USING (SELECT :Id AS ID FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN
                UPDATE SET CODE = :Code, NAME = :Name, COLOR_HEX = :ColorHex, ICON_CODE = :IconCode, SORT_ORDER = :SortOrder, IS_ACTIVE = 1
            WHEN NOT MATCHED THEN
                INSERT (ID, CODE, NAME, COLOR_HEX, ICON_CODE, SORT_ORDER, IS_ACTIVE)
                VALUES (:Id, :Code, :Name, :ColorHex, :IconCode, :SortOrder, 1)
            """;
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            taskType.Id, taskType.Code, taskType.Name,
            ColorHex = string.IsNullOrWhiteSpace(taskType.ColorHex) ? "#0284C7" : taskType.ColorHex,
            IconCode = string.IsNullOrWhiteSpace(taskType.IconCode) ? "INFO_CIRCLE" : taskType.IconCode,
            taskType.SortOrder
        }, cancellationToken: ct));
    }

    public async Task UpsertTaskWithFieldsAsync(TaskDefinitionDto task, CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        const string mergeTask = """
            MERGE INTO TASK_DEFINITION t
            USING (SELECT :Id AS ID FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN
                UPDATE SET TASK_TYPE_ID = :TaskTypeId, CODE = :Code, NAME = :Name, DESCRIPTION = :Description,
                           MIN_PHOTO_COUNT = :MinPhotoCount, SHOW_AMOUNT_COST = :ShowAmountCost,
                           SORT_ORDER = :SortOrder, IS_ACTIVE = 1
            WHEN NOT MATCHED THEN
                INSERT (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST, SORT_ORDER, IS_ACTIVE)
                VALUES (:Id, :TaskTypeId, :Code, :Name, :Description, :MinPhotoCount, :ShowAmountCost, :SortOrder, 1)
            """;
        await conn.ExecuteAsync(new CommandDefinition(mergeTask, new
        {
            task.Id, task.TaskTypeId, task.Code, task.Name, task.Description,
            task.MinPhotoCount,
            ShowAmountCost = task.ShowAmountCost ? 1 : 0,
            task.SortOrder
        }, transaction: tx, cancellationToken: ct));

        try
        {
            await conn.ExecuteAsync(new CommandDefinition(
                "UPDATE TASK_DEFINITION SET ALLOW_PHOTO_ANNOTATION = :AllowPhoto WHERE ID = :Id",
                new { AllowPhoto = task.CanDrawOnPhoto ? 1 : 0, task.Id },
                transaction: tx,
                cancellationToken: ct));
        }
        catch (OracleException ex) when (ex.Number == 904) { /* Migration 33 not yet applied */ }

        try
        {
            await conn.ExecuteAsync(new CommandDefinition(
                "UPDATE TASK_DEFINITION SET ALLOW_GEOM_POINT = :Pt, ALLOW_GEOM_LINESTRING = :Ln, ALLOW_GEOM_POLYGON = :Pg WHERE ID = :Id",
                new
                {
                    Pt = task.AllowGeomPoint ? 1 : 0,
                    Ln = task.AllowGeomLineString ? 1 : 0,
                    Pg = task.AllowGeomPolygon ? 1 : 0,
                    task.Id
                },
                transaction: tx,
                cancellationToken: ct));
        }
        catch (OracleException ex) when (ex.Number == 904) { /* Migration 34 not yet applied */ }

        try
        {
            await conn.ExecuteAsync(new CommandDefinition(
                "UPDATE TASK_DEFINITION SET ALLOW_MULTI_GEOMETRY = :Multi WHERE ID = :Id",
                new
                {
                    Multi = task.AllowMultiGeometry ? 1 : 0,
                    task.Id
                },
                transaction: tx,
                cancellationToken: ct));
        }
        catch (OracleException ex) when (ex.Number == 904) { /* Migration 36 not yet applied */ }

        // Soft-deactivate fields removed from this task, then upsert parent fields first, then conditional children
        var keepIds = task.Fields.Select(f => f.Id).Where(id => id > 0).ToList();
        await conn.ExecuteAsync(new CommandDefinition(
            "UPDATE TASK_FIELD SET IS_ACTIVE = 0 WHERE TASK_ID = :TaskId",
            new { TaskId = task.Id }, transaction: tx, cancellationToken: ct));

        const string mergeField = """
            MERGE INTO TASK_FIELD t
            USING (SELECT :Id AS ID FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN
                UPDATE SET TASK_ID = :TaskId, CODE = :Code, LABEL = :Label, FIELD_TYPE = :FieldType,
                           SORT_ORDER = :SortOrder, IS_REQUIRED = :IsRequired, PLACEHOLDER = :Placeholder,
                           DEFAULT_VALUE = :DefaultValue, UNIT_LABEL = :UnitLabel, DROPDOWN_ROOT_ID = :DropdownRootId,
                           OPTIONS_JSON = :OptionsJson, PARENT_FIELD_ID = :ParentFieldId,
                           VISIBLE_WHEN_VALUE = :VisibleWhenValue, MIN_VALUE = :MinValue, MAX_VALUE = :MaxValue,
                           IS_ACTIVE = 1
            WHEN NOT MATCHED THEN
                INSERT (ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, PLACEHOLDER,
                        DEFAULT_VALUE, UNIT_LABEL, DROPDOWN_ROOT_ID, OPTIONS_JSON, PARENT_FIELD_ID,
                        VISIBLE_WHEN_VALUE, MIN_VALUE, MAX_VALUE, IS_ACTIVE)
                VALUES (:Id, :TaskId, :Code, :Label, :FieldType, :SortOrder, :IsRequired, :Placeholder,
                        :DefaultValue, :UnitLabel, :DropdownRootId, :OptionsJson, :ParentFieldId,
                        :VisibleWhenValue, :MinValue, :MaxValue, 1)
            """;

        // Parents first so self-FK FK_SIZ_TFIELD_PARENT never fails
        var orderedFields = task.Fields.OrderBy(f => f.ParentFieldId.HasValue ? 1 : 0).ThenBy(f => f.SortOrder).ToList();
        foreach (var f in orderedFields)
        {
            await conn.ExecuteAsync(new CommandDefinition(mergeField, new
            {
                f.Id, TaskId = task.Id, f.Code, f.Label, f.FieldType, f.SortOrder,
                IsRequired = f.IsRequired ? 1 : 0,
                f.Placeholder, f.DefaultValue, f.UnitLabel, f.DropdownRootId,
                f.OptionsJson, f.ParentFieldId, f.VisibleWhenValue, f.MinValue, f.MaxValue
            }, transaction: tx, cancellationToken: ct));
        }

        // Auto-register/sync task into WEB_REPORT.TTRESOURCE (RESOURCETYPEID = 2) so corporate RBAC can assign it
        var resId = 89910 + (task.Id % 1000);
        await conn.ExecuteAsync(new CommandDefinition("""
            MERGE INTO WEB_REPORT.TTRESOURCE t
            USING (SELECT :Code AS NAME_IN_APP, 2 AS RESOURCETYPEID FROM DUAL) s
            ON (UPPER(t.NAME_IN_APP) = UPPER(s.NAME_IN_APP) AND t.RESOURCETYPEID = s.RESOURCETYPEID)
            WHEN MATCHED THEN
                UPDATE SET t.NAME = :Name, t.DESCRIPTION = SUBSTR('ROTA Görev: ' || :Code, 1, 100)
            WHEN NOT MATCHED THEN
                INSERT (ID, NAME, DESCRIPTION, RESOURCETYPEID, RESOURCEORDER, NAME_IN_APP)
                VALUES (:ResId, :Name, SUBSTR('ROTA Görev: ' || :Code, 1, 100), 2, :SortOrder, :Code)
            """, new { ResId = resId, task.Code, task.Name, task.SortOrder }, transaction: tx, cancellationToken: ct));

        await tx.CommitAsync(ct);
    }

    public async Task ReplaceTaskRoleAccessForRoleAsync(long roleId, List<TaskRoleAccessDto> entries, CancellationToken ct = default)
    {
        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        // Remove existing task-level (RESOURCETYPEID = 2) actions for this role under APPLICATIONID = 89999
        await conn.ExecuteAsync(new CommandDefinition("""
            DELETE FROM WEB_REPORT.TTRESOURCEACTION
            WHERE ROLEID = :RoleId
              AND APPLICATIONID = 89999
              AND RESOURCEID IN (SELECT ID FROM WEB_REPORT.TTRESOURCE WHERE RESOURCETYPEID = 2)
            """, new { RoleId = roleId }, transaction: tx, cancellationToken: ct));

        var roleScopeType = await conn.QueryFirstOrDefaultAsync<int?>(new CommandDefinition(
            "SELECT MAX(SCOPETYPE) FROM WEB_REPORT.TTRESOURCEACTION WHERE ROLEID = :RoleId AND APPLICATIONID = 89999",
            new { RoleId = roleId }, transaction: tx, cancellationToken: ct)) ?? 4;

        foreach (var e in entries)
        {
            if (!e.CanCreate && !e.CanView && !e.CanEditLocation) continue;

            var taskRow = await conn.QueryFirstOrDefaultAsync<(string Code, string Name)?>(new CommandDefinition(
                "SELECT CODE AS Code, NAME AS Name FROM TASK_DEFINITION WHERE ID = :TaskId",
                new { e.TaskId }, transaction: tx, cancellationToken: ct));
            if (taskRow is null) continue;

            var resourceId = await conn.QueryFirstOrDefaultAsync<long?>(new CommandDefinition(
                "SELECT ID FROM WEB_REPORT.TTRESOURCE WHERE UPPER(NAME_IN_APP) = UPPER(:Code) AND RESOURCETYPEID = 2 FETCH FIRST 1 ROWS ONLY",
                new { taskRow.Value.Code }, transaction: tx, cancellationToken: ct));

            if (!resourceId.HasValue)
            {
                resourceId = 89910 + (e.TaskId % 1000);
                await conn.ExecuteAsync(new CommandDefinition("""
                    INSERT INTO WEB_REPORT.TTRESOURCE (ID, NAME, DESCRIPTION, RESOURCETYPEID, RESOURCEORDER, NAME_IN_APP)
                    VALUES (:Id, :Name, SUBSTR('ROTA Görev: ' || :Code, 1, 100), 2, 100, :Code)
                    """, new { Id = resourceId.Value, taskRow.Value.Name, taskRow.Value.Code }, transaction: tx, cancellationToken: ct));
            }

            await conn.ExecuteAsync(new CommandDefinition("""
                INSERT INTO WEB_REPORT.TTRESOURCEACTION
                    (ROLEID, RESOURCEID, READTT, INSERTT, EXECUTETT, EXPORT, APPROVAL, PRM1, PRM2, PRM3, UPDATETT, DELETETT, SCOPETYPE, APPLICATIONID)
                VALUES
                    (:RoleId, :ResourceId, :ReadTt, :InsertTt, :ExecuteTt, 0, 0, 0, 0, 0, 0, 0, :ScopeType, 89999)
                """, new
            {
                RoleId = roleId,
                ResourceId = resourceId.Value,
                ReadTt = e.CanView ? 1 : 0,
                InsertTt = e.CanCreate ? 1 : 0,
                ExecuteTt = e.CanEditLocation ? 1 : 0,
                ScopeType = roleScopeType
            }, transaction: tx, cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
    }

    public async Task UpsertDropdownItemAsync(DropdownItemDto item, CancellationToken ct = default)
    {
        const string sql = """
            MERGE INTO DROPDOWN_ITEM t
            USING (SELECT :Id AS ID FROM DUAL) s
            ON (t.ID = s.ID)
            WHEN MATCHED THEN
                UPDATE SET PARENT_ID = :ParentId, LEVEL_NO = :LevelNo, CODE = :Code, NAME = :Name,
                           DESCRIPTION = :Description, SORT_ORDER = :SortOrder, IS_ACTIVE = :IsActive,
                           DEFAULT_UNIT_COST = :DefaultUnitCost, CURRENCY_CODE = :CurrencyCode
            WHEN NOT MATCHED THEN
                INSERT (ID, PARENT_ID, LEVEL_NO, CODE, NAME, DESCRIPTION, SORT_ORDER, IS_ACTIVE, DEFAULT_UNIT_COST, CURRENCY_CODE)
                VALUES (:Id, :ParentId, :LevelNo, :Code, :Name, :Description, :SortOrder, :IsActive, :DefaultUnitCost, :CurrencyCode)
            """;
        await using var conn = CreateConnection();
        await conn.ExecuteAsync(new CommandDefinition(sql, new
        {
            item.Id, item.ParentId, item.LevelNo, item.Code, item.Name, item.Description,
            item.SortOrder, IsActive = item.IsActive ? 1 : 0, item.DefaultUnitCost,
            CurrencyCode = string.IsNullOrWhiteSpace(item.CurrencyCode) ? "USD" : item.CurrencyCode
        }, cancellationToken: ct));
    }

    public async Task<List<RecordPhotoMetaDto>> GetRecordPhotosAsync(string recordGuid, CancellationToken ct = default)
    {
        const string sql = """
            SELECT PHOTO_GUID       AS PhotoGuid,
                   RECORD_GUID      AS RecordGuid,
                   SEQUENCE_NO      AS SequenceNo,
                   FILE_NAME        AS FileName,
                   FILE_SIZE_BYTES  AS FileSizeBytes,
                   MIME_TYPE        AS MimeType,
                   UPLOAD_STATUS    AS UploadStatus,
                   REMOTE_FILE_URL  AS RemoteFileUrl,
                   FILE_SHA256      AS FileSha256,
                   CAPTURED_AT      AS CapturedAt
            FROM FIELD_PHOTO
            WHERE RECORD_GUID = :RecordGuid
            ORDER BY SEQUENCE_NO ASC
            """;

        await using var conn = CreateConnection();
        var rows = await conn.QueryAsync<RecordPhotoMetaDto>(
            new CommandDefinition(sql, new { RecordGuid = recordGuid }, cancellationToken: ct));
        return rows.ToList();
    }

    public async Task<RecordPhotoMetaDto?> GetPhotoByGuidAsync(string photoGuid, CancellationToken ct = default)
    {
        const string sql = """
            SELECT PHOTO_GUID       AS PhotoGuid,
                   RECORD_GUID      AS RecordGuid,
                   SEQUENCE_NO      AS SequenceNo,
                   FILE_NAME        AS FileName,
                   FILE_SIZE_BYTES  AS FileSizeBytes,
                   MIME_TYPE        AS MimeType,
                   UPLOAD_STATUS    AS UploadStatus,
                   REMOTE_FILE_URL  AS RemoteFileUrl,
                   FILE_SHA256      AS FileSha256,
                   CAPTURED_AT      AS CapturedAt
            FROM FIELD_PHOTO
            WHERE PHOTO_GUID = :PhotoGuid
            """;

        await using var conn = CreateConnection();
        return await conn.QueryFirstOrDefaultAsync<RecordPhotoMetaDto>(
            new CommandDefinition(sql, new { PhotoGuid = photoGuid }, cancellationToken: ct));
    }
}
