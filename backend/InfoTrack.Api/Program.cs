using System.Diagnostics;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using InfoTrack.Api.Models;
using InfoTrack.Api.Repositories;
using InfoTrack.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();
builder.Services.AddRequestDecompression();
builder.Services.AddCors(opt => opt.AddDefaultPolicy(p => p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

// Repository selection: In-Memory fallback for easy local testing, or real Oracle DB
var useInMemory = builder.Configuration.GetValue("Database:UseInMemoryFallback", true);
if (useInMemory)
{
    builder.Services.AddSingleton<IFieldRepository, InMemoryFieldRepository>();
}
else
{
    builder.Services.AddScoped<IFieldRepository, OracleFieldRepository>();
}

builder.Services.AddScoped<ILdapAuthService, LdapAuthService>();
builder.Services.AddScoped<ISmsSender, LoggingSmsSender>();
builder.Services.AddScoped<AuthWorkflowService>();
builder.Services.AddSingleton<ApiLogBackgroundQueue>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ApiLogBackgroundQueue>());

// JWT Auth (16-hour token validity; enforced only when Auth:Enabled = true)
var jwtKey = builder.Configuration["Auth:JwtSigningKey"] ?? "CHANGE_THIS_TO_A_SECURE_32_BYTE_MINIMUM_SECRET_KEY_FOR_PROD!";
var jwtIssuer = builder.Configuration["Auth:JwtIssuer"] ?? "InfoTrack.Api";
var jwtAudience = builder.Configuration["Auth:JwtAudience"] ?? "InfoTrack.Android";

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtIssuer,
            ValidAudience = jwtAudience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
            ClockSkew = TimeSpan.FromMinutes(2)
        };
    });
builder.Services.AddAuthorization();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors();
app.UseRequestDecompression();
app.UseAuthentication();

// Asynchronous Backend API Request & Unhandled Exception Logging into IT_SYSTEM_LOG
app.Use(async (context, next) =>
{
    var sw = Stopwatch.StartNew();
    var correlationId = context.TraceIdentifier;
    Exception? unhandled = null;

    try
    {
        await next();
    }
    catch (Exception ex)
    {
        unhandled = ex;
        context.Response.StatusCode = StatusCodes.Status500InternalServerError;
        throw;
    }
    finally
    {
        sw.Stop();
        var path = context.Request.Path.Value ?? "/";
        var statusCode = context.Response.StatusCode;
        var skipSelfLog = path.StartsWith("/health", StringComparison.OrdinalIgnoreCase)
            || (path.StartsWith("/api/v1/telemetry", StringComparison.OrdinalIgnoreCase) && statusCode < 400);

        if (!skipSelfLog)
        {
            var queue = context.RequestServices.GetRequiredService<ApiLogBackgroundQueue>();
            var level = unhandled != null || statusCode >= 500
                ? "ERROR"
                : statusCode >= 400 ? "WARN" : "INFO";

            var reqAppVersion = context.Request.Headers["X-App-Version"].FirstOrDefault();
            var reqDeviceId = context.Request.Headers["X-Device-Id"].FirstOrDefault();
            var reqOsVersion = context.Request.Headers["X-Os-Version"].FirstOrDefault();

            queue.Enqueue(new SystemLogItemDto
            {
                LogGuid = Guid.NewGuid().ToString("D"),
                Source = "API",
                Layer = "API",
                LogLevel = level,
                Category = unhandled != null ? "API_EXCEPTION" : "API_REQUEST",
                EventName = $"{context.Request.Method} {path}",
                Message = unhandled?.Message ?? $"HTTP {statusCode} in {sw.ElapsedMilliseconds}ms",
                StackTrace = unhandled?.ToString(),
                PayloadJson = JsonSerializer.Serialize(new
                {
                    remoteIp = context.Connection.RemoteIpAddress?.ToString(),
                    query = context.Request.QueryString.Value,
                    userAgent = context.Request.Headers.UserAgent.ToString()
                }),
                Username = context.User.Identity?.Name ?? "TEST_USER",
                DeviceId = reqDeviceId,
                AppVersion = string.IsNullOrWhiteSpace(reqAppVersion) ? "API-1.0.0" : reqAppVersion,
                OsVersion = reqOsVersion,
                CorrelationId = correlationId,
                HttpMethod = context.Request.Method,
                HttpPath = path,
                HttpStatusCode = statusCode,
                DurationMs = sw.ElapsedMilliseconds,
                OccurredAt = DateTimeOffset.UtcNow
            });
        }
    }
});

