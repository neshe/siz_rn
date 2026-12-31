using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace InfoTrack.Auth;

/// <summary>
/// Manages persistent RSA-2048 X.509 signing and encryption certificates for OpenIddict.
/// Uses pure PEM files (cert .cer + private .key) loaded via RSA.ImportFromPem + CopyWithPrivateKey
/// so it NEVER touches the Windows User Profile or PKCS#12 ImportPfx (eliminating IIS
/// "CryptographicException: The system cannot find the file specified" when LoadUserProfile=false).
/// </summary>
public static class CertKeyManager
{
    public sealed record CertPair(X509Certificate2 SigningCert, X509Certificate2 EncryptionCert, string PublicSigningCerPath);

    public static CertPair LoadOrCreateCertificates(IConfiguration configuration, string contentRootPath)
    {
        var keysDir = configuration["Auth:Certificates:Directory"];
        if (string.IsNullOrWhiteSpace(keysDir))
            keysDir = Path.Combine(contentRootPath, "keys");
        else if (!Path.IsPathRooted(keysDir))
            keysDir = Path.Combine(contentRootPath, keysDir);

        Directory.CreateDirectory(keysDir);

        var signingCertPath = ResolvePath(
            configuration["Auth:Certificates:PublicSigningCerPath"],
            Path.Combine(keysDir, "signing-public.cer"),
            contentRootPath);
        var signingKeyPath = Path.Combine(keysDir, "signing-private.key");

        var encryptionCertPath = Path.Combine(keysDir, "encryption-public.cer");
        var encryptionKeyPath = Path.Combine(keysDir, "encryption-private.key");

        var signingCert = LoadOrGeneratePemPair(
            signingCertPath,
            signingKeyPath,
            "CN=ROTA Auth Signing Certificate",
            X509KeyUsageFlags.DigitalSignature);

        var encryptionCert = LoadOrGeneratePemPair(
            encryptionCertPath,
            encryptionKeyPath,
            "CN=ROTA Auth Encryption Certificate",
            X509KeyUsageFlags.KeyEncipherment | X509KeyUsageFlags.DataEncipherment);

        return new CertPair(signingCert, encryptionCert, signingCertPath);
    }

    private static string ResolvePath(string? configured, string fallback, string root)
    {
        if (string.IsNullOrWhiteSpace(configured)) return fallback;
        return Path.IsPathRooted(configured) ? configured : Path.Combine(root, configured);
    }

    private static X509Certificate2 LoadOrGeneratePemPair(
        string certPemPath,
        string keyPemPath,
        string subjectName,
        X509KeyUsageFlags keyUsage)
    {
        if (File.Exists(certPemPath) && File.Exists(keyPemPath))
        {
            var rsa = RSA.Create();
            rsa.ImportFromPem(File.ReadAllText(keyPemPath));
            using var pubCert = X509CertificateLoader.LoadCertificateFromFile(certPemPath);
            return pubCert.CopyWithPrivateKey(rsa);
        }

        var newRsa = RSA.Create(2048);
        var req = new CertificateRequest(subjectName, newRsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        req.CertificateExtensions.Add(new X509KeyUsageExtension(keyUsage, critical: true));
        req.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, false));

        var notBefore = DateTimeOffset.UtcNow.AddMinutes(-5);
        var notAfter = DateTimeOffset.UtcNow.AddYears(5);
        using var created = req.CreateSelfSigned(notBefore, notAfter);

        var certPem = created.ExportCertificatePem();
        var keyPem = newRsa.ExportPkcs8PrivateKeyPem();

        var certDir = Path.GetDirectoryName(certPemPath);
        if (!string.IsNullOrWhiteSpace(certDir)) Directory.CreateDirectory(certDir);
        File.WriteAllText(certPemPath, certPem);
        File.WriteAllText(keyPemPath, keyPem);

        using var reloadedPub = X509CertificateLoader.LoadCertificateFromFile(certPemPath);
        return reloadedPub.CopyWithPrivateKey(newRsa);
    }
}
