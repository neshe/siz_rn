using System.Diagnostics;
using System.Security.Claims;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using System.Threading.RateLimiting;
using InfoTrack.Api.Models;
using InfoTrack.Api.Repositories;
using InfoTrack.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

// Load optional .env file before WebApplication.CreateBuilder (does not override existing OS env vars)
LoadDotEnvIfExists(
    Path.Combine(Directory.GetCurrentDirectory(), ".env"),
    Path.Combine(AppContext.BaseDirectory, ".env"));

var builder = WebApplication.CreateBuilder(args);
builder.Logging.AddDailyRollingFileLogger(builder.Configuration);

builder.Services.AddOpenApi();
builder.Services.AddRequestDecompression();

// Restrict CORS strictly to configured origins (Admin Web Portal & local dev)
var allowedCorsOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? [
        "https://cbstest.turktelekom.com.tr:30502",
        "https://cbstest.turktelekom.com.tr:30501",
        "http://localhost:8088",
        "http://localhost:3000"
    ];
builder.Services.AddCors(opt => opt.AddDefaultPolicy(p =>
    p.WithOrigins(allowedCorsOrigins)
     .AllowAnyHeader()
     .AllowAnyMethod()));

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

builder.Services.AddScoped<PhotoVerificationService>();
builder.Services.AddHttpClient("FileUpload", client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
});
builder.Services.AddSingleton<ApiLogBackgroundQueue>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ApiLogBackgroundQueue>());

// Rate Limiting (global fallback + dedicated write/upload/admin policies)
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    static string PartitionKey(HttpContext ctx) =>
        ctx.User.Identity?.IsAuthenticated == true && !string.IsNullOrWhiteSpace(ctx.User.Identity.Name)
            ? $"u:{ctx.User.Identity.Name}"
            : $"ip:{ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"}";

    // Global baseline limiter for all read endpoints (generous for field & test use)
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: PartitionKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 180,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("sync", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: PartitionKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("upload", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: PartitionKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("telemetry", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: PartitionKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 120,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));

    options.AddPolicy("admin", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: PartitionKey(httpContext),
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 120,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
});

// Pure JSON Resource Server JWT Validation (Option A: Public-only X.509 signing certificate from InfoTrack.Auth)
// No private key, no HTML, no LDAP access in InfoTrack.Api.
var authIssuer = (builder.Configuration["Auth:Issuer"] ?? "https://cbstest.turktelekom.com.tr:30501/").Trim();
var publicCerConfigured = builder.Configuration["Auth:PublicSigningCerPath"] ?? "keys/signing-public.cer";
var publicCerPath = Path.IsPathRooted(publicCerConfigured)
    ? publicCerConfigured
    : Path.Combine(builder.Environment.ContentRootPath, publicCerConfigured);

SecurityKey? publicSigningKey = null;
if (File.Exists(publicCerPath))
{
    var pubCert = X509CertificateLoader.LoadCertificateFromFile(publicCerPath);
    publicSigningKey = new X509SecurityKey(pubCert);
}

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuers = [authIssuer, authIssuer.TrimEnd('/'), authIssuer.TrimEnd('/') + "/"],
            ValidateAudience = true,
            ValidAudiences = ["rota_api"],
            ValidateLifetime = true,
            ValidateIssuerSigningKey = publicSigningKey is not null,
            IssuerSigningKey = publicSigningKey,
            NameClaimType = "name",
            RoleClaimType = "role",
            ClockSkew = TimeSpan.FromMinutes(2)
        };
    });
builder.Services.AddAuthorization();

var app = builder.Build();

var startupLogger = app.Logger;
startupLogger.LogInformation(
    "[STARTUP] ROTA Resource API (Pure JSON) initialized | Mode={Mode} | Schema={Schema} | AuthEnabled={AuthEnabled} | PublicCertLoaded={CertLoaded} ({CertPath}) | FileUploadEnabled={FileUploadEnabled}",
    useInMemory ? "InMemory" : "Oracle",
    string.IsNullOrWhiteSpace(builder.Configuration["Database:SchemaName"]) ? "(default)" : builder.Configuration["Database:SchemaName"],
    builder.Configuration.GetValue("Auth:Enabled", false),
    publicSigningKey is not null,
    publicCerPath,
    builder.Configuration.GetValue("FileUpload:Enabled", false));