// Conditional Auth Middleware:
// When Auth:Enabled = false (first test version), injects a TEST_USER identity so all endpoints work seamlessly.
// When Auth:Enabled = true, requires a valid 16-hour JWT issued via LDAP + SMS verification.
app.Use(async (context, next) =>
{
    var authEnabled = app.Configuration.GetValue("Auth:Enabled", false);
    var path = context.Request.Path.Value ?? string.Empty;

    var isPublicEndpoint = path.StartsWith("/api/v1/auth", StringComparison.OrdinalIgnoreCase)
                        || path.StartsWith("/health", StringComparison.OrdinalIgnoreCase)
                        || path.StartsWith("/openapi", StringComparison.OrdinalIgnoreCase)
                        || path.StartsWith("/admin", StringComparison.OrdinalIgnoreCase)
                        || path == "/";

    if (!authEnabled)
    {
        if (context.User.Identity?.IsAuthenticated != true)
        {
            var testUserHeader = context.Request.Headers["X-Test-Username"].FirstOrDefault();
            var effectiveTestUser = !string.IsNullOrWhiteSpace(testUserHeader)
                ? testUserHeader.Trim()
                : "TEST_USER";
            var claims = new[] { new Claim(ClaimTypes.Name, effectiveTestUser) };
            context.User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestBypass"));
        }
        await next();
        return;
    }

    if (!isPublicEndpoint && context.User.Identity?.IsAuthenticated != true)
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        await context.Response.WriteAsJsonAsync(new { error = "Authentication required. Complete LDAP + SMS verification." });
        return;
    }

    await next();
});

app.UseAuthorization();
app.UseDefaultFiles();
app.UseStaticFiles();

// Health check
app.MapGet("/health", () => Results.Ok(new
{
    status = "healthy",
    mode = useInMemory ? "in-memory-test" : "oracle",
    authEnabled = app.Configuration.GetValue("Auth:Enabled", false),
    utc = DateTimeOffset.UtcNow
}));

// --- Auth Endpoints ---
var authGroup = app.MapGroup("/api/v1/auth");

authGroup.MapGet("/status", (IConfiguration cfg) =>
{
    var enabled = cfg.GetValue("Auth:Enabled", false);
    var hours = cfg.GetValue("Auth:SessionValidityHours", 16);
    return Results.Ok(new AuthStatusDto
    {
        AuthEnabled = enabled,
        SessionValidityHours = hours,
        Message = enabled ? "LDAP + SMS authentication is active." : "Authentication is disabled for testing."
    });
});

authGroup.MapPost("/login", async (LdapLoginRequestDto req, AuthWorkflowService authSvc, CancellationToken ct) =>
{
    var (ok, resp, err) = await authSvc.StartLdapLoginAsync(req, ct);
    return ok ? Results.Ok(resp) : Results.Unauthorized();
});

authGroup.MapPost("/verify-sms", async (VerifySmsRequestDto req, AuthWorkflowService authSvc, CancellationToken ct) =>
{
    var (ok, resp, err) = await authSvc.VerifySmsOtpAsync(req, ct);
    return ok ? Results.Ok(resp) : Results.BadRequest(new { error = err });
});

// --- Data & Config Bootstrap Endpoints (loaded into Android local DB) ---
var api = app.MapGroup("/api/v1");

api.MapGet("/bootstrap", async (HttpContext http, string? username, IFieldRepository repo, IConfiguration cfg, CancellationToken ct) =>
{
    var effectiveUser = !string.IsNullOrWhiteSpace(username) ? username : (http.User.Identity?.Name ?? "TEST_USER");
    var dropdowns = await repo.GetActiveDropdownItemsAsync(ct);
    var rawConfigs = await repo.GetAppConfigEntriesAsync(ct);
    // Part 7: Single PL/SQL call returns only user-accessible tasks, fields, task types, org scope & debug override
    var (userAccess, taskTypes, tasks, userDebugOverride) = await repo.GetUserBootstrapAsync(effectiveUser, ct);
    var recordStatuses = await repo.GetRecordStatusesAsync(ct);
    var typed = ConfigMapper.ToTypedConfig(rawConfigs, cfg, userDebugOverride);

    return Results.Ok(new BootstrapResponseDto
    {
        ServerTimestampUtc = DateTimeOffset.UtcNow,
        Config = typed,
        RawConfig = rawConfigs,
        DropdownItems = dropdowns,
        TaskTypes = taskTypes,
        Tasks = tasks,
        RecordStatuses = recordStatuses,
        UserAccess = userAccess
    });
});

api.MapGet("/dropdowns", async (IFieldRepository repo, CancellationToken ct) =>
    Results.Ok(await repo.GetActiveDropdownItemsAsync(ct)));

