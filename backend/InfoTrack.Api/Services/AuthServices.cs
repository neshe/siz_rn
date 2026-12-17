using System.DirectoryServices.Protocols;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using InfoTrack.Api.Models;
using InfoTrack.Api.Repositories;
using Microsoft.IdentityModel.Tokens;

namespace InfoTrack.Api.Services;

public record LdapUserResult(bool Success, string Username, string? DisplayName, string? PhoneNumber, string? ErrorMessage);

public interface ILdapAuthService
{
    Task<LdapUserResult> AuthenticateAsync(string username, string password, CancellationToken ct = default);
}

public interface ISmsSender
{
    Task SendOtpAsync(string phoneNumber, string otpCode, CancellationToken ct = default);
}

/// <summary>
/// Real LDAP bind authenticator using System.DirectoryServices.Protocols (cross-platform .NET 10).
/// </summary>
public sealed class LdapAuthService(IConfiguration configuration, ILogger<LdapAuthService> logger) : ILdapAuthService
{
    public Task<LdapUserResult> AuthenticateAsync(string username, string password, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
            return Task.FromResult(new LdapUserResult(false, username, null, null, "Username and password are required."));

        var host = configuration["Auth:Ldap:Host"] ?? "localhost";
        var port = configuration.GetValue("Auth:Ldap:Port", 389);
        var useSsl = configuration.GetValue("Auth:Ldap:UseSsl", false);
        var domainPrefix = configuration["Auth:Ldap:DomainPrefix"] ?? "";
        var baseDn = configuration["Auth:Ldap:BaseDn"] ?? "";
        var phoneAttr = configuration["Auth:Ldap:PhoneAttribute"] ?? "mobile";

        try
        {
            var identifier = new LdapDirectoryIdentifier(host, port);
            using var connection = new LdapConnection(identifier)
            {
                AuthType = AuthType.Basic
            };
            connection.SessionOptions.ProtocolVersion = 3;
            connection.SessionOptions.SecureSocketLayer = useSsl;

            var bindUser = string.IsNullOrEmpty(domainPrefix) ? username : $"{domainPrefix}{username}";
            connection.Credential = new NetworkCredential(bindUser, password);
            connection.Bind();

            string? phone = null;
            string? displayName = username;
            if (!string.IsNullOrWhiteSpace(baseDn))
            {
                var safeUser = username.Replace("\\", "\\5c").Replace("*", "\\2a").Replace("(", "\\28").Replace(")", "\\29");
                var searchReq = new SearchRequest(baseDn, $"(|(sAMAccountName={safeUser})(uid={safeUser}))", SearchScope.Subtree, "displayName", phoneAttr);
                if (connection.SendRequest(searchReq) is SearchResponse resp && resp.Entries.Count > 0)
                {
                    var entry = resp.Entries[0];
                    if (entry.Attributes.Contains("displayName"))
                        displayName = entry.Attributes["displayName"][0]?.ToString();
                    if (entry.Attributes.Contains(phoneAttr))
                        phone = entry.Attributes[phoneAttr][0]?.ToString();
                }
            }

            return Task.FromResult(new LdapUserResult(true, username, displayName, phone ?? "+0000000000", null));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "LDAP authentication failed for user {Username}", username);
            return Task.FromResult(new LdapUserResult(false, username, null, null, "Invalid LDAP credentials or directory unreachable."));
        }
    }
}

/// <summary>
/// Logging SMS sender stub. Replace with your corporate SMS gateway HTTP client in production.
/// </summary>
public sealed class LoggingSmsSender(ILogger<LoggingSmsSender> logger) : ISmsSender
{
    public Task SendOtpAsync(string phoneNumber, string otpCode, CancellationToken ct = default)
    {
        logger.LogInformation("[SMS-GATEWAY-STUB] Sending OTP {OtpCode} to {PhoneNumber}", otpCode, phoneNumber);
        return Task.CompletedTask;
    }
}