if (builder.Configuration.GetValue("Auth:Enabled", false) && publicSigningKey is null)
{
    startupLogger.LogWarning(
        "[STARTUP] Auth:Enabled=true but public signing certificate was not found at '{CertPath}'. Copy keys/signing-public.cer from InfoTrack.Auth!",
        publicCerPath);
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors();
app.UseRateLimiter();
app.UseRequestDecompression();
app.UseAuthentication();

// Standard HTTP Security Headers
app.Use(async (context, next) =>
{
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["X-Frame-Options"] = "DENY";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["Permissions-Policy"] = "geolocation=(), camera=(), microphone=()";
    if (context.Request.IsHttps)
    {
        context.Response.Headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    }
    await next();
});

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
        if (!context.Response.HasStarted)
        {
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsJsonAsync(new
            {
                error = app.Environment.IsDevelopment()
                    ? ex.Message
                    : "Beklenmeyen bir sunucu hatası oluştu.",
                correlationId
            });
        }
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

    var isPublicEndpoint = path.StartsWith("/api/v1/auth/status", StringComparison.OrdinalIgnoreCase)
                        || path.StartsWith("/health", StringComparison.OrdinalIgnoreCase)
                        || path.StartsWith("/openapi", StringComparison.OrdinalIgnoreCase);

    if (!authEnabled)
    {
        if (context.User.Identity?.IsAuthenticated != true)
        {
            var testUserHeader = context.Request.Headers["X-Test-Username"].FirstOrDefault();
            var effectiveTestUser = !string.IsNullOrWhiteSpace(testUserHeader)
                ? testUserHeader.Trim()
                : "TEST_USER";
            var claims = new[] { new Claim("name", effectiveTestUser), new Claim(ClaimTypes.Name, effectiveTestUser) };
            context.User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestBypass"));
        }
        await next();
        return;
    }

    if (!isPublicEndpoint && context.User.Identity?.IsAuthenticated != true)
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        await context.Response.WriteAsJsonAsync(new { error = "Kimlik doğrulama gerekli. Lütfen tekrar giriş yapın." });
        return;
    }

    // Lock /api/v1/admin/*, GET /api/v1/records, and GET /api/v1/telemetry/recent strictly to ROTA_ADMIN / ADMIN
    var isAdminOnlyEndpoint =
        path.StartsWith("/api/v1/admin", StringComparison.OrdinalIgnoreCase)
        || (HttpMethods.IsGet(context.Request.Method) && path.Equals("/api/v1/records", StringComparison.OrdinalIgnoreCase))
        || (HttpMethods.IsGet(context.Request.Method) && path.StartsWith("/api/v1/telemetry/recent", StringComparison.OrdinalIgnoreCase));

    if (isAdminOnlyEndpoint)
    {
        var isAdmin = context.User.IsInRole("ADMIN")
                   || context.User.IsInRole("ROTA_ADMIN")
                   || context.User.Claims.Any(c =>
                        (c.Type == ClaimTypes.Role || c.Type == "role") &&
                        (string.Equals(c.Value, "ADMIN", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(c.Value, "ROTA_ADMIN", StringComparison.OrdinalIgnoreCase)));
        if (!isAdmin)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "Bu işlem için yönetici rolü gereklidir." });
            return;
        }
    }

    await next();
});

app.UseAuthorization();

// Health check (Pure JSON Resource API — zero HTML/static files hosted here)
app.MapGet("/health", () => Results.Ok(new
{
    status = "healthy",
    service = "InfoTrack.Api",
    mode = useInMemory ? "in-memory-test" : "oracle",
    authEnabled = app.Configuration.GetValue("Auth:Enabled", false),
    publicCertLoaded = publicSigningKey is not null,
    utc = DateTimeOffset.UtcNow
}));

