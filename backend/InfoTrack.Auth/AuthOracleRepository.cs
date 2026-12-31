using System.Data;
using Dapper;
using Oracle.ManagedDataAccess.Client;
using Oracle.ManagedDataAccess.Types;

namespace InfoTrack.Auth;

public sealed record AuthAccessProfile(
    bool IsAllowed,
    string? DenyReason,
    string Username,
    string DisplayName,
    string RoleCode,
    string RoleName,
    long OrgUnitId,
    string OrgUnitScopeType,
    string OrgUnitName);

public sealed record AuthPolicyConfig(
    int AccessTokenMinutes,
    int RefreshTokenHours,
    bool RequireRegisteredUser);

/// <summary>
/// Minimal Oracle data access layer for InfoTrack.Auth ONLY.
/// Calls ROTA.PKG_FIELD_TRACK.CHECK_USER_ACCESS, reads token lifetimes from APP_CONFIG,
/// and writes authentication audit events to SYSTEM_LOG.
/// </summary>
public sealed class AuthOracleRepository
{
    private readonly string? _connectionString;
    private readonly string? _schemaName;
    private readonly bool _useInMemory;
    private readonly ILogger<AuthOracleRepository> _logger;

    public AuthOracleRepository(IConfiguration configuration, ILogger<AuthOracleRepository> logger)
    {
        _logger = logger;
        _useInMemory = configuration.GetValue("Database:UseInMemoryFallback", false);
        _connectionString = configuration["Database:OracleConnectionString"];
        var rawSchema = configuration["Database:SchemaName"]?.Trim();
        if (!string.IsNullOrWhiteSpace(rawSchema) &&
            System.Text.RegularExpressions.Regex.IsMatch(rawSchema, @"^[A-Za-z][A-Za-z0-9_$#]{0,127}$"))
        {
            _schemaName = rawSchema.ToUpperInvariant();
        }
    }

