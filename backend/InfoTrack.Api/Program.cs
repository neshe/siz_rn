using System.Diagnostics;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Threading.RateLimiting;
using InfoTrack.Api.Auth;
using InfoTrack.Api.Models;
using InfoTrack.Api.Repositories;
using InfoTrack.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using OpenIddict.Validation.AspNetCore;

// Load optional .env file before WebApplication.CreateBuilder (does not override existing OS env vars)
LoadDotEnvIfExists(
    Path.Combine(Directory.GetCurrentDirectory(), ".env"),
    Path.Combine(AppContext.BaseDirectory, ".env"));

var builder = WebApplication.CreateBuilder(args);
builder.Logging.AddDailyRollingFileLogger(builder.Configuration);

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

// LDAP Authenticator selection:
//   - "HttpCheckService" (Option B, recommended): calls internal Windows ldapcheckservice (/api/CheckUser) via HttpClient + Basic Auth
//   - "DirectLdap": binds directly to AD via LDAPS (System.DirectoryServices.Protocols)
var ldapProvider = builder.Configuration["Auth:Ldap:Provider"] ?? "HttpCheckService";
if (ldapProvider.Equals("DirectLdap", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddScoped<ILdapAuthService, LdapAuthService>();
}
else
{
    builder.Services.AddScoped<ILdapAuthService, HttpLdapCheckAuthService>();
}
builder.Services.AddScoped<HttpLdapCheckAuthService>();
builder.Services.AddScoped<ISmsSender, LoggingSmsSender>();
builder.Services.AddScoped<AuthWorkflowService>();
builder.Services.AddScoped<PhotoVerificationService>();
builder.Services.AddHttpClient("LdapCheck", client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
});
builder.Services.AddHttpClient("FileUpload", client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
});
builder.Services.AddSingleton<ApiLogBackgroundQueue>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ApiLogBackgroundQueue>());

// OpenIddict EF Core DbContext (ONLY for OpenIddict's 4 OAuth/PKCE tables; business data stays Dapper + Oracle PL/SQL)
var oracleConnStr = builder.Configuration["Database:OracleConnectionString"] ?? string.Empty;
builder.Services.AddDbContext<OpenIddictDbContext>(options =>
{
    if (useInMemory || string.IsNullOrWhiteSpace(oracleConnStr))
    {
        options.UseInMemoryDatabase("SizOpenIddict");
    }
    else
    {
        options.UseOracle(oracleConnStr);
    }
    options.UseOpenIddict();
});

var accessTokenMinutes = builder.Configuration.GetValue("Auth:OpenIddict:AccessTokenMinutes", 30);
var refreshTokenHours = builder.Configuration.GetValue("Auth:OpenIddict:RefreshTokenHours", 16);
var allowHttpDev = builder.Configuration.GetValue("Auth:OpenIddict:AllowHttpDev", true);

builder.Services.AddOpenIddict()
    .AddCore(options =>
    {
        options.UseEntityFrameworkCore()
            .UseDbContext<OpenIddictDbContext>();
    })
    .AddServer(options =>
    {
        options.SetAuthorizationEndpointUris("/connect/authorize")
            .SetTokenEndpointUris("/connect/token");

        options.AllowAuthorizationCodeFlow()
            .RequireProofKeyForCodeExchange()
            .AllowRefreshTokenFlow();

        options.RegisterScopes("openid", "profile", "offline_access", "rota_api");
        options.SetAccessTokenLifetime(TimeSpan.FromMinutes(Math.Clamp(accessTokenMinutes, 5, 240)));
        options.SetRefreshTokenLifetime(TimeSpan.FromHours(Math.Clamp(refreshTokenHours, 1, 168)));

        // Dev/Test ephemeral keys. For production load-balanced deployments, replace with AddEncryptionCertificate / AddSigningCertificate (X.509).
        options.AddEphemeralEncryptionKey()
            .AddEphemeralSigningKey();

        var aspNetBuilder = options.UseAspNetCore()
            .EnableAuthorizationEndpointPassthrough()
            .EnableTokenEndpointPassthrough();

        if (allowHttpDev)
        {
            aspNetBuilder.DisableTransportSecurityRequirement();
        }
    })
    .AddValidation(options =>
    {
        options.UseLocalServer();
        options.UseAspNetCore();
    });

