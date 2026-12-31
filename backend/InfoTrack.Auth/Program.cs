using System.Threading.RateLimiting;
using InfoTrack.Auth;
using InfoTrack.Auth.Services;
using Microsoft.EntityFrameworkCore;

LoadDotEnvFile(Path.Combine(AppContext.BaseDirectory, ".env"));
LoadDotEnvFile(Path.Combine(Directory.GetCurrentDirectory(), ".env"));

var builder = WebApplication.CreateBuilder(args);

var allowedCorsOrigins = builder.Configuration.GetSection("Auth:CorsAllowedOrigins").Get<string[]>();
builder.Services.AddCors(opt => opt.AddDefaultPolicy(p =>
{
    if (allowedCorsOrigins is { Length: > 0 })
        p.WithOrigins(allowedCorsOrigins).AllowAnyHeader().AllowAnyMethod();
    else
        p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod();
}));

var useInMemory = builder.Configuration.GetValue("Database:UseInMemoryFallback", false);
var oracleConnStr = builder.Configuration["Database:OracleConnectionString"] ?? string.Empty;
var issuerUri = builder.Configuration["Auth:Issuer"]?.Trim();

builder.Services.AddHttpClient("LdapCheck", client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
});

builder.Services.AddSingleton<AuthOracleRepository>();
builder.Services.AddSingleton<ILdapAuthService, HttpLdapCheckAuthService>();

builder.Services.AddDbContext<OpenIddictDbContext>(options =>
{
    if (useInMemory || string.IsNullOrWhiteSpace(oracleConnStr))
        options.UseInMemoryDatabase("RotaOpenIddictAuth");
    else
        options.UseOracle(oracleConnStr);
    options.UseOpenIddict();
});

CertKeyManager.CertPair certPair;
try
{
    certPair = CertKeyManager.LoadOrCreateCertificates(builder.Configuration, builder.Environment.ContentRootPath);
}
catch (Exception ex)
{
    try
    {
        var logDir = Path.Combine(AppContext.BaseDirectory, "logs");
        Directory.CreateDirectory(logDir);
        File.AppendAllText(
            Path.Combine(logDir, "startup-error.log"),
            $"[{DateTimeOffset.Now:O}] CERT LOAD EXCEPTION:\n{ex}\n\n");
    }
    catch { }
    throw;
}
var accessTokenMinutes = builder.Configuration.GetValue("Auth:OpenIddict:AccessTokenMinutes", 30);
var refreshTokenHours = builder.Configuration.GetValue("Auth:OpenIddict:RefreshTokenHours", 16);
var allowHttpDev = builder.Configuration.GetValue("Auth:OpenIddict:AllowHttpDev", false);

builder.Services.AddOpenIddict()
    .AddCore(options =>
    {
        options.UseEntityFrameworkCore()
            .UseDbContext<OpenIddictDbContext>();
    })
    .AddServer(options =>
    {
        if (!string.IsNullOrWhiteSpace(issuerUri) && Uri.TryCreate(issuerUri, UriKind.Absolute, out var parsedIssuer))
        {
            options.SetIssuer(parsedIssuer);
        }

        options.SetAuthorizationEndpointUris("/connect/authorize")
            .SetTokenEndpointUris("/connect/token");

        options.AllowAuthorizationCodeFlow()
            .RequireProofKeyForCodeExchange()
            .AllowRefreshTokenFlow();

        options.RegisterScopes("openid", "profile", "offline_access", "rota_api");
        options.SetAccessTokenLifetime(TimeSpan.FromMinutes(Math.Clamp(accessTokenMinutes, 5, 240)));
        options.SetRefreshTokenLifetime(TimeSpan.FromHours(Math.Clamp(refreshTokenHours, 1, 168)));

        // Persistent RSA-2048 X.509 certificates (survives IIS recycles & API restarts)
        options.AddSigningCertificate(certPair.SigningCert)
            .AddEncryptionCertificate(certPair.EncryptionCert);

        // Signed JWS Access Tokens so InfoTrack.Api validates them using ONLY the public .cer certificate
        // (Refresh tokens and authorization codes remain encrypted inside InfoTrack.Auth)
        options.DisableAccessTokenEncryption();

        var aspNetBuilder = options.UseAspNetCore()
            .EnableAuthorizationEndpointPassthrough()
            .EnableTokenEndpointPassthrough();

        if (allowHttpDev)
            aspNetBuilder.DisableTransportSecurityRequirement();
    });

builder.Services.AddHostedService<OpenIddictSeeder>();
builder.Services.AddAuthorization();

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
});

try
{
    var app = builder.Build();

    app.UseCors();
    app.UseRateLimiter();
    app.UseAuthentication();
    app.UseAuthorization();

    app.MapGet("/health", () => Results.Ok(new
    {
        status = "healthy",
        service = "InfoTrack.Auth",
        publicSigningCert = Path.GetFileName(certPair.PublicSigningCerPath),
        serverUtc = DateTimeOffset.UtcNow
    })).AllowAnonymous();

    app.MapOpenIddictAuthEndpoints();

    app.Logger.LogInformation(
        "[STARTUP] ROTA Auth Server initialized | Mode={Mode} | Schema={Schema} | PublicCert={Cert}",
        useInMemory ? "InMemory" : "Oracle",
        builder.Configuration["Database:SchemaName"] ?? "ROTA",
        certPair.PublicSigningCerPath);

    app.Run();
}
catch (Exception ex)
{
    try
    {
        var logDir = Path.Combine(AppContext.BaseDirectory, "logs");
        Directory.CreateDirectory(logDir);
        File.AppendAllText(
            Path.Combine(logDir, "startup-error.log"),
            $"[{DateTimeOffset.Now:O}] FATAL STARTUP EXCEPTION:\n{ex}\n\n");
    }
    catch { }
    throw;
}

static void LoadDotEnvFile(string path)
{
    if (!File.Exists(path)) return;
    foreach (var rawLine in File.ReadAllLines(path))
    {
        var line = rawLine.Trim();
        if (string.IsNullOrEmpty(line) || line.StartsWith('#')) continue;
        var sep = line.IndexOf('=');
        if (sep <= 0) continue;
        var key = line[..sep].Trim();
        var value = line[(sep + 1)..].Trim();
        if (value.Length >= 2 && ((value[0] == '"' && value[^1] == '"') || (value[0] == '\'' && value[^1] == '\'')))
            value = value[1..^1];
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
            Environment.SetEnvironmentVariable(key, value);
    }
}