    private OracleConnection CreateConnection()
    {
        if (string.IsNullOrWhiteSpace(_connectionString))
            throw new InvalidOperationException("Database:OracleConnectionString is not configured.");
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

    public async Task<AuthAccessProfile> CheckUserAccessAsync(string username, CancellationToken ct = default)
    {
        var cleanUser = (username ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(cleanUser))
        {
            return new AuthAccessProfile(false, "Geçersiz sicil numarası.", "", "", "NONE", "Yetkisiz", 0, "NONE", "Tanımsız");
        }

        if (_useInMemory || string.IsNullOrWhiteSpace(_connectionString))
        {
            return new AuthAccessProfile(true, null, cleanUser, cleanUser, "ROTA_ADMIN", "ROTA_ADMIN", 0, "GENEL", "Türkiye (Genel)");
        }

        await using var conn = CreateConnection();
        await conn.OpenAsync(ct);

        await using var cmd = conn.CreateCommand();
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.CommandText = "PKG_FIELD_TRACK.CHECK_USER_ACCESS";
        cmd.BindByName = true;
        cmd.Parameters.Add("p_username", OracleDbType.Varchar2, cleanUser, ParameterDirection.Input);
        var pAllowed = cmd.Parameters.Add("o_is_allowed", OracleDbType.Int32, ParameterDirection.Output);
        var pDeny = cmd.Parameters.Add("o_deny_reason", OracleDbType.Varchar2, 500, null, ParameterDirection.Output);
        cmd.Parameters.Add("o_user_id", OracleDbType.Int64, ParameterDirection.Output);
        var pDisp = cmd.Parameters.Add("o_display_name", OracleDbType.Varchar2, 200, null, ParameterDirection.Output);
        cmd.Parameters.Add("o_role_id", OracleDbType.Int64, ParameterDirection.Output);
        var pRoleCode = cmd.Parameters.Add("o_role_code", OracleDbType.Varchar2, 100, null, ParameterDirection.Output);
        var pRoleName = cmd.Parameters.Add("o_role_name", OracleDbType.Varchar2, 200, null, ParameterDirection.Output);
        cmd.Parameters.Add("o_scope_type", OracleDbType.Int32, ParameterDirection.Output);
        var pScopeTypeName = cmd.Parameters.Add("o_scope_type_name", OracleDbType.Varchar2, 32, null, ParameterDirection.Output);
        var pSubId = cmd.Parameters.Add("o_sub_id", OracleDbType.Int64, ParameterDirection.Output);
        var pScopeName = cmd.Parameters.Add("o_scope_name", OracleDbType.Varchar2, 200, null, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_view_all", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_delete_any", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_change_status", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_access_fiber", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_show_debug_tabs", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_edit_location", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_edit_fiber_loc", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_edit_saved_loc", OracleDbType.Int32, ParameterDirection.Output);
        cmd.Parameters.Add("o_can_edit_saved_floc", OracleDbType.Int32, ParameterDirection.Output);

        await cmd.ExecuteNonQueryAsync(ct);

        static int OutInt(OracleParameter p) => p.Value is OracleDecimal od && !od.IsNull ? od.ToInt32() : 0;
        static long OutLong(OracleParameter p) => p.Value is OracleDecimal od && !od.IsNull ? od.ToInt64() : 0;
        static string? OutStr(OracleParameter p) => p.Value is OracleString os && !os.IsNull ? os.Value : null;

        return new AuthAccessProfile(
            IsAllowed: OutInt(pAllowed) == 1,
            DenyReason: OutStr(pDeny),
            Username: cleanUser,
            DisplayName: OutStr(pDisp) ?? cleanUser,
            RoleCode: OutStr(pRoleCode) ?? "NONE",
            RoleName: OutStr(pRoleName) ?? "Yetkisiz",
            OrgUnitId: OutLong(pSubId),
            OrgUnitScopeType: OutStr(pScopeTypeName) ?? "GENEL",
            OrgUnitName: OutStr(pScopeName) ?? "Türkiye (Genel)");
    }

    public async Task<AuthPolicyConfig> ResolveAuthPolicyAsync(IConfiguration cfg, CancellationToken ct = default)
    {
        var fallbackAccess = cfg.GetValue("Auth:OpenIddict:AccessTokenMinutes", 30);
        var fallbackRefresh = cfg.GetValue("Auth:OpenIddict:RefreshTokenHours", cfg.GetValue("Auth:SessionValidityHours", 16));
        var fallbackRequireReg = cfg.GetValue("Auth:RequireRegisteredUser", true);

        if (_useInMemory || string.IsNullOrWhiteSpace(_connectionString))
        {
            return new AuthPolicyConfig(Math.Clamp(fallbackAccess, 5, 240), Math.Clamp(fallbackRefresh, 1, 168), fallbackRequireReg);
        }

        try
        {
            await using var conn = CreateConnection();
            var rows = await conn.QueryAsync<(string Key, string Val)>(new CommandDefinition(
                "SELECT CONFIG_KEY AS Key, CONFIG_VALUE AS Val FROM APP_CONFIG WHERE CONFIG_KEY IN ('AUTH_ACCESS_TOKEN_MINUTES', 'AUTH_REFRESH_TOKEN_HOURS', 'AUTH_REQUIRE_REGISTERED_USER')",
                cancellationToken: ct));

            var map = rows.ToDictionary(r => r.Key, r => r.Val, StringComparer.OrdinalIgnoreCase);
            var accessMins = map.TryGetValue("AUTH_ACCESS_TOKEN_MINUTES", out var aStr) && int.TryParse(aStr, out var aVal) ? aVal : fallbackAccess;
            var refreshHrs = map.TryGetValue("AUTH_REFRESH_TOKEN_HOURS", out var rStr) && int.TryParse(rStr, out var rVal) ? rVal : fallbackRefresh;
            var reqReg = map.TryGetValue("AUTH_REQUIRE_REGISTERED_USER", out var rqStr)
                ? string.Equals(rqStr.Trim(), "true", StringComparison.OrdinalIgnoreCase) || rqStr.Trim() == "1"
                : fallbackRequireReg;

            return new AuthPolicyConfig(Math.Clamp(accessMins, 5, 240), Math.Clamp(refreshHrs, 1, 168), reqReg);
        }
        catch
        {
            return new AuthPolicyConfig(Math.Clamp(fallbackAccess, 5, 240), Math.Clamp(fallbackRefresh, 1, 168), fallbackRequireReg);
        }
    }

    public async Task WriteAuditLogAsync(
        string level,
        string category,
        string eventName,
        string message,
        string username,
        string deviceId,
        string httpPath,
        int statusCode,
        string? payloadJson = null,
        CancellationToken ct = default)
    {
        if (_useInMemory || string.IsNullOrWhiteSpace(_connectionString)) return;
        try
        {
            await using var conn = CreateConnection();
            const string sql = """
                INSERT INTO SYSTEM_LOG (
                    LOG_GUID, SOURCE, LAYER, LOG_LEVEL, CATEGORY, EVENT_NAME,
                    MESSAGE, PAYLOAD_JSON, USERNAME, DEVICE_ID, HTTP_METHOD, HTTP_PATH,
                    HTTP_STATUS_CODE, OCCURRED_AT, RECEIVED_AT
                ) VALUES (
                    :LogGuid, 'API', 'API', :LogLevel, :Category, :EventName,
                    :Message, :PayloadJson, :Username, :DeviceId, 'POST', :HttpPath,
                    :HttpStatusCode, SYSTIMESTAMP, SYSTIMESTAMP
                )
                """;
            await conn.ExecuteAsync(new CommandDefinition(sql, new
            {
                LogGuid = Guid.NewGuid().ToString("D"),
                LogLevel = level,
                Category = category,
                EventName = eventName,
                Message = message.Length > 2000 ? message[..2000] : message,
                PayloadJson = payloadJson,
                Username = string.IsNullOrWhiteSpace(username) ? "ANONYMOUS" : username,
                DeviceId = deviceId,
                HttpPath = httpPath,
                HttpStatusCode = statusCode
            }, cancellationToken: ct));
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "[AUTH_AUDIT_FALLBACK] Could not persist {EventName} for {User}", eventName, username);
        }
    }
}