api.MapGet("/config", async (HttpContext http, string? username, IFieldRepository repo, IConfiguration cfg, CancellationToken ct) =>
{
    var effectiveUser = !string.IsNullOrWhiteSpace(username) ? username : (http.User.Identity?.Name ?? "TEST_USER");
    var raw = await repo.GetAppConfigEntriesAsync(ct);
    var userDebugOverride = await repo.GetUserShowDebugTabsAsync(effectiveUser, ct);
    return Results.Ok(new
    {
        config = ConfigMapper.ToTypedConfig(raw, cfg, userDebugOverride),
        entries = raw
    });
});

// --- Field Records & Photo Metadata Endpoints ---
api.MapPost("/records", async (FieldRecordRequestDto req, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(req.RecordGuid))
        return Results.BadRequest(new { error = "RecordGuid is required." });
    if ((req.Level1ItemId ?? 0) <= 0 && (req.TaskId ?? 0) <= 0)
        return Results.BadRequest(new { error = "At least a TaskId or Level 1 dropdown selection is required." });

    var username = http.User.Identity?.Name ?? "TEST_USER";
    try
    {
        var saved = await repo.UpsertFieldRecordAsync(req, username, ct);
        return Results.Ok(saved);
    }
    catch (InvalidOperationException ex)
    {
        return Results.BadRequest(new { error = ex.Message });
    }
});

api.MapPost("/records/batch", async (BatchSyncRequestDto batch, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var username = http.User.Identity?.Name ?? "TEST_USER";
    var syncedGuids = new List<string>();
    var errors = new List<string>();

    foreach (var rec in batch.Records)
    {
        if (string.IsNullOrWhiteSpace(rec.RecordGuid) || ((rec.Level1ItemId ?? 0) <= 0 && (rec.TaskId ?? 0) <= 0))
        {
            errors.Add($"Skipped invalid record '{rec.RecordGuid}': missing RecordGuid or TaskId/Level1ItemId.");
            continue;
        }
        await repo.UpsertFieldRecordAsync(rec, username, ct);
        syncedGuids.Add(rec.RecordGuid);
    }

    return Results.Ok(new BatchSyncResponseDto
    {
        AcceptedCount = syncedGuids.Count,
        SyncedRecordGuids = syncedGuids,
        Errors = errors
    });
});

api.MapGet("/records", async (int? limit, IFieldRepository repo, CancellationToken ct) =>
    Results.Ok(await repo.GetRecentRecordsAsync(Math.Clamp(limit ?? 50, 1, 200), ct)));

api.MapGet("/records/nearby", async (
    double? lat,
    double? lon,
    double? radiusMeters,
    int? limit,
    HttpContext http,
    IFieldRepository repo,
    IConfiguration cfg,
    CancellationToken ct) =>
{
    var requestingUser = http.User.Identity?.Name ?? "TEST_USER";
    var rawConfigs = await repo.GetAppConfigEntriesAsync(ct);
    var typed = ConfigMapper.ToTypedConfig(rawConfigs, cfg);
    var effectiveRadius = radiusMeters.HasValue && radiusMeters.Value > 0
        ? radiusMeters.Value
        : typed.MapNearbyRadiusMeters;
    var effectiveLimit = Math.Clamp(limit ?? typed.MapNearbyMaxRecords, 1, 500);
    var items = await repo.GetNearbyRecordsAsync(requestingUser, lat, lon, effectiveRadius, effectiveLimit, ct);
    return Results.Ok(new
    {
        radiusMeters = effectiveRadius,
        count = items.Count,
        records = items
    });
});

api.MapDelete("/records/{recordGuid}", async (string recordGuid, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(recordGuid))
        return Results.BadRequest(new { error = "RecordGuid is required." });
    var username = http.User.Identity?.Name ?? "TEST_USER";
    var (deleted, forbidden, owner) = await repo.DeleteFieldRecordAsync(recordGuid, username, ct);
    if (forbidden)
    {
        return Results.Json(
            new { recordGuid, deleted = false, error = "Bu kaydı yalnızca oluşturan kullanıcı silebilir.", ownerUsername = owner },
            statusCode: StatusCodes.Status403Forbidden);
    }
    return Results.Ok(new { recordGuid, deleted });
});

api.MapPatch("/records/{recordGuid}/status", async (string recordGuid, UpdateRecordStatusRequestDto req, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var requestingUser = http.User.Identity?.Name ?? "TEST_USER";
    var result = await repo.UpdateRecordStatusAsync(recordGuid, requestingUser, req.RecordStatus, ct);
    return result switch
    {
        "UPDATED" => Results.Ok(new { recordGuid, recordStatus = req.RecordStatus.Trim().ToUpperInvariant(), updated = true }),
        "FORBIDDEN" => Results.Json(new { error = "Kayıt durumunu değiştirme yetkiniz yok." }, statusCode: StatusCodes.Status403Forbidden),
        "INVALID_STATUS" => Results.BadRequest(new { error = "Geçersiz kayıt durumu." }),
        _ => Results.NotFound(new { error = "Kayıt bulunamadı." })
    };
});

