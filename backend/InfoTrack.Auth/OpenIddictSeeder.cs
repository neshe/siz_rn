using OpenIddict.Abstractions;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace InfoTrack.Auth;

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

            if (await scopeManager.FindByNameAsync("rota_api", cancellationToken) is null)
            {
                await scopeManager.CreateAsync(new OpenIddictScopeDescriptor
                {
                    Name = "rota_api",
                    DisplayName = "ROTA Field API",
                    Resources = { "rota_api" }
                }, cancellationToken);
            }

            const string clientId = "rota-mobile";
            var existing = await appManager.FindByClientIdAsync(clientId, cancellationToken);
            if (existing is null)
            {
                var descriptor = new OpenIddictApplicationDescriptor
                {
                    ClientId = clientId,
                    ClientType = ClientTypes.Public,
                    ConsentType = ConsentTypes.Implicit,
                    DisplayName = "ROTA Mobile (Android & iOS)",
                    RedirectUris =
                    {
                        new Uri("rota://callback"),
                        new Uri("exp://localhost:8081/--/callback"),
                    },
                    PostLogoutRedirectUris =
                    {
                        new Uri("rota://logout"),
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
                        Permissions.Prefixes.Scope + "rota_api",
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

            // Register standalone Admin Web Portal PKCE client ('rota-admin')
            const string adminClientId = "rota-admin";
            var adminRedirectUris = configuration.GetSection("Auth:OpenIddict:AdminRedirectUris").Get<string[]>()
                ?? [
                    "http://localhost:8088/",
                    "http://localhost:8088/index.html",
                    "https://cbstest.turktelekom.com.tr:30502/",
                    "https://cbstest.turktelekom.com.tr:30502/index.html",
                ];

            var existingAdmin = await appManager.FindByClientIdAsync(adminClientId, cancellationToken);
            var adminDescriptor = new OpenIddictApplicationDescriptor
            {
                ClientId = adminClientId,
                ClientType = ClientTypes.Public,
                ConsentType = ConsentTypes.Implicit,
                DisplayName = "ROTA Admin Web Portal",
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
                    Permissions.Prefixes.Scope + "rota_api",
                },
                Requirements =
                {
                    Requirements.Features.ProofKeyForCodeExchange
                }
            };
            foreach (var u in adminRedirectUris)
            {
                if (Uri.TryCreate(u, UriKind.Absolute, out var parsed))
                {
                    adminDescriptor.RedirectUris.Add(parsed);
                    adminDescriptor.PostLogoutRedirectUris.Add(parsed);
                }
            }

            if (existingAdmin is null)
            {
                await appManager.CreateAsync(adminDescriptor, cancellationToken);
                logger.LogInformation("Registered OpenIddict PKCE admin web client '{ClientId}'.", adminClientId);
            }
            else
            {
                await appManager.UpdateAsync(existingAdmin, adminDescriptor, cancellationToken);
                logger.LogInformation("Updated OpenIddict PKCE admin web client '{ClientId}' redirect URIs.", adminClientId);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "OpenIddictSeeder skipped (ensure OPENIDDICT_* tables exist in Oracle).");
        }
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
