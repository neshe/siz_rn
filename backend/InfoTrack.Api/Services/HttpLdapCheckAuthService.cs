using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace InfoTrack.Api.Services;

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
/// Option B Gateway client for the internal Windows-only ldapcheckservice:
///   - Calls POST {Auth:LdapCheck:BaseUrl}/api/CheckUser with Basic Auth
///   - Base64-encodes the password (required by DTOUser.EncodedPassword)
///   - Always inspects JSON `code` (service returns HTTP 200 even on failure)
///   - Maps failures to a generic user-facing message so raw AD COMException text is never leaked
///   - Enforces a 10s HttpClient timeout so slow AD binds cannot hang API threads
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
        var checkPath = "/" + (configuration["Auth:LdapCheck:CheckUserPath"] ?? "/api/CheckUser").Trim().TrimStart('/');
        var svcUser = configuration["Auth:LdapCheck:UserName"] ?? string.Empty;
        var svcPass = configuration["Auth:LdapCheck:Password"] ?? string.Empty;

        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            logger.LogError("Auth:LdapCheck:BaseUrl is not configured.");
            return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisi yapılandırılmamış.");
        }

        try
        {
            // Send Identity + Username (same sicil) + Base64-encoded Password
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
                logger.LogWarning("ldapcheckservice returned HTTP {Status} for identity={Identity}", (int)resp.StatusCode, cleanIdentity);
                return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisine erişilemedi.");
            }

            // Always HTTP 200 — verdict is inside JSON `code` (200 = ok, 100 = failure)
            LdapCheckUserResponse? result;
            try
            {
                result = JsonSerializer.Deserialize<LdapCheckUserResponse>(body, JsonOpts);
            }
            catch (Exception parseEx)
            {
                logger.LogWarning(parseEx, "Failed to parse ldapcheckservice response for identity={Identity}", cleanIdentity);
                return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama yanıtı geçersiz.");
            }

            if (result is null || result.Code != 200)
            {
                // Log raw AD/validation message server-side only; return generic message to browser
                logger.LogInformation("ldapcheckservice rejected identity={Identity} with code={Code}, message={Message}",
                    cleanIdentity, result?.Code, result?.Message);
                return new LdapUserResult(false, cleanIdentity, null, null, "Sicil veya şifre hatalı.");
            }

            return new LdapUserResult(true, cleanIdentity, cleanIdentity, null, null);
        }
        catch (TaskCanceledException)
        {
            logger.LogWarning("ldapcheckservice timed out for identity={Identity}", cleanIdentity);
            return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisi zaman aşımına uğradı.");
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "ldapcheckservice call failed for identity={Identity}", cleanIdentity);
            return new LdapUserResult(false, cleanIdentity, null, null, "Kimlik doğrulama servisine bağlanılamadı.");
        }
    }

    public async Task<(bool IsUp, string? Response, string? Error)> CheckServiceIsUpAsync(CancellationToken ct = default)
    {
        var baseUrl = (configuration["Auth:LdapCheck:BaseUrl"] ?? string.Empty).Trim().TrimEnd('/');
        var statusPath = "/" + (configuration["Auth:LdapCheck:ServiceIsUpPath"] ?? "/api/ServiceIsUp").Trim().TrimStart('/');
        if (string.IsNullOrWhiteSpace(baseUrl))
            return (false, null, "Auth:LdapCheck:BaseUrl tanımlı değil.");

        try
        {
            using var client = httpClientFactory.CreateClient("LdapCheck");
            using var resp = await client.GetAsync($"{baseUrl}{statusPath}", ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            return (resp.IsSuccessStatusCode, body.Trim(), resp.IsSuccessStatusCode ? null : $"HTTP {(int)resp.StatusCode}");
        }
        catch (Exception ex)
        {
            return (false, null, ex.Message);
        }
    }
}
