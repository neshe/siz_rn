using System.Net;
using System.Security.Claims;
using System.Text.Json;
using InfoTrack.Auth.Services;
using Microsoft.AspNetCore;
using Microsoft.AspNetCore.Authentication;
using OpenIddict.Abstractions;
using OpenIddict.Server.AspNetCore;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace InfoTrack.Auth;

/// <summary>
/// Standalone OAuth 2.0 + PKCE endpoints hosted in InfoTrack.Auth:
///   - GET/POST /connect/authorize : Clean branded Turkish login page (no underlying tech names exposed)
///   - POST     /connect/token     : Authorization Code (PKCE) & Rotating Refresh Token exchange
///   - POST     /connect/revoke-session : Explicit logout revoking all active tokens for user
/// </summary>
public static class OpenIddictEndpoints
{
    public static void MapOpenIddictAuthEndpoints(this WebApplication app)
    {
        app.MapGet("/connect/authorize", (HttpContext http) =>
        {
            ApplyLoginSecurityHeaders(http);
            var oidRequest = http.GetOpenIddictServerRequest()
                ?? throw new InvalidOperationException("Authorization request could not be retrieved.");

            var deviceId = http.Request.Query["device_id"].FirstOrDefault() ?? string.Empty;
            var html = RenderBrandedLoginHtml(oidRequest, string.Empty, deviceId, null);
            return Results.Content(html, "text/html; charset=utf-8");
        }).AllowAnonymous();

        app.MapPost("/connect/authorize", async (
            HttpContext http,
            ILdapAuthService ldapAuth,
            AuthOracleRepository authRepo,
            IOpenIddictTokenManager tokenManager,
            ILoggerFactory loggerFactory,
            IConfiguration cfg,
            CancellationToken ct) =>
        {
            ApplyLoginSecurityHeaders(http);
            var logger = loggerFactory.CreateLogger("RotaAuth");
            var oidRequest = http.GetOpenIddictServerRequest()
                ?? throw new InvalidOperationException("Authorization request could not be retrieved.");

            var form = await http.Request.ReadFormAsync(ct);
            var username = form["username"].ToString().Trim();
            var password = form["password"].ToString();
            var deviceId = form["device_id"].ToString().Trim();
            if (string.IsNullOrWhiteSpace(deviceId))
                deviceId = http.Request.Query["device_id"].FirstOrDefault() ?? "unknown-device";

            if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
            {
                return Results.Content(
                    RenderBrandedLoginHtml(oidRequest, username, deviceId, "Lütfen sicil numaranızı ve şifrenizi girin."),
                    "text/html; charset=utf-8");
            }

            // 1. Verify Sicil + Password against corporate LDAP service
            var ldapResult = await ldapAuth.AuthenticateAsync(username, password, ct);
            if (!ldapResult.Success)
            {
                logger.LogWarning("[AUTH] Login FAILED | user={User} | device={Device} | ip={Ip} | reason={Reason}",
                    username, deviceId, http.Connection.RemoteIpAddress?.ToString(), ldapResult.ErrorMessage);

                await authRepo.WriteAuditLogAsync(
                    "WARN", "AUTH_FAILED", "LOGIN_FAILED",
                    ldapResult.ErrorMessage ?? "Sicil veya şifre hatalı.",
                    username, deviceId, "/connect/authorize", 401,
                    JsonSerializer.Serialize(new { remoteIp = http.Connection.RemoteIpAddress?.ToString() }), ct);

                return Results.Content(
                    RenderBrandedLoginHtml(oidRequest, username, deviceId, ldapResult.ErrorMessage ?? "Sicil veya şifre hatalı."),
                    "text/html; charset=utf-8");
            }

            // 2. Verify user is active & has ROTA role via centralized PL/SQL PKG_FIELD_TRACK.CHECK_USER_ACCESS
            var access = await authRepo.CheckUserAccessAsync(ldapResult.Username, ct);
            if (!access.IsAllowed)
            {
                logger.LogWarning("[AUTH] Login DENIED (corporate RBAC) | user={User} | device={Device} | reason={Reason}",
                    ldapResult.Username, deviceId, access.DenyReason);

                await authRepo.WriteAuditLogAsync(
                    "WARN", "AUTH_FAILED", "USER_ACCESS_DENIED",
                    access.DenyReason ?? "ROTA erişim yetkiniz bulunmamaktadır.",
                    ldapResult.Username, deviceId, "/connect/authorize", 403,
                    JsonSerializer.Serialize(new { remoteIp = http.Connection.RemoteIpAddress?.ToString() }), ct);

                return Results.Content(
                    RenderBrandedLoginHtml(oidRequest, username, deviceId, access.DenyReason ?? "ROTA erişim yetkiniz bulunmamaktadır."),
                    "text/html; charset=utf-8");
            }

            var policy = await authRepo.ResolveAuthPolicyAsync(cfg, ct);

            // 3. Enforce 1 Active Device at a Time
            var singleDevice = cfg.GetValue("Auth:SingleActiveDevice", true);
            if (singleDevice)
            {
                await RevokeAllUserTokensAsync(tokenManager, ldapResult.Username, ct);
            }

            await authRepo.WriteAuditLogAsync(
                "INFO", "AUTH_SUCCESS", "LOGIN_SUCCESS",
                "Kurumsal giriş başarılı.",
                ldapResult.Username, deviceId, "/connect/authorize", 200,
                JsonSerializer.Serialize(new { remoteIp = http.Connection.RemoteIpAddress?.ToString(), role = access.RoleCode }), ct);

            // 4. Build ClaimsPrincipal for signed JWT Access Token
            var identity = new ClaimsIdentity(
                authenticationType: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme,
                nameType: Claims.Name,
                roleType: Claims.Role);

            identity.SetClaim(Claims.Subject, ldapResult.Username);
            identity.SetClaim(Claims.Name, ldapResult.Username);
            identity.SetClaim("display_name", access.DisplayName);
            identity.SetClaim(Claims.Role, access.RoleCode);
            identity.SetClaim("org_unit_id", access.OrgUnitId.ToString());
            identity.SetClaim("org_unit_scope", access.OrgUnitScopeType);
            identity.SetClaim("org_unit_name", access.OrgUnitName);
            var sessionExpUtc = DateTimeOffset.UtcNow.AddHours(policy.RefreshTokenHours);
            identity.SetClaim("device_id", deviceId);
            identity.SetClaim("session_exp", sessionExpUtc.ToUnixTimeSeconds().ToString());

            var principal = new ClaimsPrincipal(identity);
            var scopes = oidRequest.GetScopes();
            principal.SetScopes(scopes);
            principal.SetResources("rota_api");

            principal.SetDestinations(static claim => claim.Type switch
            {
                Claims.Name or Claims.Subject or Claims.Role or "display_name" or "org_unit_id" or "org_unit_scope" or "org_unit_name" or "device_id" or "session_exp"
                    => [Destinations.AccessToken, Destinations.IdentityToken],
                _ => [Destinations.AccessToken]
            });

            var initialAccessMins = Math.Min(policy.AccessTokenMinutes, Math.Max(1, policy.RefreshTokenHours * 60));
            principal.SetAccessTokenLifetime(TimeSpan.FromMinutes(initialAccessMins));
            principal.SetRefreshTokenLifetime(TimeSpan.FromHours(policy.RefreshTokenHours));

            logger.LogInformation(
                "[AUTH] Login SUCCEEDED | user={User} | role={Role} | scope={Scope}({SubId}) | device={Device}",
                ldapResult.Username, access.RoleCode, access.OrgUnitScopeType, access.OrgUnitId, deviceId);

            return Results.SignIn(principal, authenticationScheme: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
        }).AllowAnonymous().RequireRateLimiting("auth");

        app.MapPost("/connect/token", async (
            HttpContext http,
            AuthOracleRepository authRepo,
            IConfiguration cfg,
            ILoggerFactory loggerFactory,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("RotaAuth");
            var oidRequest = http.GetOpenIddictServerRequest()
                ?? throw new InvalidOperationException("Token request could not be retrieved.");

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
                            [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] = "Oturum süresi doldu veya başka bir cihazdan giriş yapıldı."
                        }));
                }

