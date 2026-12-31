using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace InfoTrack.Auth.Services;

public sealed record LdapUserResult(
    bool Success,
    string Username,
    string? DisplayName,
    string? PhoneNumber,
    string? ErrorMessage);

public interface ILdapAuthService
{
    Task<LdapUserResult> AuthenticateAsync(string username, string password, CancellationToken ct = default);
}

internal sealed class LdapCheckUserRequest
{
    [JsonPropertyName("Identity")]
    public string Identity { get; set; } = string.Empty;

    [JsonPropertyName("Username")]
    public string Username { get; set; } = string.Empty;

    [JsonPropertyName("Password")]
    public string Password { get; set; } = string.Empty;
}

internal sealed class LdapCheckUserResponse
{
    [JsonPropertyName("Code")]
    public int Code { get; set; }

    [JsonPropertyName("Message")]
    public string? Message { get; set; }

    [JsonPropertyName("Token")]
    public string? Token { get; set; }

    [JsonPropertyName("UserId")]
    public long? UserId { get; set; }
}

/// <summary>
/// Calls internal corporate LDAP check service (POST /api/GetTokenForStok) with Base64-encoded password.
/// Only hosted inside InfoTrack.Auth; InfoTrack.Api never has LDAP network access or credentials.
/// </summary>
public sealed class HttpLdapCheckAuthService(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration,
    ILogger<HttpLdapCheckAuthService> logger) : ILdapAuthService
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public async Task<LdapUserResult> AuthenticateAsync(string username, string password, CancellationToken ct = default)
    {
        var cleanIdentity = (username ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(cleanIdentity) || string.IsNullOrEmpty(password))
        {
            return new LdapUserResult(false, cleanIdentity, null, null, "Sicil ve şifre gereklidir.");
        }

        var baseUrl = (configuration["Auth:LdapCheck:BaseUrl"] ?? string.Empty).Trim().TrimEnd('/');
        var checkPath = "/" + (configuration["Auth:LdapCheck:CheckUserPath"] ?? "/api/GetTokenForStok").Trim().TrimStart('/');
        var svcUser = configuration["Auth:LdapCheck:UserName"] ?? string.Empty;
        var svcPass = configuration["Auth:LdapCheck:Password"] ?? string.Empty;

        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            logger.LogError("Auth:LdapCheck:BaseUrl is not configured.");
            return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisi yapılandırılmamış.");
        }

        try
        {
            var payload = new LdapCheckUserRequest
            {
                Identity = cleanIdentity,
                Username = cleanIdentity,
                Password = Convert.ToBase64String(Encoding.UTF8.GetBytes(password))
            };

            using var client = httpClientFactory.CreateClient("LdapCheck");
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}{checkPath}")
            {
                Content = new StringContent(JsonSerializer.Serialize(payload, JsonOpts), Encoding.UTF8, "application/json")
            };

            if (!string.IsNullOrWhiteSpace(svcUser))
            {
                var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{svcUser}:{svcPass}"));
                req.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
            }

            using var resp = await client.SendAsync(req, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);

            if (!resp.IsSuccessStatusCode)
            {
                logger.LogWarning("LDAP service returned HTTP {Status} for identity={Identity}", (int)resp.StatusCode, cleanIdentity);
                return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisine erişilemedi.");
            }

            var result = JsonSerializer.Deserialize<LdapCheckUserResponse>(body, JsonOpts);
            if (result is null || result.Code != 200)
            {
                logger.LogInformation("LDAP service rejected identity={Identity} code={Code}", cleanIdentity, result?.Code);
                return new LdapUserResult(false, cleanIdentity, null, null, "Sicil veya şifre hatalı.");
            }

            return new LdapUserResult(true, cleanIdentity, cleanIdentity, null, null);
        }
        catch (TaskCanceledException)
        {
            return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisi zaman aşımına uğradı.");
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "LDAP service call failed for identity={Identity}", cleanIdentity);
            return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisine bağlanılamadı.");
        }
    }
}
