using Microsoft.EntityFrameworkCore;
using OpenIddict.EntityFrameworkCore.Models;

namespace InfoTrack.Api.Auth;

/// <summary>
/// Dedicated EF Core DbContext ONLY for OpenIddict's 4 OAuth 2.0 tables
/// (OPENIDDICT_APPLICATIONS, OPENIDDICT_AUTHORIZATIONS, OPENIDDICT_SCOPES, OPENIDDICT_TOKENS).
/// All business tables remain 100% Dapper + Oracle PL/SQL (PKG_FIELD_TRACK).
/// </summary>
public sealed class OpenIddictDbContext(
    DbContextOptions<OpenIddictDbContext> options,
    IConfiguration? configuration = null) : DbContext(options)
{
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        var schemaName = configuration?["Database:SchemaName"]?.Trim();
        if (!string.IsNullOrWhiteSpace(schemaName))
        {
            modelBuilder.HasDefaultSchema(schemaName.ToUpperInvariant());
        }

        modelBuilder.UseOpenIddict();

        modelBuilder.Entity<OpenIddictEntityFrameworkCoreApplication>().ToTable("OPENIDDICT_APPLICATIONS");
        modelBuilder.Entity<OpenIddictEntityFrameworkCoreAuthorization>().ToTable("OPENIDDICT_AUTHORIZATIONS");
        modelBuilder.Entity<OpenIddictEntityFrameworkCoreScope>().ToTable("OPENIDDICT_SCOPES");
        modelBuilder.Entity<OpenIddictEntityFrameworkCoreToken>().ToTable("OPENIDDICT_TOKENS");
    }
}