                var sub = principal.GetClaim(Claims.Subject) ?? principal.Identity?.Name ?? string.Empty;
                var deviceId = principal.GetClaim("device_id") ?? "unknown";
                var policy = await authRepo.ResolveAuthPolicyAsync(cfg, ct);

                // Enforce STRICT (absolute) session lifetime from initial login — never slides past RefreshTokenHours
                var nowUtc = DateTimeOffset.UtcNow;
                var sessionExpClaim = principal.GetClaim("session_exp");
                DateTimeOffset absoluteExpiryUtc = long.TryParse(sessionExpClaim, out var expUnix)
                    ? DateTimeOffset.FromUnixTimeSeconds(expUnix)
                    : nowUtc.AddHours(policy.RefreshTokenHours);

                var remaining = absoluteExpiryUtc - nowUtc;
                if (remaining <= TimeSpan.Zero)
                {
                    logger.LogInformation("[AUTH] Strict session expired | user={User} | sessionExp={Exp}", sub, absoluteExpiryUtc);
                    return Results.Forbid(
                        authenticationSchemes: [OpenIddictServerAspNetCoreDefaults.AuthenticationScheme],
                        properties: new AuthenticationProperties(new Dictionary<string, string?>
                        {
                            [OpenIddictServerAspNetCoreConstants.Properties.Error] = Errors.InvalidGrant,
                            [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] =
                                $"{policy.RefreshTokenHours} saatlik oturum süreniz doldu. Lütfen tekrar giriş yapın."
                        }));
                }