builder.Services.AddHostedService<OpenIddictSeeder>();

// Rate Limiting (brute-force & abuse protection)
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    options.AddPolicy("auth", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 10,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("sync", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
});

// Authentication: OpenIddict OAuth 2.0 + PKCE (primary) with legacy JWT Bearer support
var jwtKey = builder.Configuration["Auth:JwtSigningKey"] ?? "CHANGE_THIS_TO_A_SECURE_32_BYTE_MINIMUM_SECRET_KEY_FOR_PROD!";
var jwtIssuer = builder.Configuration["Auth:JwtIssuer"] ?? "InfoTrack.Api";
var jwtAudience = builder.Configuration["Auth:JwtAudience"] ?? "InfoTrack.Android";

builder.Services
    .AddAuthentication(OpenIddictValidationAspNetCoreDefaults.AuthenticationScheme)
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

var startupLogger = app.Logger;
startupLogger.LogInformation(
    "[STARTUP] ROTA API initialized | Mode={Mode} | Schema={Schema} | AuthEnabled={AuthEnabled} | LdapProvider={LdapProvider} | FileUploadEnabled={FileUploadEnabled}",
    useInMemory ? "InMemory" : "Oracle",
    string.IsNullOrWhiteSpace(builder.Configuration["Database:SchemaName"]) ? "(default)" : builder.Configuration["Database:SchemaName"],
    builder.Configuration.GetValue("Auth:Enabled", false),
    ldapProvider,
    builder.Configuration.GetValue("FileUpload:Enabled", false));

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors();
app.UseRateLimiter();
app.UseRequestDecompression();
app.UseAuthentication();

// Asynchronous Backend API Request & Unhandled Exception Logging into SYSTEM_LOG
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
        var reqLogger = context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("ApiRequest");
        reqLogger.LogError(ex,
            "[API_EXCEPTION] {Method} {Path} failed for user={User} ip={Ip} after {ElapsedMs}ms",
            context.Request.Method,
            context.Request.Path.Value,
            context.User.Identity?.Name ?? "anonymous",
            context.Connection.RemoteIpAddress?.ToString(),
            sw.ElapsedMilliseconds);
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
                Username = context.User.Identity?.Name ?? "ANONYMOUS",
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
                        || path.StartsWith("/connect", StringComparison.OrdinalIgnoreCase)
                        || path.StartsWith("/.well-known", StringComparison.OrdinalIgnoreCase)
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
        await context.Response.WriteAsJsonAsync(new { error = "Kimlik doğrulama gerekli. Lütfen Active Directory (OAuth 2.0 + PKCE) ile giriş yapın." });
        return;
    }

    // Lock /api/v1/admin/* strictly to ADMIN role when Auth:Enabled = true
    if (path.StartsWith("/api/v1/admin", StringComparison.OrdinalIgnoreCase))
    {
        var isAdmin = context.User.IsInRole("ADMIN")
                   || context.User.Claims.Any(c =>
                        (c.Type == ClaimTypes.Role || c.Type == "role") &&
                        string.Equals(c.Value, "ADMIN", StringComparison.OrdinalIgnoreCase));
        if (!isAdmin)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "Bu işlem için ADMIN rolü gereklidir." });
            return;
        }
    }

    await next();
});

app.UseAuthorization();
app.UseDefaultFiles();
app.UseStaticFiles();

// OAuth 2.0 + PKCE (OpenIddict) endpoints: /connect/authorize, /connect/token, /api/v1/auth/logout
app.MapOpenIddictAuthEndpoints();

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
    var provider = cfg["Auth:Ldap:Provider"] ?? "HttpCheckService";
    return Results.Ok(new AuthStatusDto
    {
        AuthEnabled = enabled,
        SessionValidityHours = hours,
        Message = enabled ? $"OAuth 2.0 + PKCE ({provider}) authentication is active." : "Authentication is disabled for testing."
    });
});