// --- Auth Status Endpoint ---
app.MapGet("/api/v1/auth/status", (IConfiguration cfg) =>
{
    var enabled = cfg.GetValue("Auth:Enabled", false);
    var hours = cfg.GetValue("Auth:SessionValidityHours", 16);
    return Results.Ok(new AuthStatusDto
    {
        AuthEnabled = enabled,
        SessionValidityHours = hours,
        Message = enabled ? "Authentication is active (InfoTrack.Auth)." : "Authentication is disabled for testing."
    });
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
    if (deleted)
        EnqueueAuditLog(http, "FIELD_RECORD_DELETED", $"Saha kaydı silindi ({recordGuid})", new { recordGuid, owner });
    return Results.Ok(new { recordGuid, deleted });
});

api.MapPatch("/records/{recordGuid}/status", async (string recordGuid, UpdateRecordStatusRequestDto req, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var requestingUser = http.User.Identity?.Name ?? "TEST_USER";
    var result = await repo.UpdateRecordStatusAsync(recordGuid, requestingUser, req.RecordStatus, ct);
    if (result == "UPDATED")
        EnqueueAuditLog(http, "FIELD_RECORD_STATUS_UPDATED", $"Saha kaydı durumu güncellendi ({recordGuid} -> {req.RecordStatus})", new { recordGuid, recordStatus = req.RecordStatus.Trim().ToUpperInvariant() });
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
}).RequireRateLimiting("telemetry");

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
}).RequireRateLimiting("upload").DisableAntiforgery();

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

// Local stub endpoint ONLY in Development mode
if (app.Environment.IsDevelopment())
{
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
}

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
    EnqueueAuditLog(http, "FIBER_ENCLOSURE_SYNCED", $"Fiber kaydı senkronize edildi ({saved.Code} / {saved.EnclosureGuid})", new { saved.EnclosureGuid, saved.Code, saved.EnclosureType, saved.Latitude, saved.Longitude, cables = saved.Cables.Count, connections = saved.Connections.Count });
    return Results.Ok(saved);
}).RequireRateLimiting("sync");

fiberApi.MapDelete("/enclosures/{enclosureGuid}", async (string enclosureGuid, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var username = http.User.Identity?.Name ?? "TEST_USER";
    var (deleted, forbidden) = await repo.DeleteFiberEnclosureAsync(enclosureGuid, username, ct);
    if (forbidden)
        return Results.Json(new { error = "Bu fiber kaydını yalnızca oluşturan kullanıcı veya yönetici silebilir." }, statusCode: StatusCodes.Status403Forbidden);
    if (deleted)
        EnqueueAuditLog(http, "FIBER_ENCLOSURE_DELETED", $"Fiber kaydı silindi ({enclosureGuid})", new { enclosureGuid });
    return Results.Ok(new { enclosureGuid, deleted });
});

fiberApi.MapPatch("/enclosures/{enclosureGuid}/status", async (string enclosureGuid, UpdateRecordStatusRequestDto req, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    var username = http.User.Identity?.Name ?? "TEST_USER";
    var result = await repo.UpdateFiberStatusAsync(enclosureGuid, username, req.RecordStatus, ct);
    if (result == "UPDATED")
        EnqueueAuditLog(http, "FIBER_STATUS_UPDATED", $"Fiber durumu güncellendi ({enclosureGuid} -> {req.RecordStatus})", new { enclosureGuid, recordStatus = req.RecordStatus.Trim().ToUpperInvariant() });
    return result switch
    {
        "UPDATED" => Results.Ok(new { status = "UPDATED", enclosureGuid, recordStatus = req.RecordStatus }),
        "NOT_FOUND" => Results.NotFound(new { error = "NOT_FOUND", message = "Fiber kaydı bulunamadı." }),
        "INVALID_STATUS" => Results.BadRequest(new { error = "INVALID_STATUS", message = "Geçersiz kayıt durumu." }),
        "FORBIDDEN" => Results.Json(new { error = "FORBIDDEN", message = "Bu fiber kaydının durumunu değiştirme yetkiniz yok." }, statusCode: StatusCodes.Status403Forbidden),
        _ => Results.BadRequest(new { error = result })
    };
});