                // Re-verify corporate RBAC on every refresh so disabled/revoked users are blocked immediately
                var access = await authRepo.CheckUserAccessAsync(sub, ct);
                if (!access.IsAllowed)
                {
                    logger.LogWarning("[AUTH] Token refresh DENIED | user={User} | reason={Reason}", sub, access.DenyReason);
                    return Results.Forbid(
                        authenticationSchemes: [OpenIddictServerAspNetCoreDefaults.AuthenticationScheme],
                        properties: new AuthenticationProperties(new Dictionary<string, string?>
                        {
                            [OpenIddictServerAspNetCoreConstants.Properties.Error] = Errors.InvalidGrant,
                            [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] = access.DenyReason ?? "ROTA erişim yetkiniz pasif."
                        }));
                }

                var identity = new ClaimsIdentity(
                    authenticationType: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme,
                    nameType: Claims.Name,
                    roleType: Claims.Role);

                identity.SetClaim(Claims.Subject, sub);
                identity.SetClaim(Claims.Name, sub);
                identity.SetClaim("display_name", access.DisplayName);
                identity.SetClaim(Claims.Role, access.RoleCode);
                identity.SetClaim("org_unit_id", access.OrgUnitId.ToString());
                identity.SetClaim("org_unit_scope", access.OrgUnitScopeType);
                identity.SetClaim("org_unit_name", access.OrgUnitName);
                identity.SetClaim("device_id", deviceId);
                identity.SetClaim("session_exp", absoluteExpiryUtc.ToUnixTimeSeconds().ToString());