public sealed class AuthWorkflowService(
    ILdapAuthService ldapAuth,
    ISmsSender smsSender,
    IFieldRepository repository,
    IConfiguration configuration,
    IHostEnvironment environment)
{
    public async Task<(bool Success, LdapLoginResponseDto? Response, string? Error)> StartLdapLoginAsync(
        LdapLoginRequestDto request,
        CancellationToken ct = default)
    {
        var ldapResult = await ldapAuth.AuthenticateAsync(request.Username, request.Password, ct);
        if (!ldapResult.Success)
            return (false, null, ldapResult.ErrorMessage);

        var otpCode = RandomNumberGenerator.GetInt32(100000, 999999).ToString();
        var otpId = Guid.NewGuid().ToString("D");
        var expiryMinutes = configuration.GetValue("Auth:OtpExpiryMinutes", 5);
        var expiresAt = DateTimeOffset.UtcNow.AddMinutes(expiryMinutes);
        var phone = ldapResult.PhoneNumber ?? "+0000000000";

        await repository.SaveSmsOtpAsync(otpId, request.Username, phone, HashCode(otpCode), expiresAt, ct);
        await smsSender.SendOtpAsync(phone, otpCode, ct);

        return (true, new LdapLoginResponseDto
        {
            OtpId = otpId,
            MaskedPhone = MaskPhone(phone),
            ExpiresInSeconds = expiryMinutes * 60,
            DebugOtpCode = environment.IsDevelopment() ? otpCode : null
        }, null);
    }

    public async Task<(bool Success, AuthTokenResponseDto? Response, string? Error)> VerifySmsOtpAsync(
        VerifySmsRequestDto request,
        CancellationToken ct = default)
    {
        var rawConfigs = await repository.GetAppConfigEntriesAsync(ct);
        var typedCfg = ConfigMapper.ToTypedConfig(rawConfigs, configuration);
        var maxAttempts = Math.Max(1, typedCfg.AuthMaxOtpAttempts);
        var validityHours = configuration.GetValue("Auth:SessionValidityHours", 16);
        var sessionGuid = Guid.NewGuid().ToString("D");

        // Part 5: Atomic PL/SQL OTP verification (SELECT ... FOR UPDATE) + session creation
        var (status, _, expiresAt) = await repository.VerifySmsOtpAtomicAsync(
            request.OtpId,
            request.Username,
            HashCode(request.Code),
            request.DeviceId,
            sessionGuid,
            validityHours,
            maxAttempts,
            ct);

        switch (status)
        {
            case "NOT_FOUND":
                return (false, null, "OTP session not found.");
            case "ALREADY_USED":
                return (false, null, "OTP has already been used.");
            case "EXPIRED":
                return (false, null, "OTP has expired.");
            case "TOO_MANY_ATTEMPTS":
                return (false, null, "Too many failed OTP attempts.");
            case "INVALID_CODE":
                return (false, null, "Invalid verification code.");
            case "OK":
                break;
            default:
                return (false, null, "OTP verification failed.");
        }

        var effectiveExpires = expiresAt ?? DateTimeOffset.UtcNow.AddHours(validityHours);
        var token = GenerateJwt(request.Username, sessionGuid, effectiveExpires);
        return (true, new AuthTokenResponseDto
        {
            AccessToken = token,
            SessionGuid = sessionGuid,
            Username = request.Username,
            ExpiresAtUtc = effectiveExpires
        }, null);
    }

    private string GenerateJwt(string username, string sessionGuid, DateTimeOffset expiresAt)
    {
        var key = configuration["Auth:JwtSigningKey"] ?? "CHANGE_THIS_TO_A_SECURE_32_BYTE_MINIMUM_SECRET_KEY_FOR_PROD!";
        var issuer = configuration["Auth:JwtIssuer"] ?? "InfoTrack.Api";
        var audience = configuration["Auth:JwtAudience"] ?? "InfoTrack.Android";

        var securityKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key));
        var credentials = new SigningCredentials(securityKey, SecurityAlgorithms.HmacSha256);

        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, username),
            new Claim(ClaimTypes.Name, username),
            new Claim("sid", sessionGuid)
        };

        var jwt = new JwtSecurityToken(
            issuer: issuer,
            audience: audience,
            claims: claims,
            expires: expiresAt.UtcDateTime,
            signingCredentials: credentials);

        return new JwtSecurityTokenHandler().WriteToken(jwt);
    }

    private static string HashCode(string code)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(code.Trim()));
        return Convert.ToHexString(bytes);
    }

    private static string MaskPhone(string phone)
    {
        if (phone.Length <= 4) return "****";
        return new string('*', phone.Length - 4) + phone[^4..];
    }
}
