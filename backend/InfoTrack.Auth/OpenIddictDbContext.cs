using Microsoft.EntityFrameworkCore;
using OpenIddict.EntityFrameworkCore.Models;

namespace InfoTrack.Auth;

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
