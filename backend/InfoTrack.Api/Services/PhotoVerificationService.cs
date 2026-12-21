using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace InfoTrack.Api.Services;

public sealed record PhotoVerificationResult(
    bool IsValid,
    string? DetectedExtension,
    string? DetectedMimeType,
    string? ComputedSha256,
    long SizeBytes,
    string? ErrorMessage);

public sealed record CbsUploadOptions(
    string BaseUrl,
    string UploadPath,
    string DownloadWithUrlPath,
    string ServiceIsUpPath,
    string AppName,
    string Username,
    string Password);

internal sealed class CbsFileRequest
{
    [JsonPropertyName("appName")]
    public string AppName { get; set; } = "siz";

    [JsonPropertyName("fileName")]
    public string FileName { get; set; } = string.Empty;

    [JsonPropertyName("fileData")]
    public string FileData { get; set; } = string.Empty;
}

internal sealed class CbsApiResult
{
    [JsonPropertyName("code")]
    public int Code { get; set; }

    [JsonPropertyName("message")]
    public string? Message { get; set; }

    [JsonPropertyName("data")]
    public string? Data { get; set; }
}

internal sealed class CbsDownloadApiResult
{
    [JsonPropertyName("code")]
    public int Code { get; set; }

    [JsonPropertyName("message")]
    public string? Message { get; set; }

    [JsonPropertyName("data")]
    public CbsFileRequest? Data { get; set; }
}