// --- Admin Configuration Studio REST Endpoints (/api/v1/admin/*) ---
var adminApi = api.MapGroup("/admin").RequireRateLimiting("admin");

adminApi.MapGet("/snapshot", async (IFieldRepository repo, CancellationToken ct) =>
    Results.Ok(await repo.GetAdminSnapshotAsync(ct)));

adminApi.MapPost("/configs", async (List<AppConfigEntryDto> configs, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.SaveAdminConfigsAsync(configs, ct);
    EnqueueAuditLog(http, "ADMIN_CONFIGS_SAVED", $"{configs.Count} APP_CONFIG parametresi güncellendi.", new { count = configs.Count, keys = configs.Select(c => c.ConfigKey).ToList() });
    return Results.Ok(new { saved = configs.Count });
});

adminApi.MapPost("/org-units", async (OrgUnitDto unit, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertOrgUnitAsync(unit, ct);
    EnqueueAuditLog(http, "ADMIN_ORG_UNIT_SAVED", $"Organizasyon birimi kaydedildi ({unit.Code})", new { unit.Id, unit.Code, unit.Name, unit.ScopeType });
    return Results.Ok(unit);
});

adminApi.MapPost("/roles", async (RoleDto role, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertRoleAsync(role, ct);
    EnqueueAuditLog(http, "ADMIN_ROLE_SAVED", $"Rol kaydedildi ({role.Name} #{role.Id})", new { role.Id, role.Name, role.ScopeType, role.CanViewAllInScope, role.CanChangeRecordStatus, role.CanEditLocation, role.CanEditSavedLocation, role.CanAccessFiber, role.CanEditFiberLocation, role.CanEditSavedFiberLocation });
    return Results.Ok(role);
});

adminApi.MapPost("/user-scopes", async (UserRoleScopeDto scope, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertUserRoleScopeAsync(scope, ct);
    EnqueueAuditLog(http, "ADMIN_USER_SCOPE_ASSIGNED", $"Kullanıcı rol/kapsam atandı ({scope.Username})", new { scope.Username, scope.RoleId, scope.ScopeType, scope.OrgUnitId });
    return Results.Ok(scope);
});

adminApi.MapDelete("/user-scopes/{id:long}", async (long id, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.DeleteUserRoleScopeAsync(id, ct);
    EnqueueAuditLog(http, "ADMIN_USER_SCOPE_DELETED", $"Kullanıcı rol ataması kaldırıldı (#{id})", new { id });
    return Results.Ok(new { deleted = id });
});

adminApi.MapGet("/users/search", async (string? q, IFieldRepository repo, CancellationToken ct) =>
{
    var users = await repo.SearchCorporateUsersAsync(q ?? string.Empty, ct);
    return Results.Ok(users);
});

adminApi.MapPost("/user-configs", async (
    UserConfigDto userCfg,
    HttpContext http,
    IFieldRepository repo,
    CancellationToken ct) =>
{
    await repo.UpsertUserConfigAsync(userCfg, ct);

    if (!userCfg.IsActive && !string.IsNullOrWhiteSpace(userCfg.Username))
    {
        await repo.RevokeUserAuthSessionsAsync(userCfg.Username.Trim(), ct);
    }

    EnqueueAuditLog(http, "ADMIN_USER_CONFIG_SAVED", $"Kullanıcı ayarı güncellendi ({userCfg.Username})", new { userCfg.Username, userCfg.IsActive, userCfg.ShowDebugTabs });
    return Results.Ok(userCfg);
});