// --- Unified Three-Layer Telemetry Ingestion & Query Endpoints (IT_SYSTEM_LOG) ---
api.MapPost("/telemetry/batch", async (TelemetryBatchRequestDto batch, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var fallbackUser = http.User.Identity?.Name ?? "TEST_USER";
    var headerAppVersion = http.Request.Headers["X-App-Version"].FirstOrDefault();
    var headerDeviceId = http.Request.Headers["X-Device-Id"].FirstOrDefault();
    var headerOsVersion = http.Request.Headers["X-Os-Version"].FirstOrDefault();
    foreach (var log in batch.Logs)
    {
        if (string.IsNullOrWhiteSpace(log.LogGuid))
            log.LogGuid = Guid.NewGuid().ToString("D");
        if (string.IsNullOrWhiteSpace(log.Username))
            log.Username = fallbackUser;
        if (string.IsNullOrWhiteSpace(log.Source))
            log.Source = "ANDROID";
        if (string.IsNullOrWhiteSpace(log.AppVersion))
            log.AppVersion = headerAppVersion;
        if (string.IsNullOrWhiteSpace(log.DeviceId))
            log.DeviceId = headerDeviceId;
        if (string.IsNullOrWhiteSpace(log.OsVersion))
            log.OsVersion = headerOsVersion;
    }

    var accepted = await repo.InsertSystemLogsAsync(batch.Logs, ct);
    return Results.Ok(new TelemetryBatchResponseDto
    {
        AcceptedCount = accepted.Count,
        AcceptedGuids = accepted
    });
});

api.MapGet("/telemetry/recent", async (string? layer, string? level, int? limit, IFieldRepository repo, CancellationToken ct) =>
    Results.Ok(await repo.GetRecentSystemLogsAsync(layer, level, limit ?? 100, ct)));

// --- Assumed / Stubbed External FileUpload API (First Test Version: not invoked when FILE_UPLOAD_ENABLED=false) ---
api.MapPost("/fileupload/stub", (string? photoGuid, string? fileName) =>
{
    return Results.Ok(new
    {
        photoGuid = photoGuid ?? Guid.NewGuid().ToString("D"),
        fileName = fileName ?? "stub.jpg",
        status = "STUB_ACCEPTED_NOT_UPLOADED",
        remoteUrl = $"https://files.example.local/uploads/{fileName ?? "stub.jpg"}"
    });
});

// --- Admin Configuration Studio REST Endpoints (/api/v1/admin/*) ---
var adminApi = api.MapGroup("/admin");

adminApi.MapGet("/snapshot", async (IFieldRepository repo, CancellationToken ct) =>
    Results.Ok(await repo.GetAdminSnapshotAsync(ct)));

adminApi.MapPost("/configs", async (List<AppConfigEntryDto> configs, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.SaveAdminConfigsAsync(configs, ct);
    return Results.Ok(new { saved = configs.Count });
});

adminApi.MapPost("/org-units", async (OrgUnitDto unit, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertOrgUnitAsync(unit, ct);
    return Results.Ok(unit);
});

adminApi.MapPost("/roles", async (RoleDto role, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertRoleAsync(role, ct);
    return Results.Ok(role);
});

adminApi.MapPost("/user-scopes", async (UserRoleScopeDto scope, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertUserRoleScopeAsync(scope, ct);
    return Results.Ok(scope);
});

adminApi.MapDelete("/user-scopes/{id:long}", async (long id, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.DeleteUserRoleScopeAsync(id, ct);
    return Results.Ok(new { deleted = id });
});

adminApi.MapPost("/user-configs", async (UserConfigDto userCfg, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertUserConfigAsync(userCfg, ct);
    return Results.Ok(userCfg);
});

adminApi.MapPost("/task-types", async (TaskTypeDto taskType, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertTaskTypeAsync(taskType, ct);
    return Results.Ok(taskType);
});

adminApi.MapPost("/tasks", async (TaskDefinitionDto task, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertTaskWithFieldsAsync(task, ct);
    return Results.Ok(task);
});

adminApi.MapPost("/roles/{roleId:long}/task-access", async (long roleId, List<TaskRoleAccessDto> entries, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.ReplaceTaskRoleAccessForRoleAsync(roleId, entries, ct);
    return Results.Ok(new { roleId, count = entries.Count });
});

adminApi.MapPost("/dropdowns", async (DropdownItemDto item, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertDropdownItemAsync(item, ct);
    return Results.Ok(item);
});

app.Run();