authGroup.MapGet("/ldap-status", async (HttpLdapCheckAuthService ldapCheck, IConfiguration cfg, CancellationToken ct) =>
{
    var provider = cfg["Auth:Ldap:Provider"] ?? "HttpCheckService";
    if (!provider.Equals("HttpCheckService", StringComparison.OrdinalIgnoreCase))
        return Results.Ok(new { provider, message = "DirectLdap mode active." });

    var (isUp, resp, err) = await ldapCheck.CheckServiceIsUpAsync(ct);
    return Results.Ok(new
    {
        provider,
        baseUrl = cfg["Auth:LdapCheck:BaseUrl"],
        isUp,
        response = resp,
        error = err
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
    var fiberColorStandards = await repo.GetFiberColorStandardsAsync(ct);
    var ofdcHeightOptions = await repo.GetOfdcHeightOptionsAsync(ct);
    var ofdcShelfTypes = await repo.GetOfdcShelfTypesAsync(ct);
    var ofdcCapacityOptions = await repo.GetOfdcCapacityOptionsAsync(ct);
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
        FiberColorStandards = fiberColorStandards,
        OfdcHeightOptions = ofdcHeightOptions,
        OfdcShelfTypes = ofdcShelfTypes,
        OfdcCapacityOptions = ofdcCapacityOptions,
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
    if (req.Latitude is < -90 or > 90 || req.Longitude is < -180 or > 180)
        return Results.BadRequest(new { error = "Geçersiz koordinat aralığı (enlem [-90, 90], boylam [-180, 180])." });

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
}).RequireRateLimiting("sync");

api.MapPost("/records/batch", async (BatchSyncRequestDto batch, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    if (batch.Records.Count > 50)
        return Results.BadRequest(new { error = "Tek seferde en fazla 50 kayıt gönderilebilir." });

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
        if (rec.Latitude is < -90 or > 90 || rec.Longitude is < -180 or > 180)
        {
            errors.Add($"Skipped invalid record '{rec.RecordGuid}': invalid coordinates.");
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
}).RequireRateLimiting("sync");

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

// --- Unified Three-Layer Telemetry Ingestion & Query Endpoints (SYSTEM_LOG) ---
api.MapPost("/telemetry/batch", async (TelemetryBatchRequestDto batch, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    if (batch.Logs.Count > 200)
        return Results.BadRequest(new { error = "Tek seferde en fazla 200 telemetri kaydı gönderilebilir." });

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

// --- Verified Photo Upload Proxy (Magic-Byte JPEG/PNG + Max Size + SHA-256 -> External FileUpload API) ---
api.MapPost("/photos/upload", async (
    HttpContext http,
    PhotoVerificationService verifier,
    IFieldRepository repo,
    ILoggerFactory loggerFactory,
    IConfiguration cfg,
    CancellationToken ct) =>
{
    var photoLogger = loggerFactory.CreateLogger("PhotoUpload");
    if (!http.Request.HasFormContentType)
        return Results.BadRequest(new { error = "multipart/form-data bekleniyor." });

    var form = await http.Request.ReadFormAsync(ct);
    var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
    var photoGuid = form["photoGuid"].ToString().Trim();
    var expectedSha256 = form["sha256"].ToString().Trim();

    if (file is null || file.Length == 0)
        return Results.BadRequest(new { error = "Yüklenecek fotoğraf dosyası eksik." });
    if (string.IsNullOrWhiteSpace(photoGuid) || !Guid.TryParse(photoGuid, out _))
        return Results.BadRequest(new { error = "Geçerli bir photoGuid (UUID) gereklidir." });

    var maxMb = cfg.GetValue("FileUpload:MaxUploadMb", 10);
    await using var stream = file.OpenReadStream();
    var (verification, verifiedBytes) = await verifier.ReadAndVerifyAsync(stream, expectedSha256, maxMb, ct);
    if (!verification.IsValid || verifiedBytes is null || verification.DetectedExtension is null || verification.DetectedMimeType is null || verification.ComputedSha256 is null)
    {
        photoLogger.LogWarning("[PHOTO] Verification failed | photoGuid={PhotoGuid} | reason={Reason}", photoGuid, verification.ErrorMessage);
        return Results.BadRequest(new { error = verification.ErrorMessage ?? "Dosya doğrulaması başarısız." });
    }

    var externalEnabled = cfg.GetValue("FileUpload:Enabled", false);
    var cbsBaseUrl = cfg["FileUpload:BaseUrl"] ?? cfg["FileUpload:ExternalUploadUrl"] ?? string.Empty;
    string remoteUrl;
    bool forwardedToExternal = false;

    if (externalEnabled && !string.IsNullOrWhiteSpace(cbsBaseUrl))
    {
        var cbsOpts = new CbsUploadOptions(
            BaseUrl: cbsBaseUrl,
            UploadPath: cfg["FileUpload:UploadPath"] ?? "/cbsUploadAPI/UploadFile",
            DownloadWithUrlPath: cfg["FileUpload:DownloadWithUrlPath"] ?? "/cbsUploadAPI/DownloadFileWithUrl",
            ServiceIsUpPath: cfg["FileUpload:ServiceIsUpPath"] ?? "/cbsUploadAPI/ServiceIsUp",
            AppName: cfg["FileUpload:AppName"] ?? "rota",
            Username: cfg["FileUpload:Username"] ?? string.Empty,
            Password: cfg["FileUpload:Password"] ?? string.Empty);

        var (ok, extRemoteUrl, err) = await verifier.ForwardToCbsUploadApiAsync(
            cbsOpts,
            photoGuid,
            verifiedBytes,
            verification.DetectedExtension,
            ct);

        if (!ok || string.IsNullOrWhiteSpace(extRemoteUrl))
        {
            photoLogger.LogWarning("[PHOTO] Forward to cbsUploadAPI FAILED | photoGuid={PhotoGuid} | error={Error}", photoGuid, err);
            return Results.Json(new { error = err ?? "Harici dosya yükleme servisine aktarım başarısız." }, statusCode: StatusCodes.Status502BadGateway);
        }

        remoteUrl = extRemoteUrl;
        forwardedToExternal = true;
    }
    else
    {
        // Safe local staging outside wwwroot (never executable / directly browsable)
        var stagingDir = Path.Combine(app.Environment.ContentRootPath, cfg["FileUpload:LocalStagingDir"] ?? "App_Data/verified_photos");
        Directory.CreateDirectory(stagingDir);
        var safeFileName = $"{photoGuid}{verification.DetectedExtension}";
        var fullPath = Path.Combine(stagingDir, safeFileName);
        await File.WriteAllBytesAsync(fullPath, verifiedBytes, ct);
        remoteUrl = $"local-staging://{safeFileName}";
    }

    await repo.MarkPhotoUploadedAsync(photoGuid, verification.ComputedSha256, remoteUrl, ct);
    photoLogger.LogInformation("[PHOTO] Uploaded OK | photoGuid={PhotoGuid} | bytes={Bytes} | external={External} | remoteUrl={RemoteUrl}",
        photoGuid, verification.SizeBytes, forwardedToExternal, remoteUrl);

    return Results.Ok(new
    {
        photoGuid,
        sha256 = verification.ComputedSha256,
        sizeBytes = verification.SizeBytes,
        mimeType = verification.DetectedMimeType,
        remoteUrl,
        forwardedToExternal,
        status = "UPLOADED"
    });
}).RequireRateLimiting("sync").DisableAntiforgery();

// --- On-Demand Single-Record Photo Metadata & Binary Download Proxy (Path A: cbsUploadAPI/DownloadFileWithUrl) ---
api.MapGet("/records/{recordGuid}/photos", async (string recordGuid, IFieldRepository repo, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(recordGuid))
        return Results.BadRequest(new { error = "RecordGuid gereklidir." });
    var photos = await repo.GetRecordPhotosAsync(recordGuid, ct);
    return Results.Ok(photos);
});

api.MapGet("/photos/{photoGuid}/content", async (
    string photoGuid,
    HttpContext http,
    IFieldRepository repo,
    PhotoVerificationService verifier,
    IConfiguration cfg,
    CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(photoGuid))
        return Results.BadRequest(new { error = "photoGuid gereklidir." });

    var photo = await repo.GetPhotoByGuidAsync(photoGuid, ct);
    if (photo is null)
        return Results.NotFound(new { error = "Fotoğraf kaydı bulunamadı." });

    if (string.IsNullOrWhiteSpace(photo.RemoteFileUrl))
        return Results.NotFound(new { error = "Fotoğraf henüz sunucuya yüklenmemiş." });

    // Local staging fallback (when FileUpload:Enabled = false)
    if (photo.RemoteFileUrl.StartsWith("local-staging://", StringComparison.OrdinalIgnoreCase))
    {
        var safeName = Path.GetFileName(photo.RemoteFileUrl["local-staging://".Length..]);
        var stagingDir = Path.Combine(app.Environment.ContentRootPath, cfg["FileUpload:LocalStagingDir"] ?? "App_Data/verified_photos");
        var fullPath = Path.Combine(stagingDir, safeName);
        if (!File.Exists(fullPath))
            return Results.NotFound(new { error = "Fotoğraf dosyası yerel depoda bulunamadı." });

        var localBytes = await File.ReadAllBytesAsync(fullPath, ct);
        http.Response.Headers.CacheControl = "private, max-age=86400";
        return Results.File(localBytes, PhotoVerificationService.DetectImageMimeType(localBytes));
    }

    // Remote cbsUploadAPI download (Path A: DownloadFileWithUrl -> Base64 decoded server-side -> binary image stream)
    var cbsBaseUrl = cfg["FileUpload:BaseUrl"] ?? string.Empty;
    if (string.IsNullOrWhiteSpace(cbsBaseUrl))
        return Results.Json(new { error = "FileUpload:BaseUrl yapılandırılmamış." }, statusCode: StatusCodes.Status503ServiceUnavailable);

    var cbsOpts = new CbsUploadOptions(
        BaseUrl: cbsBaseUrl,
        UploadPath: cfg["FileUpload:UploadPath"] ?? "/cbsUploadAPI/UploadFile",
        DownloadWithUrlPath: cfg["FileUpload:DownloadWithUrlPath"] ?? "/cbsUploadAPI/DownloadFileWithUrl",
        ServiceIsUpPath: cfg["FileUpload:ServiceIsUpPath"] ?? "/cbsUploadAPI/ServiceIsUp",
        AppName: cfg["FileUpload:AppName"] ?? "siz",
        Username: cfg["FileUpload:Username"] ?? string.Empty,
        Password: cfg["FileUpload:Password"] ?? string.Empty);

    var (ok, bytes, mime, _, err) = await verifier.DownloadFromCbsUploadApiAsync(cbsOpts, photo.RemoteFileUrl, ct);
    if (!ok || bytes is null)
        return Results.NotFound(new { error = err ?? "Fotoğraf harici sunucudan indirilemedi." });

    http.Response.Headers.CacheControl = "private, max-age=86400";
    return Results.File(bytes, mime ?? "image/jpeg");
});

api.MapGet("/photos/service-status", async (
    PhotoVerificationService verifier,
    IConfiguration cfg,
    CancellationToken ct) =>
{
    var cbsBaseUrl = cfg["FileUpload:BaseUrl"] ?? string.Empty;
    if (string.IsNullOrWhiteSpace(cbsBaseUrl))
        return Results.BadRequest(new { isUp = false, error = "FileUpload:BaseUrl tanımlı değil." });

    var cbsOpts = new CbsUploadOptions(
        BaseUrl: cbsBaseUrl,
        UploadPath: cfg["FileUpload:UploadPath"] ?? "/cbsUploadAPI/UploadFile",
        DownloadWithUrlPath: cfg["FileUpload:DownloadWithUrlPath"] ?? "/cbsUploadAPI/DownloadFileWithUrl",
        ServiceIsUpPath: cfg["FileUpload:ServiceIsUpPath"] ?? "/cbsUploadAPI/ServiceIsUp",
        AppName: cfg["FileUpload:AppName"] ?? "siz",
        Username: cfg["FileUpload:Username"] ?? string.Empty,
        Password: cfg["FileUpload:Password"] ?? string.Empty);

    var (isUp, raw, err) = await verifier.CheckCbsServiceIsUpAsync(cbsOpts, ct);
    return Results.Ok(new
    {
        enabled = cfg.GetValue("FileUpload:Enabled", false),
        baseUrl = cbsBaseUrl,
        isUp,
        response = raw,
        error = err
    });
});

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

// --- Fiber Splice & ODF Tracking Endpoints (/api/v1/fiber/*) ---
var fiberApi = api.MapGroup("/fiber");

fiberApi.MapGet("/color-standards", async (IFieldRepository repo, CancellationToken ct) =>
    Results.Ok(await repo.GetFiberColorStandardsAsync(ct)));

fiberApi.MapGet("/enclosures", async (
    double? lat,
    double? lon,
    double? radiusMeters,
    HttpContext http,
    IFieldRepository repo,
    CancellationToken ct) =>
{
    var requestingUser = http.User.Identity?.Name ?? "TEST_USER";
    return Results.Ok(await repo.GetFiberEnclosuresAsync(requestingUser, lat, lon, radiusMeters, ct));
});

fiberApi.MapGet("/enclosures/{enclosureGuid}", async (string enclosureGuid, IFieldRepository repo, CancellationToken ct) =>
{
    var bundle = await repo.GetFiberEnclosureBundleAsync(enclosureGuid, ct);
    return bundle is null ? Results.NotFound(new { error = "Ek kutusu / ODF bulunamadı." }) : Results.Ok(bundle);
});

fiberApi.MapPost("/enclosures/sync", async (FiberEnclosureBundleDto bundle, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(bundle.EnclosureGuid) || string.IsNullOrWhiteSpace(bundle.Name))
        return Results.BadRequest(new { error = "EnclosureGuid ve Name gereklidir." });
    var username = http.User.Identity?.Name ?? "TEST_USER";
    var saved = await repo.UpsertFiberEnclosureBundleAsync(bundle, username, ct);
    return Results.Ok(saved);
}).RequireRateLimiting("sync");

fiberApi.MapDelete("/enclosures/{enclosureGuid}", async (string enclosureGuid, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var username = http.User.Identity?.Name ?? "TEST_USER";
    var (deleted, forbidden) = await repo.DeleteFiberEnclosureAsync(enclosureGuid, username, ct);
    if (forbidden)
        return Results.Json(new { error = "Bu fiber kaydını yalnızca oluşturan kullanıcı veya yönetici silebilir." }, statusCode: StatusCodes.Status403Forbidden);
    return Results.Ok(new { enclosureGuid, deleted });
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

adminApi.MapPost("/user-configs", async (
    UserConfigDto userCfg,
    IFieldRepository repo,
    OpenIddict.Abstractions.IOpenIddictTokenManager tokenManager,
    CancellationToken ct) =>
{
    await repo.UpsertUserConfigAsync(userCfg, ct);

    // If an admin sets a user to Passive (IsActive = false), immediately revoke all active tokens & sessions
    if (!userCfg.IsActive && !string.IsNullOrWhiteSpace(userCfg.Username))
    {
        await foreach (var tok in tokenManager.FindBySubjectAsync(userCfg.Username.Trim(), ct))
        {
            await tokenManager.TryRevokeAsync(tok, ct);
        }
        await repo.RevokeUserAuthSessionsAsync(userCfg.Username.Trim(), ct);
    }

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

adminApi.MapPost("/fiber-color-standards", async (FiberColorStandardDto standard, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertFiberColorStandardAsync(standard, ct);
    return Results.Ok(standard);
});

app.Run();

static void LoadDotEnvIfExists(params string[] candidatePaths)
{
    foreach (var path in candidatePaths.Distinct(StringComparer.OrdinalIgnoreCase))
    {
        if (!File.Exists(path)) continue;
        foreach (var rawLine in File.ReadAllLines(path))
        {
            var line = rawLine.Trim();
            if (string.IsNullOrEmpty(line) || line.StartsWith('#')) continue;
            if (line.StartsWith("export ", StringComparison.Ordinal))
                line = line["export ".Length..].Trim();

            var eq = line.IndexOf('=');
            if (eq <= 0) continue;

            var key = line[..eq].Trim();
            var val = line[(eq + 1)..].Trim();
            if (val.Length >= 2 &&
                ((val.StartsWith('"') && val.EndsWith('"')) || (val.StartsWith('\'') && val.EndsWith('\''))))
            {
                val = val[1..^1];
            }

            // Never overwrite an environment variable already provided by OS / Docker / systemd
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
            {
                Environment.SetEnvironmentVariable(key, val);
            }
        }
        break;
    }
}