adminApi.MapPost("/task-types", async (TaskTypeDto taskType, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertTaskTypeAsync(taskType, ct);
    EnqueueAuditLog(http, "ADMIN_TASK_TYPE_SAVED", $"Görev türü kaydedildi ({taskType.Code})", new { taskType.Id, taskType.Code, taskType.Name, taskType.ColorHex, taskType.IconCode });
    return Results.Ok(taskType);
});

adminApi.MapPost("/tasks", async (TaskDefinitionDto task, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertTaskWithFieldsAsync(task, ct);
    EnqueueAuditLog(http, "ADMIN_TASK_SAVED", $"Görev kaydedildi ({task.Code}, {task.Fields.Count} alan)", new { task.Id, task.Code, task.Name, fieldCount = task.Fields.Count });
    return Results.Ok(task);
});

adminApi.MapPost("/roles/{roleId:long}/task-access", async (long roleId, List<TaskRoleAccessDto> entries, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.ReplaceTaskRoleAccessForRoleAsync(roleId, entries, ct);
    EnqueueAuditLog(http, "ADMIN_ROLE_TASK_ACCESS_SAVED", $"Rol görev yetkileri güncellendi (Role #{roleId}, {entries.Count} görev)", new { roleId, count = entries.Count });
    return Results.Ok(new { roleId, count = entries.Count });
});

adminApi.MapPost("/dropdowns", async (DropdownItemDto item, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertDropdownItemAsync(item, ct);
    EnqueueAuditLog(http, "ADMIN_DROPDOWN_SAVED", $"Kademeli liste öğesi kaydedildi ({item.Code})", new { item.Id, item.LevelNo, item.ParentId, item.Code, item.Name });
    return Results.Ok(item);
});

adminApi.MapPost("/fiber-color-standards", async (FiberColorStandardDto standard, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    await repo.UpsertFiberColorStandardAsync(standard, ct);
    EnqueueAuditLog(http, "ADMIN_FIBER_STANDARD_SAVED", $"Fiber renk standardı kaydedildi ({standard.Code})", new { standard.Id, standard.Code, standard.Name, colors = standard.Colors.Count });
    return Results.Ok(standard);
});

adminApi.MapPost("/record-statuses", async (RecordStatusDto status, HttpContext http, IFieldRepository repo, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(status.Code))
        return Results.BadRequest(new { error = "Durum kodu (code) gereklidir." });
    await repo.UpsertRecordStatusAsync(status, ct);
    EnqueueAuditLog(http, "ADMIN_RECORD_STATUS_SAVED", $"Kayıt/Fiber durumu kaydedildi ({status.Code}, sync={status.IncludeInMobileSync}, active={status.IsActive})", new { status.Code, status.Name, status.IncludeInMobileSync, status.IsActive });
    return Results.Ok(status);
});

app.Run();

static void EnqueueAuditLog(HttpContext http, string eventName, string message, object payload)
{
    try
    {
        var queue = http.RequestServices.GetService<ApiLogBackgroundQueue>();
        if (queue is null) return;
        queue.Enqueue(new SystemLogItemDto
        {
            LogGuid = Guid.NewGuid().ToString("D"),
            Source = "API",
            Layer = "AUDIT",
            LogLevel = "INFO",
            Category = "BUSINESS_AUDIT",
            EventName = eventName,
            Message = message,
            PayloadJson = JsonSerializer.Serialize(payload),
            Username = http.User.Identity?.Name ?? "ANONYMOUS",
            DeviceId = http.Request.Headers["X-Device-Id"].FirstOrDefault(),
            AppVersion = http.Request.Headers["X-App-Version"].FirstOrDefault() ?? "API-1.0.0",
            OsVersion = http.Request.Headers["X-Os-Version"].FirstOrDefault(),
            CorrelationId = http.TraceIdentifier,
            HttpMethod = http.Request.Method,
            HttpPath = http.Request.Path.Value,
            HttpStatusCode = 200,
            OccurredAt = DateTimeOffset.UtcNow
        });
    }
    catch { /* audit logging must never fail business requests */ }
}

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