                var refreshedPrincipal = new ClaimsPrincipal(identity);
                refreshedPrincipal.SetScopes(principal.GetScopes());
                refreshedPrincipal.SetResources("rota_api");
                refreshedPrincipal.SetDestinations(static claim => claim.Type switch
                {
                    Claims.Name or Claims.Subject or Claims.Role or "display_name" or "org_unit_id" or "org_unit_scope" or "org_unit_name" or "device_id" or "session_exp"
                        => [Destinations.AccessToken, Destinations.IdentityToken],
                    _ => [Destinations.AccessToken]
                });
                var clampedAccessLifetime = remaining < TimeSpan.FromMinutes(policy.AccessTokenMinutes)
                    ? remaining
                    : TimeSpan.FromMinutes(policy.AccessTokenMinutes);
                refreshedPrincipal.SetAccessTokenLifetime(clampedAccessLifetime);
                refreshedPrincipal.SetRefreshTokenLifetime(remaining);

                return Results.SignIn(refreshedPrincipal, authenticationScheme: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
            }

            return Results.BadRequest(new { error = Errors.UnsupportedGrantType });
        }).AllowAnonymous().RequireRateLimiting("auth");

        app.MapPost("/connect/revoke-session", async (
            HttpContext http,
            IOpenIddictTokenManager tokenManager,
            CancellationToken ct) =>
        {
            var user = http.User.GetClaim(Claims.Subject)
                ?? http.User.Identity?.Name
                ?? http.Request.Headers["X-Test-Username"].FirstOrDefault();

            if (string.IsNullOrWhiteSpace(user))
                return Results.Unauthorized();

            var revoked = await RevokeAllUserTokensAsync(tokenManager, user.Trim(), ct);
            return Results.Ok(new { status = "revoked", username = user.Trim(), revokedTokens = revoked });
        }).AllowAnonymous();
    }

    private static void ApplyLoginSecurityHeaders(HttpContext http)
    {
        http.Response.Headers["X-Frame-Options"] = "DENY";
        http.Response.Headers["X-Content-Type-Options"] = "nosniff";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        http.Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";
        http.Response.Headers["Pragma"] = "no-cache";
        // Note: Do NOT set `form-action 'self'` here because Chrome/Edge enforce `form-action`
        // on 302 redirect targets of form POSTs, which would block redirects to `rota://callback`
        // and cross-port `admin-web` (`:30502`).
        http.Response.Headers["Content-Security-Policy"] = "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'";
    }

    private static async Task<int> RevokeAllUserTokensAsync(
        IOpenIddictTokenManager tokenManager,
        string subject,
        CancellationToken ct)
    {
        var count = 0;
        await foreach (var token in tokenManager.FindBySubjectAsync(subject, ct))
        {
            var status = await tokenManager.GetStatusAsync(token, ct);
            if (status == Statuses.Valid)
            {
                await tokenManager.TryRevokeAsync(token, ct);
                count++;
            }
        }
        return count;
    }

    private static string RenderBrandedLoginHtml(OpenIddictRequest oidRequest, string username, string deviceId, string? errorMessage)
    {
        var safeUser = WebUtility.HtmlEncode(username);
        var safeErr = string.IsNullOrWhiteSpace(errorMessage)
            ? string.Empty
            : $"<div class=\"err\">{WebUtility.HtmlEncode(errorMessage)}</div>";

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
                  <p class="sub">Kurumsal Giriş</p>
                </div>
                {{safeErr}}
                <form method="post" action="/connect/authorize">
                  {{hiddenFieldsHtml}}
                  <div class="field">
                    <label for="username">Sicil Numarası</label>
                    <input id="username" name="username" type="text" value="{{safeUser}}" placeholder="Örn: 184575" autocomplete="username" autocapitalize="none" required autofocus />
                  </div>
                  <div class="field">
                    <label for="password">Şifre</label>
                    <input id="password" name="password" type="password" autocomplete="current-password" required />
                  </div>
                  <button type="submit" class="btn">Sicil / Mail Şifresi ile Giriş</button>
                </form>
                <div class="foot">Tek aktif cihaz politikası geçerlidir</div>
              </div>
            </body>
            </html>
            """;
    }
}