/// <summary>
/// Server-side photo/file verification & cbsUploadAPI forwarding proxy:
///   1. Enforces max file size (default 10 MB, capped at 25 MB per cbsUploadAPI limit)
///   2. Verifies real magic bytes (JPEG FF D8 FF or PNG 89 50 4E 47 0D 0A 1A 0A)
///   3. Computes SHA-256 and verifies against optional client-provided checksum
///   4. Never trusts client filename/path (always uses server-validated {photoGuid}{ext})
///   5. Forwards verified bytes to cbsUploadAPI/UploadFile as Base64 JSON with Basic Auth
///      and treats code == 100 (even on HTTP 200) as an error.
/// </summary>
public sealed class PhotoVerificationService(IHttpClientFactory httpClientFactory, ILogger<PhotoVerificationService> logger)
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public async Task<(PhotoVerificationResult Verification, byte[]? Bytes)> ReadAndVerifyAsync(
        Stream fileStream,
        string? expectedSha256,
        int maxUploadMb = 10,
        CancellationToken ct = default)
    {
        // Guard client/server side: cbsUploadAPI rejects images > 25 MB with code = 100
        var effectiveMaxMb = Math.Clamp(maxUploadMb, 1, 25);
        var maxBytes = effectiveMaxMb * 1024L * 1024L;

        using var ms = new MemoryStream();
        var buffer = new byte[81920];
        long total = 0;
        int read;
        while ((read = await fileStream.ReadAsync(buffer, ct)) > 0)
        {
            total += read;
            if (total > maxBytes)
            {
                return (new PhotoVerificationResult(false, null, null, null, total,
                    $"Dosya boyutu limiti aşıyor (maks {effectiveMaxMb} MB)."), null);
            }
            await ms.WriteAsync(buffer.AsMemory(0, read), ct);
        }

        if (total < 16)
        {
            return (new PhotoVerificationResult(false, null, null, null, total,
                "Geçersiz veya boş dosya."), null);
        }

        var data = ms.ToArray();

        // Magic-byte verification (JPEG or PNG only — automatically blocks exe/bat/dll/scripts)
        string? ext = null;
        string? mime = null;
        if (data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF)
        {
            ext = ".jpg";
            mime = "image/jpeg";
        }
        else if (data.Length >= 8 &&
                 data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47 &&
                 data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A)
        {
            ext = ".png";
            mime = "image/png";
        }

        if (ext is null)
        {
            return (new PhotoVerificationResult(false, null, null, null, total,
                "Desteklenmeyen dosya imzası. Yalnızca gerçek JPEG veya PNG fotoğraflara izin verilir."), null);
        }

        var sha256 = Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant();
        if (!string.IsNullOrWhiteSpace(expectedSha256) &&
            !string.Equals(sha256, expectedSha256.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            return (new PhotoVerificationResult(false, ext, mime, sha256, total,
                "Dosya bütünlük doğrulaması (SHA-256) başarısız."), null);
        }

        return (new PhotoVerificationResult(true, ext, mime, sha256, total, null), data);
    }

    public async Task<(bool Ok, string? RemoteUrl, string? Error)> ForwardToCbsUploadApiAsync(
        CbsUploadOptions opts,
        string photoGuid,
        byte[] verifiedBytes,
        string extension,
        CancellationToken ct = default)
    {
        try
        {
            var safeFileName = $"{photoGuid}{extension}";
            var baseUrl = opts.BaseUrl.Trim().TrimEnd('/');
            var uploadPath = "/" + opts.UploadPath.Trim().TrimStart('/');
            var endpointUrl = $"{baseUrl}{uploadPath}";

            // Convert.ToBase64String produces single-line Base64 (no newlines, equivalent to Base64.NO_WRAP)
            var payload = new CbsFileRequest
            {
                AppName = string.IsNullOrWhiteSpace(opts.AppName) ? "siz" : opts.AppName.Trim().Trim('.', '/', '\\'),
                FileName = safeFileName,
                FileData = Convert.ToBase64String(verifiedBytes)
            };

            using var client = httpClientFactory.CreateClient("FileUpload");
            using var req = new HttpRequestMessage(HttpMethod.Post, endpointUrl)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload, JsonOpts), Encoding.UTF8, "application/json")
            };

            AttachBasicAuth(req, opts.Username, opts.Password);

            using var resp = await client.SendAsync(req, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);

            if (!resp.IsSuccessStatusCode)
            {
                logger.LogWarning("cbsUploadAPI returned HTTP {Status}: {Body}", (int)resp.StatusCode, body);
                return (false, null, $"Harici dosya sunucusu hatası: HTTP {(int)resp.StatusCode}");
            }

            // cbsUploadAPI returns HTTP 200 even on failure with code == 100
            CbsApiResult? apiResult = null;
            try
            {
                apiResult = JsonSerializer.Deserialize<CbsApiResult>(body, JsonOpts);
            }
            catch (Exception parseEx)
            {
                logger.LogWarning(parseEx, "Could not parse cbsUploadAPI response JSON: {Body}", body);
                return (false, null, "Harici dosya sunucusu yanıtı ayrıştırılamadı.");
            }

            if (apiResult is null)
            {
                return (false, null, "Harici dosya sunucusundan boş yanıt alındı.");
            }

            if (apiResult.Code == 100 || (apiResult.Code != 200 && apiResult.Code != 0))
            {
                var errMsg = string.IsNullOrWhiteSpace(apiResult.Message)
                    ? $"Dosya yükleme reddedildi (code={apiResult.Code})."
                    : apiResult.Message;
                logger.LogWarning("cbsUploadAPI rejected upload for {PhotoGuid} with code={Code}: {Message}",
                    photoGuid, apiResult.Code, errMsg);
                return (false, null, errMsg);
            }

            // Persist returned relative URL (e.g. "siz/xxxx.jpg") verbatim as an opaque string for DownloadFileWithUrl / RemoveFileWithUrl
            var remoteRelativeUrl = !string.IsNullOrWhiteSpace(apiResult.Message)
                ? apiResult.Message.Trim()
                : (!string.IsNullOrWhiteSpace(apiResult.Data)
                    ? apiResult.Data.Trim()
                    : $"{payload.AppName}/{safeFileName}");

            return (true, remoteRelativeUrl, null);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to forward verified photo {PhotoGuid} to cbsUploadAPI", photoGuid);
            return (false, null, ex.Message);
        }
    }

    public async Task<(bool Ok, byte[]? Bytes, string? MimeType, string? FileName, string? Error)> DownloadFromCbsUploadApiAsync(
        CbsUploadOptions opts,
        string fileUrl,
        CancellationToken ct = default)
    {
        try
        {
            var baseUrl = opts.BaseUrl.Trim().TrimEnd('/');
            var downloadPath = "/" + opts.DownloadWithUrlPath.Trim().TrimStart('/');
            var endpointUrl = $"{baseUrl}{downloadPath}?fileUrl={Uri.EscapeDataString(fileUrl)}";

            using var client = httpClientFactory.CreateClient("FileUpload");
            using var req = new HttpRequestMessage(HttpMethod.Get, endpointUrl);
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            AttachBasicAuth(req, opts.Username, opts.Password);

            using var resp = await client.SendAsync(req, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);

            if (!resp.IsSuccessStatusCode)
            {
                logger.LogWarning("cbsUploadAPI DownloadFileWithUrl returned HTTP {Status}: {Body}", (int)resp.StatusCode, body);
                return (false, null, null, null, $"Harici dosya sunucusu hatası: HTTP {(int)resp.StatusCode}");
            }

            // IMPORTANT: cbsUploadAPI returns HTTP 200 even on failure (code == 100)
            CbsDownloadApiResult? apiResult;
            try
            {
                apiResult = JsonSerializer.Deserialize<CbsDownloadApiResult>(body, JsonOpts);
            }
            catch (Exception parseEx)
            {
                logger.LogWarning(parseEx, "Could not parse cbsUploadAPI download response: {Body}", body);
                return (false, null, null, null, "Dosya indirme yanıtı ayrıştırılamadı.");
            }

            if (apiResult is null || apiResult.Code != 200)
            {
                return (false, null, null, null, apiResult?.Message ?? "Fotoğraf sunucuda bulunamadı.");
            }

            var b64 = apiResult.Data?.FileData;
            if (string.IsNullOrWhiteSpace(b64))
            {
                return (false, null, null, null, "Fotoğraf verisi boş döndü.");
            }

            var bytes = Convert.FromBase64String(b64);
            var mime = DetectImageMimeType(bytes);
            var fileName = string.IsNullOrWhiteSpace(apiResult.Data?.FileName)
                ? "photo.jpg"
                : apiResult.Data!.FileName;

            return (true, bytes, mime, fileName, null);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to download photo from cbsUploadAPI for fileUrl={FileUrl}", fileUrl);
            return (false, null, null, null, ex.Message);
        }
    }

    public static string DetectImageMimeType(byte[] bytes)
    {
        if (bytes.Length >= 8 &&
            bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47)
            return "image/png";
        return "image/jpeg";
    }

    public async Task<(bool IsUp, string? RawResponse, string? Error)> CheckCbsServiceIsUpAsync(
        CbsUploadOptions opts,
        CancellationToken ct = default)
    {
        try
        {
            var baseUrl = opts.BaseUrl.Trim().TrimEnd('/');
            var statusPath = "/" + opts.ServiceIsUpPath.Trim().TrimStart('/');
            using var client = httpClientFactory.CreateClient("FileUpload");
            using var req = new HttpRequestMessage(HttpMethod.Get, $"{baseUrl}{statusPath}");
            AttachBasicAuth(req, opts.Username, opts.Password);

            using var resp = await client.SendAsync(req, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            return (resp.IsSuccessStatusCode, body.Trim(), resp.IsSuccessStatusCode ? null : $"HTTP {(int)resp.StatusCode}");
        }
        catch (Exception ex)
        {
            return (false, null, ex.Message);
        }
    }

    private static void AttachBasicAuth(HttpRequestMessage req, string username, string password)
    {
        if (!string.IsNullOrWhiteSpace(username))
        {
            var rawCreds = $"{username}:{password ?? string.Empty}";
            var b64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(rawCreds));
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic", b64);
        }
    }
}
