using System.Net;
using System.Security.Claims;
using System.Text.Json;
using InfoTrack.Api.Models;
using InfoTrack.Api.Repositories;
using InfoTrack.Api.Services;
using Microsoft.AspNetCore;
using Microsoft.AspNetCore.Authentication;
using OpenIddict.Abstractions;
using OpenIddict.Server.AspNetCore;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace InfoTrack.Api.Auth;

/// <summary>
/// OAuth 2.0 + PKCE endpoints powered by OpenIddict + Active Directory (LDAPS).
///   - GET/POST /connect/authorize : Branded SİZ (Sahanın İzi) Active Directory login page + 1-active-device enforcement
///   - POST     /connect/token     : Authorization Code (PKCE) & Rotating Refresh Token exchange
///   - POST     /connect/revoke-session : Explicit logout revoking all active tokens for current user
/// </summary>
public static class OpenIddictEndpoints
{
    public static void MapOpenIddictAuthEndpoints(this WebApplication app)
    {
        app.MapGet("/connect/authorize", (HttpContext http) =>
        {
            var oidRequest = http.GetOpenIddictServerRequest()
                ?? throw new InvalidOperationException("OpenIddict authorization request could not be retrieved.");

            var deviceId = http.Request.Query["device_id"].FirstOrDefault() ?? string.Empty;
            var html = RenderBrandedLoginHtml(
                oidRequest: oidRequest,
                username: string.Empty,
                deviceId: deviceId,
                errorMessage: null);

            return Results.Content(html, "text/html; charset=utf-8");
        }).AllowAnonymous();

        app.MapPost("/connect/authorize", async (
            HttpContext http,
            ILdapAuthService ldapAuth,
            IFieldRepository repo,
            IOpenIddictTokenManager tokenManager,
            ApiLogBackgroundQueue logQueue,
            ILoggerFactory loggerFactory,
            IConfiguration cfg,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("SizAuth");
            var oidRequest = http.GetOpenIddictServerRequest()
                ?? throw new InvalidOperationException("OpenIddict authorization request could not be retrieved.");

            var form = await http.Request.ReadFormAsync(ct);
            var username = form["username"].ToString().Trim();
            var password = form["password"].ToString();
            var deviceId = form["device_id"].ToString().Trim();
            if (string.IsNullOrWhiteSpace(deviceId))
                deviceId = http.Request.Query["device_id"].FirstOrDefault() ?? "unknown-device";

            if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
            {
                return Results.Content(
                    RenderBrandedLoginHtml(oidRequest, username, deviceId,
                        "Lütfen sicil numaranızı ve şifrenizi girin."),
                    "text/html; charset=utf-8");
            }

            // 1. Validate against Active Directory (Option B: HttpLdapCheckAuthService /api/CheckUser or Direct LDAPS)
            var ldapResult = await ldapAuth.AuthenticateAsync(username, password, ct);
            if (!ldapResult.Success)
            {
                logger.LogWarning("[AUTH] LDAP login FAILED | user={User} | device={Device} | ip={Ip} | reason={Reason}",
                    username, deviceId, http.Connection.RemoteIpAddress?.ToString(), ldapResult.ErrorMessage);
                // Persist failed login audit entry into SYSTEM_LOG (never logs password)
                logQueue.Enqueue(new SystemLogItemDto
                {
                    LogGuid = Guid.NewGuid().ToString("D"),
                    Source = "API",
                    Layer = "API",
                    LogLevel = "WARN",
                    Category = "AUTH_FAILED",
                    EventName = "LDAP_LOGIN_FAILED",
                    Message = ldapResult.ErrorMessage ?? "Sicil veya şifre hatalı.",
                    PayloadJson = JsonSerializer.Serialize(new
                    {
                        provider = cfg["Auth:Ldap:Provider"] ?? "HttpCheckService",
                        remoteIp = http.Connection.RemoteIpAddress?.ToString(),
                        userAgent = http.Request.Headers.UserAgent.ToString()
                    }),
                    Username = username,
                    DeviceId = deviceId,
                    CorrelationId = http.TraceIdentifier,
                    HttpMethod = "POST",
                    HttpPath = "/connect/authorize",
                    HttpStatusCode = StatusCodes.Status401Unauthorized,
                    OccurredAt = DateTimeOffset.UtcNow
                });

                return Results.Content(
                    RenderBrandedLoginHtml(oidRequest, username, deviceId,
                        ldapResult.ErrorMessage ?? "Sicil veya şifre hatalı."),
                    "text/html; charset=utf-8");
            }

            // 1b. Enforce SİZ Active/Passive & Allowlist policy (USER_CONFIG.IS_ACTIVE + USER_ROLE_SCOPE)
            var (accessTokenMins, refreshTokenHours, requireRegisteredUser) = await ResolveAuthPolicyAsync(repo, cfg, ct);
            var (userAllowed, denyReason) = await repo.IsUserAllowedToLoginAsync(ldapResult.Username, requireRegisteredUser, ct);
            if (!userAllowed)
            {
                logger.LogWarning("[AUTH] Login DENIED (passive/unregistered) | user={User} | device={Device} | ip={Ip} | reason={Reason}",
                    ldapResult.Username, deviceId, http.Connection.RemoteIpAddress?.ToString(), denyReason);
                logQueue.Enqueue(new SystemLogItemDto
                {
                    LogGuid = Guid.NewGuid().ToString("D"),
                    Source = "API",
                    Layer = "API",
                    LogLevel = "WARN",
                    Category = "AUTH_FAILED",
                    EventName = "USER_PASSIVE_OR_UNREGISTERED",
                    Message = denyReason ?? "ROTA erişimi pasif veya yetkisiz.",
                    PayloadJson = JsonSerializer.Serialize(new
                    {
                        requireRegisteredUser,
                        remoteIp = http.Connection.RemoteIpAddress?.ToString()
                    }),
                    Username = ldapResult.Username,
                    DeviceId = deviceId,
                    CorrelationId = http.TraceIdentifier,
                    HttpMethod = "POST",
                    HttpPath = "/connect/authorize",
                    HttpStatusCode = StatusCodes.Status403Forbidden,
                    OccurredAt = DateTimeOffset.UtcNow
                });

                return Results.Content(
                    RenderBrandedLoginHtml(oidRequest, username, deviceId,
                        denyReason ?? "ROTA hesabınız pasif durumdadır."),
                    "text/html; charset=utf-8");
            }

            // Persist successful login audit entry into SYSTEM_LOG
            logQueue.Enqueue(new SystemLogItemDto
            {
                LogGuid = Guid.NewGuid().ToString("D"),
                Source = "API",
                Layer = "API",
                LogLevel = "INFO",
                Category = "AUTH_SUCCESS",
                EventName = "LDAP_LOGIN_SUCCESS",
                Message = "Kurumsal giriş başarılı (OAuth 2.0 + PKCE).",
                PayloadJson = JsonSerializer.Serialize(new
                {
                    provider = cfg["Auth:Ldap:Provider"] ?? "HttpCheckService",
                    remoteIp = http.Connection.RemoteIpAddress?.ToString()
                }),
                Username = ldapResult.Username,
                DeviceId = deviceId,
                CorrelationId = http.TraceIdentifier,
                HttpMethod = "POST",
                HttpPath = "/connect/authorize",
                HttpStatusCode = StatusCodes.Status200OK,
                OccurredAt = DateTimeOffset.UtcNow
            });

            // 2. Enforce 1 Active Device at a Time: revoke previous OpenIddict tokens & AUTH_SESSION rows
            var singleDevice = cfg.GetValue("Auth:SingleActiveDevice", true);
            if (singleDevice)
            {
                await foreach (var oldToken in tokenManager.FindBySubjectAsync(ldapResult.Username, ct))
                {
                    await tokenManager.TryRevokeAsync(oldToken, ct);
                }
                await repo.RevokeUserAuthSessionsAsync(ldapResult.Username, ct);
            }

            // 3. Resolve Oracle role & log new device session
            var access = await repo.GetUserAccessProfileAsync(ldapResult.Username, ct);
            logger.LogInformation("[AUTH] Login SUCCEEDED | user={User} | role={Role} | orgUnitId={OrgId} | device={Device} | ip={Ip} | singleDevice={SingleDevice}",
                ldapResult.Username, access.RoleCode, access.OrgUnitId, deviceId, http.Connection.RemoteIpAddress?.ToString(), singleDevice);
            var sessionGuid = Guid.NewGuid().ToString("D");
            var sessionExp = DateTimeOffset.UtcNow.AddHours(refreshTokenHours);
            await repo.SaveAuthSessionAsync(
                sessionGuid,
                ldapResult.Username,
                ldapResult.DisplayName ?? ldapResult.Username,
                ldapResult.PhoneNumber,
                deviceId,
                sessionExp,
                ct);

            // 4. Issue OpenIddict authorization code (PKCE verified automatically at /connect/token)
            var identity = new ClaimsIdentity(
                authenticationType: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme,
                nameType: Claims.Name,
                roleType: Claims.Role);

            identity.SetClaim(Claims.Subject, ldapResult.Username);
            identity.SetClaim(Claims.Name, ldapResult.Username);
            identity.SetClaim(Claims.Role, access.RoleCode);
            identity.SetClaim("org_unit_id", access.OrgUnitId.ToString());
            identity.SetClaim("device_id", deviceId);
            identity.SetClaim("sid", sessionGuid);

            identity.SetScopes(oidRequest.GetScopes());
            identity.SetResources("rota_api");
            identity.SetDestinations(claim => claim.Type switch
            {
                Claims.Name or Claims.Subject or Claims.Role or "org_unit_id" or "device_id" or "sid"
                    => [Destinations.AccessToken, Destinations.IdentityToken],
                _ => [Destinations.AccessToken]
            });

            var principal = new ClaimsPrincipal(identity);
            principal.SetAccessTokenLifetime(TimeSpan.FromMinutes(accessTokenMins));
            principal.SetRefreshTokenLifetime(TimeSpan.FromHours(refreshTokenHours));

            return Results.SignIn(
                principal,
                properties: null,
                authenticationScheme: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
        }).AllowAnonymous().RequireRateLimiting("auth");

        app.MapPost("/connect/token", async (
            HttpContext http,
            IFieldRepository repo,
            IConfiguration cfg,
            CancellationToken ct) =>
        {
            var oidRequest = http.GetOpenIddictServerRequest()
                ?? throw new InvalidOperationException("OpenIddict token request could not be retrieved.");

            if (oidRequest.IsAuthorizationCodeGrantType() || oidRequest.IsRefreshTokenGrantType())
            {
                var authResult = await http.AuthenticateAsync(OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
                var principal = authResult.Principal;
                if (principal is null)
                {
                    return Results.Forbid(
                        authenticationSchemes: [OpenIddictServerAspNetCoreDefaults.AuthenticationScheme],
                        properties: new AuthenticationProperties(new Dictionary<string, string?>
                        {
                            [OpenIddictServerAspNetCoreConstants.Properties.Error] = Errors.InvalidGrant,
                            [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] = "Token veya doğrulama kodu geçersiz ya da süresi dolmuş."
                        }));
                }

                // Re-verify active session & refresh latest Oracle role on every refresh
                var subject = principal.GetClaim(Claims.Subject) ?? string.Empty;
                var sid = principal.GetClaim("sid");
                if (!string.IsNullOrWhiteSpace(sid))
                {
                    var isRevoked = await repo.IsAuthSessionRevokedAsync(sid, ct);
                    if (isRevoked)
                    {
                        return Results.Forbid(
                            authenticationSchemes: [OpenIddictServerAspNetCoreDefaults.AuthenticationScheme],
                            properties: new AuthenticationProperties(new Dictionary<string, string?>
                            {
                                [OpenIddictServerAspNetCoreConstants.Properties.Error] = Errors.InvalidGrant,
                                [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] = "Oturum başka bir cihazdan giriş yapıldığı için sonlandırıldı."
                            }));
                    }
                }

                var (accessTokenMins, refreshTokenHours, requireRegisteredUser) = await ResolveAuthPolicyAsync(repo, cfg, ct);
                var (stillAllowed, denyReason) = await repo.IsUserAllowedToLoginAsync(subject, requireRegisteredUser, ct);
                if (!stillAllowed)
                {
                    return Results.Forbid(
                        authenticationSchemes: [OpenIddictServerAspNetCoreDefaults.AuthenticationScheme],
                        properties: new AuthenticationProperties(new Dictionary<string, string?>
                        {
                            [OpenIddictServerAspNetCoreConstants.Properties.Error] = Errors.InvalidGrant,
                            [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] = denyReason ?? "ROTA hesabınız pasif duruma alınmıştır."
                        }));
                }

                var access = await repo.GetUserAccessProfileAsync(subject, ct);
                var identity = new ClaimsIdentity(
                    principal.Claims,
                    authenticationType: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme,
                    nameType: Claims.Name,
                    roleType: Claims.Role);

                identity.SetClaim(Claims.Role, access.RoleCode);
                identity.SetClaim("org_unit_id", access.OrgUnitId.ToString());
                identity.SetDestinations(claim => claim.Type switch
                {
                    Claims.Name or Claims.Subject or Claims.Role or "org_unit_id" or "device_id" or "sid"
                        => [Destinations.AccessToken, Destinations.IdentityToken],
                    _ => [Destinations.AccessToken]
                });

                var refreshedPrincipal = new ClaimsPrincipal(identity);
                refreshedPrincipal.SetAccessTokenLifetime(TimeSpan.FromMinutes(accessTokenMins));
                refreshedPrincipal.SetRefreshTokenLifetime(TimeSpan.FromHours(refreshTokenHours));

                return Results.SignIn(
                    refreshedPrincipal,
                    properties: null,
                    authenticationScheme: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
            }

            return Results.BadRequest(new { error = "unsupported_grant_type" });
        }).AllowAnonymous().RequireRateLimiting("auth");

        app.MapPost("/api/v1/auth/logout", async (
            HttpContext http,
            IOpenIddictTokenManager tokenManager,
            IFieldRepository repo,
            ILoggerFactory loggerFactory,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("SizAuth");
            var username = http.User.Identity?.Name;
            if (!string.IsNullOrWhiteSpace(username))
            {
                await foreach (var tok in tokenManager.FindBySubjectAsync(username, ct))
                {
                    await tokenManager.TryRevokeAsync(tok, ct);
                }
                await repo.RevokeUserAuthSessionsAsync(username, ct);
                logger.LogInformation("[AUTH] Logout revoked tokens & sessions | user={User} | ip={Ip}",
                    username, http.Connection.RemoteIpAddress?.ToString());
            }
            return Results.Ok(new { revoked = true });
        });
    }

    private static async Task<(int AccessTokenMinutes, int RefreshTokenHours, bool RequireRegisteredUser)> ResolveAuthPolicyAsync(
        IFieldRepository repo,
        IConfiguration cfg,
        CancellationToken ct)
    {
        var fallbackAccess = cfg.GetValue("Auth:OpenIddict:AccessTokenMinutes", 30);
        var fallbackRefresh = cfg.GetValue("Auth:OpenIddict:RefreshTokenHours", cfg.GetValue("Auth:SessionValidityHours", 16));
        var fallbackRequireRegistered = cfg.GetValue("Auth:RequireRegisteredUser", true);
        try
        {
            var entries = await repo.GetAppConfigEntriesAsync(ct);
            var accessEntry = entries.FirstOrDefault(e => e.ConfigKey.Equals("AUTH_ACCESS_TOKEN_MINUTES", StringComparison.OrdinalIgnoreCase));
            var refreshEntry = entries.FirstOrDefault(e => e.ConfigKey.Equals("AUTH_REFRESH_TOKEN_HOURS", StringComparison.OrdinalIgnoreCase));
            var regEntry = entries.FirstOrDefault(e => e.ConfigKey.Equals("AUTH_REQUIRE_REGISTERED_USER", StringComparison.OrdinalIgnoreCase));

            var accessMins = accessEntry != null && int.TryParse(accessEntry.ConfigValue, out var a) ? a : fallbackAccess;
            var refreshHrs = refreshEntry != null && int.TryParse(refreshEntry.ConfigValue, out var r) ? r : fallbackRefresh;
            var requireReg = regEntry != null
                ? regEntry.ConfigValue.Equals("true", StringComparison.OrdinalIgnoreCase) || regEntry.ConfigValue == "1"
                : fallbackRequireRegistered;
            return (Math.Clamp(accessMins, 5, 240), Math.Clamp(refreshHrs, 1, 168), requireReg);
        }
        catch
        {
            return (Math.Clamp(fallbackAccess, 5, 240), Math.Clamp(fallbackRefresh, 1, 168), fallbackRequireRegistered);
        }
    }

    private static string RenderBrandedLoginHtml(OpenIddictRequest oidRequest, string username, string deviceId, string? errorMessage)
    {
        var safeUser = WebUtility.HtmlEncode(username);
        var safeErr = string.IsNullOrWhiteSpace(errorMessage)
            ? string.Empty
            : $"<div class=\"err\">{WebUtility.HtmlEncode(errorMessage)}</div>";

        // OpenIddict extracts POST /connect/authorize parameters exclusively from the form body,
        // so every OAuth/PKCE parameter must be preserved as a hidden input field.
        var hiddenInputs = new System.Text.StringBuilder();
        var hasDeviceId = false;
        foreach (var param in oidRequest.GetParameters())
        {
            if (param.Key.Equals("username", StringComparison.OrdinalIgnoreCase) ||
                param.Key.Equals("password", StringComparison.OrdinalIgnoreCase))
                continue;

            if (param.Key.Equals("device_id", StringComparison.OrdinalIgnoreCase))
                hasDeviceId = true;

            var val = param.Value.ToString() ?? string.Empty;
            hiddenInputs.Append($"<input type=\"hidden\" name=\"{WebUtility.HtmlEncode(param.Key)}\" value=\"{WebUtility.HtmlEncode(val)}\" />\n");
        }
        if (!hasDeviceId && !string.IsNullOrWhiteSpace(deviceId))
        {
            hiddenInputs.Append($"<input type=\"hidden\" name=\"device_id\" value=\"{WebUtility.HtmlEncode(deviceId)}\" />\n");
        }
        var hiddenFieldsHtml = hiddenInputs.ToString();

        return $$"""
            <!DOCTYPE html>
            <html lang="tr">
            <head>
              <meta charset="UTF-8" />
              <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
              <title>ROTA — Kurumsal Giriş</title>
              <style>
                * { box-sizing: border-box; }
                body {
                  margin: 0; min-height: 100vh;
                  display: flex; align-items: center; justify-content: center;
                  background: radial-gradient(circle at top, #13223a 0%, #0b1220 65%);
                  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
                  color: #f8fafc; padding: 20px;
                }
                .card {
                  width: 100%; max-width: 400px;
                  background: rgba(17, 24, 39, 0.94);
                  border: 1px solid #334155; border-radius: 20px;
                  padding: 28px 24px;
                  box-shadow: 0 18px 42px rgba(0,0,0,0.55);
                }
                .brand { text-align: center; margin-bottom: 22px; }
                .logo {
                  width: 68px; height: 68px; border-radius: 18px;
                  background: linear-gradient(135deg, #0284c7, #06b6d4);
                  display: inline-flex; align-items: center; justify-content: center;
                  font-size: 24px; font-weight: 900; color: #fff;
                  box-shadow: 0 6px 18px rgba(2,132,199,0.45);
                  margin-bottom: 10px;
                }
                h1 { margin: 0; font-size: 21px; font-weight: 800; }
                .sub { margin: 4px 0 0; font-size: 12.5px; color: #94a3b8; }
                .badge {
                  display: inline-block; margin-top: 10px; padding: 4px 10px;
                  border-radius: 999px; font-size: 11px; font-weight: 700;
                  background: rgba(16,185,129,0.16); color: #34d399;
                  border: 1px solid rgba(16,185,129,0.4);
                }
                .field { margin-bottom: 14px; }
                label { display: block; font-size: 12px; font-weight: 700; color: #cbd5e1; margin-bottom: 6px; }
                input[type="text"], input[type="password"] {
                  width: 100%; height: 46px; padding: 0 14px;
                  border-radius: 12px; border: 1px solid #334155;
                  background: #0f172a; color: #f8fafc; font-size: 14px; outline: none;
                }
                input:focus { border-color: #38bdf8; }
                .btn {
                  width: 100%; height: 48px; border: none; border-radius: 12px;
                  background: linear-gradient(135deg, #0284c7, #0369a1);
                  color: #fff; font-size: 15px; font-weight: 700; cursor: pointer;
                  margin-top: 6px;
                }
                .err {
                  background: rgba(239,68,68,0.16); border: 1px solid rgba(239,68,68,0.45);
                  color: #fca5a5; padding: 10px 12px; border-radius: 10px;
                  font-size: 12.5px; margin-bottom: 14px;
                }
                .foot { text-align: center; margin-top: 16px; font-size: 11px; color: #64748b; }
              </style>
            </head>
            <body>
              <div class="card">
                <div class="brand">
                  <div class="logo">ROTA</div>
                  <h1>ROTA</h1>
                  <p class="sub">Kurumsal Active Directory Girişi</p>
                  <span class="badge">OAuth 2.0 + PKCE Güvenli Oturum</span>
                </div>
                {{safeErr}}
                <form method="post" action="/connect/authorize">
                  {{hiddenFieldsHtml}}
                  <div class="field">
                    <label for="username">Sicil No / Kullanıcı Adı</label>
                    <input id="username" name="username" type="text" value="{{safeUser}}" placeholder="Örn: 1234567" autocomplete="username" autocapitalize="none" required autofocus />
                  </div>
                  <div class="field">
                    <label for="password">Şifre</label>
                    <input id="password" name="password" type="password" autocomplete="current-password" required />
                  </div>
                  <button type="submit" class="btn">Giriş Yap</button>
                </form>
                <div class="foot">Tek aktif cihaz politikası geçerlidir • OAuth 2.0 / OpenIddict</div>
              </div>
            </body>
            </html>
            """;
    }
}
