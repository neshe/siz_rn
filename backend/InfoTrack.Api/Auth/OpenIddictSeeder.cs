using OpenIddict.Abstractions;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace InfoTrack.Api.Auth;

/// <summary>
/// Ensures the public PKCE mobile client ('siz-mobile') and 'siz_api' scope exist in OpenIddict on startup.
/// </summary>
public sealed class OpenIddictSeeder(
    IServiceProvider serviceProvider,
    IConfiguration configuration,
    ILogger<OpenIddictSeeder> logger) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = serviceProvider.CreateAsyncScope();
            var appManager = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
            var scopeManager = scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>();

            if (await scopeManager.FindByNameAsync("siz_api", cancellationToken) is null)
            {
                await scopeManager.CreateAsync(new OpenIddictScopeDescriptor
                {
                    Name = "siz_api",
                    DisplayName = "SİZ (Sahanın İzi) Field API",
                    Resources = { "siz_api" }
                }, cancellationToken);
            }

            const string clientId = "siz-mobile";
            var existing = await appManager.FindByClientIdAsync(clientId, cancellationToken);
            if (existing is null)
            {
                var descriptor = new OpenIddictApplicationDescriptor
                {
                    ClientId = clientId,
                    ClientType = ClientTypes.Public,
                    ConsentType = ConsentTypes.Implicit,
                    DisplayName = "SİZ Mobile (Android & iOS)",
                    RedirectUris =
                    {
                        new Uri("siz://callback"),
                        new Uri("exp://localhost:8081/--/callback"),
                    },
                    PostLogoutRedirectUris =
                    {
                        new Uri("siz://logout"),
                    },
                    Permissions =
                    {
                        Permissions.Endpoints.Authorization,
                        Permissions.Endpoints.Token,
                        Permissions.Endpoints.Revocation,
                        Permissions.Endpoints.EndSession,
                        Permissions.GrantTypes.AuthorizationCode,
                        Permissions.GrantTypes.RefreshToken,
                        Permissions.ResponseTypes.Code,
                        Permissions.Scopes.Profile,
                        Permissions.Scopes.Roles,
                        Permissions.Prefixes.Scope + Scopes.OfflineAccess,
                        Permissions.Prefixes.Scope + "siz_api",
                    },
                    Requirements =
                    {
                        Requirements.Features.ProofKeyForCodeExchange
                    }
                };

                var extraUris = configuration.GetSection("Auth:OpenIddict:ExtraRedirectUris").Get<string[]>();
                if (extraUris is not null)
                {
                    foreach (var u in extraUris)
                    {
                        if (Uri.TryCreate(u, UriKind.Absolute, out var parsed))
                            descriptor.RedirectUris.Add(parsed);
                    }
                }

                await appManager.CreateAsync(descriptor, cancellationToken);
                logger.LogInformation("Registered OpenIddict PKCE mobile client '{ClientId}'.", clientId);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "OpenIddictSeeder skipped (run database/20_migration_openiddict_and_security.sql on Oracle to create OpenIddict tables).");
        }
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
