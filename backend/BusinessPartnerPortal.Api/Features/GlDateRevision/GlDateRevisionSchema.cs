using BusinessPartnerPortal.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace BusinessPartnerPortal.Api.Features.GlDateRevision;

/// <summary>
/// Applies the idempotent column additions from Sql/20261112_gl_date_revision_integration.sql at startup,
/// so a missing run of that script no longer breaks the GL Date Revision pages.
/// Failures are logged and never stop the application (for example when the DB user may not ALTER tables).
/// </summary>
public static class GlDateRevisionSchema
{
    private const string Sql = @"
ALTER TABLE gl_date_revision_items
  ADD COLUMN IF NOT EXISTS attempt_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS correlation_id text NULL,
  ADD COLUMN IF NOT EXISTS adapter_status text NULL,
  ADD COLUMN IF NOT EXISTS adapter_message text NULL,
  ADD COLUMN IF NOT EXISTS verified_gl_date date NULL;
ALTER TABLE gl_date_revision_audit
  ADD COLUMN IF NOT EXISTS item_id uuid NULL,
  ADD COLUMN IF NOT EXISTS correlation_id text NULL;
CREATE INDEX IF NOT EXISTS ix_gl_revision_audit_request ON gl_date_revision_audit(request_id, created_at);";

    public static async Task EnsureAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("GlDateRevisionSchema");
        try
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.ExecuteSqlRawAsync(Sql);

            // The approver role required by the GL Date approval endpoints. Created once if missing.
            if (!await db.Roles.AnyAsync(r => r.Code == "FINANCE_HEAD" || r.Code == "HEAD_OF_FINANCE"))
            {
                db.Roles.Add(new BusinessPartnerPortal.Api.Domain.Role
                {
                    Id = Guid.NewGuid(),
                    Code = "FINANCE_HEAD",
                    Name = "Finance Head",
                    IsActive = true
                });
                await db.SaveChangesAsync();
                logger.LogInformation("Created role FINANCE_HEAD.");
            }
            logger.LogInformation("GL Date Revision schema is up to date.");
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Could not apply GL Date Revision schema updates. Run Sql/20261112_gl_date_revision_integration.sql manually.");
        }
    }
}
