using System.Diagnostics;
using BusinessPartnerPortal.Api.Data;
using BusinessPartnerPortal.Api.Oracle;
using BusinessPartnerPortal.Api.Security;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Oracle.ManagedDataAccess.Client;

namespace BusinessPartnerPortal.Api.Features.GlDateRevision;

public static class GlDateRevisionEndpoints
{
    public sealed record CreateRevisionRequest(long[] InvoiceIds, DateOnly RevisedGlDate, string Reason);
    public sealed record DecisionRequest(string? Remarks);

    private sealed record ItemResult(Guid ItemId, long InvoiceId, string InvoiceNumber, string Status, string? Error);
    private sealed record ProcessOutcome(bool AdapterConfigured, bool BudgetExhausted, List<ItemResult> Items);

    // Items stuck in APPROVED_PROCESSING longer than this (crashed/cancelled worker) may be reclaimed. Oracle is always re-read first.
    private const int StaleProcessingMinutes = 10;
    // Total synchronous processing budget per Approve/Retry call; remaining items stay APPROVED_PENDING_INTEGRATION for Retry.
    private static readonly TimeSpan ProcessingBudget = TimeSpan.FromSeconds(150);

    public static IEndpointRouteBuilder MapGlDateRevisionEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/gl-date-revisions").RequireAuthorization();
        group.MapGet("/eligible", Eligible);
        group.MapGet("/requests", ListRequests);
        group.MapGet("/requests/{id:guid}/audit", AuditHistory);
        group.MapPost("/requests", Create);
        group.MapPost("/requests/{id:guid}/approve", Approve);
        group.MapPost("/requests/{id:guid}/reject", Reject);
        group.MapPost("/requests/{id:guid}/retry", Retry);
        return app;
    }

    private static string Correlation(HttpContext ctx)
    {
        var h = ctx.Request.Headers["X-Correlation-ID"].ToString();
        if (!string.IsNullOrWhiteSpace(h) && h.Length <= 64 && h.All(c => char.IsLetterOrDigit(c) || c is '-' or '_')) return h;
        return Activity.Current?.TraceId.ToString() ?? Guid.NewGuid().ToString("N");
    }

    private static async Task<bool> IsFinance(CurrentUser current, AppDbContext db, CancellationToken ct)
    {
        if (current.IsAdmin) return true;
        if (current.UserType != "INTERNAL") return false;
        var roles = await (from ur in db.UserRoles join r in db.Roles on ur.RoleId equals r.Id
                           where ur.UserId == current.UserId select r.Code).ToListAsync(ct);
        if (roles.Any(x => x.Equals("FINANCE", StringComparison.OrdinalIgnoreCase) ||
                           x.Equals("FINANCE_HEAD", StringComparison.OrdinalIgnoreCase) ||
                           x.Equals("HEAD_OF_FINANCE", StringComparison.OrdinalIgnoreCase))) return true;
        return (await current.GetPermissionsAsync(ct)).Contains("INVOICE.VIEW_ALL");
    }

    private static async Task<bool> IsHead(CurrentUser current, AppDbContext db, CancellationToken ct)
    {
        if (current.IsAdmin) return true;
        if (current.UserType != "INTERNAL") return false;
        return await (from ur in db.UserRoles join r in db.Roles on ur.RoleId equals r.Id
                      where ur.UserId == current.UserId &&
                            (r.Code == "FINANCE_HEAD" || r.Code == "HEAD_OF_FINANCE") select ur.UserId).AnyAsync(ct);
    }

    private static async Task<NpgsqlConnection> Pg(AppDbContext db, CancellationToken ct)
    {
        var conn = new NpgsqlConnection(db.Database.GetConnectionString());
        await conn.OpenAsync(ct);
        return conn;
    }

    // Read-only access to Oracle AP views. No AP table is ever updated by the portal.
    private static async Task<List<OracleInvoiceSnapshot>> ReadOracle(OracleOptions oracle, long[]? ids, CancellationToken ct)
    {
        // Oracle allows at most 1000 expressions in an IN list; an explicit id list is read in chunks.
        if (ids is not { Length: > 500 }) return await ReadOracleChunk(oracle, ids, ct);
        var all = new List<OracleInvoiceSnapshot>();
        foreach (var chunk in ids.Chunk(500)) all.AddRange(await ReadOracleChunk(oracle, chunk, ct));
        return [.. all.OrderByDescending(x => x.InvoiceDate).ThenByDescending(x => x.Id)];
    }

    private static async Task<List<OracleInvoiceSnapshot>> ReadOracleChunk(OracleOptions oracle, long[]? ids, CancellationToken ct)
    {
        var list = new List<OracleInvoiceSnapshot>();
        await using var conn = new OracleConnection(oracle.ConnectionString);
        await conn.OpenAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.BindByName = true;
        var filter = "";
        if (ids is { Length: > 0 })
        {
            var names = new List<string>();
            for (var i = 0; i < ids.Length; i++)
            {
                var key = "invoice" + i;
                names.Add(":" + key);
                cmd.Parameters.Add(key, OracleDbType.Int64).Value = ids[i];
            }
            filter = " AND a.invoice_id IN (" + string.Join(",", names) + ")";
        }
        cmd.CommandText = @"
SELECT a.invoice_id,a.invoice_num,a.org_id,a.set_of_books_id,a.gl_date,
       a.payment_status_flag,NVL(a.amount_paid,0),a.cancelled_date,
       (SELECT COUNT(*) FROM apps.ap_invoice_distributions_all d WHERE d.invoice_id=a.invoice_id
          AND (d.posted_flag='Y' OR d.accrual_posted_flag='Y' OR d.cash_posted_flag='Y')),
       (SELECT COUNT(*) FROM apps.ap_holds_all h WHERE h.invoice_id=a.invoice_id AND h.release_lookup_code IS NULL),
       (SELECT COUNT(*) FROM apps.ap_invoice_lines_all l WHERE l.invoice_id=a.invoice_id),
       (SELECT COUNT(*) FROM apps.ap_invoice_distributions_all d WHERE d.invoice_id=a.invoice_id),
       (SELECT COUNT(*) FROM apps.xla_transaction_entities x WHERE x.application_id=200 AND x.entity_code='AP_INVOICES' AND x.source_id_int_1=a.invoice_id
          AND EXISTS (SELECT 1 FROM apps.xla_ae_headers ah WHERE ah.application_id=x.application_id AND ah.entity_id=x.entity_id AND ah.accounting_entry_status_code IN ('F','D'))),
       (SELECT COUNT(*) FROM apps.ap_invoice_lines_all l WHERE l.invoice_id=a.invoice_id AND (l.accounting_date IS NULL OR TRUNC(l.accounting_date)<>TRUNC(a.gl_date))),
       (SELECT COUNT(*) FROM apps.ap_invoice_distributions_all d WHERE d.invoice_id=a.invoice_id AND (d.accounting_date IS NULL OR TRUNC(d.accounting_date)<>TRUNC(a.gl_date))),
       (SELECT COUNT(*) FROM apps.ap_invoice_payments_all p WHERE p.invoice_id=a.invoice_id),
       (SELECT s.vendor_name FROM apps.ap_suppliers s WHERE s.vendor_id=a.vendor_id),
       a.invoice_date,a.invoice_amount,a.invoice_currency_code,a.description,
       apps.ap_invoices_pkg.get_approval_status(a.invoice_id,a.invoice_amount,a.payment_status_flag,a.invoice_type_lookup_code)
FROM apps.ap_invoices_all a
WHERE a.payment_status_flag='N' AND NVL(a.amount_paid,0)=0 AND a.cancelled_date IS NULL
" + filter + " ORDER BY a.invoice_date DESC, a.invoice_id DESC";
        if (ids == null) cmd.CommandText = "SELECT * FROM (" + cmd.CommandText + ") WHERE ROWNUM <= 200";
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            list.Add(new OracleInvoiceSnapshot(Convert.ToInt64(reader.GetValue(0)), reader.GetString(1), Convert.ToInt64(reader.GetValue(2)),
                Convert.ToInt64(reader.GetValue(3)), reader.GetDateTime(4), reader.IsDBNull(5) ? "" : reader.GetString(5),
                Convert.ToDecimal(reader.GetValue(6)), !reader.IsDBNull(7), Convert.ToInt32(reader.GetValue(8)),
                Convert.ToInt32(reader.GetValue(9)), Convert.ToInt32(reader.GetValue(10)), Convert.ToInt32(reader.GetValue(11)),
                Convert.ToInt32(reader.GetValue(12)), Convert.ToInt32(reader.GetValue(13)), Convert.ToInt32(reader.GetValue(14)),
                Convert.ToInt32(reader.GetValue(15)),
                reader.IsDBNull(16) ? null : reader.GetString(16), reader.IsDBNull(17) ? null : reader.GetDateTime(17),
                reader.IsDBNull(18) ? null : Convert.ToDecimal(reader.GetValue(18)), reader.IsDBNull(19) ? null : reader.GetString(19),
                reader.IsDBNull(20) ? null : reader.GetString(20),
                reader.IsDBNull(21) ? null : reader.GetString(21).Trim().ToUpperInvariant()));
        return list;
    }

    // The invoice's own ledger (ap_invoices_all.set_of_books_id) must have an OPEN (not Future/Closed/Adjusting) Payables period.
    private static async Task<bool> OpenPeriod(OracleOptions oracle, long ledgerId, DateOnly date, CancellationToken ct)
    {
        await using var conn = new OracleConnection(oracle.ConnectionString);
        await conn.OpenAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.BindByName = true;
        cmd.CommandText = @"SELECT COUNT(*) FROM apps.gl_period_statuses WHERE application_id=200 AND ledger_id=:ledger
            AND NVL(adjustment_period_flag,'N')='N' AND :revisionDate BETWEEN TRUNC(start_date) AND TRUNC(end_date) AND closing_status='O'";
        cmd.Parameters.Add("ledger", OracleDbType.Int64).Value = ledgerId;
        cmd.Parameters.Add("revisionDate", OracleDbType.Date).Value = date.ToDateTime(TimeOnly.MinValue);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0;
    }

    /// <summary>
    /// Oracle invoice ids of invoices that were submitted through this portal AND were successfully created in Oracle
    /// (invoice.invoices.oracle_invoice_id set, integration_status = 'SUCCESS', not draft, not deleted).
    /// Oracle invoices without such a portal mapping (e.g. independently generated withholding tax invoices) are never eligible.
    /// </summary>
    private static async Task<HashSet<long>> PortalOracleIds(NpgsqlConnection conn, CancellationToken ct)
    {
        var set = new HashSet<long>();
        await using var cmd = new NpgsqlCommand(@"SELECT DISTINCT TRIM(oracle_invoice_id) FROM invoice.invoices
            WHERE NULLIF(TRIM(oracle_invoice_id), '') IS NOT NULL AND deleted_at IS NULL AND status <> 'DRAFT'
              AND integration_status = 'SUCCESS'", conn);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        while (await rd.ReadAsync(ct))
            if (long.TryParse(rd.GetString(0), out var id)) set.Add(id);
        return set;
    }

    private static async Task<HashSet<long>> PortalOracleIds(AppDbContext db, CancellationToken ct)
    {
        await using var conn = await Pg(db, ct);
        return await PortalOracleIds(conn, ct);
    }

    private static async Task<IResult> Eligible(CurrentUser user, AppDbContext db, OracleOptions oracle, CancellationToken ct)
    {
        if (!await IsFinance(user, db, ct)) return Results.Forbid();
        var portalIds = await PortalOracleIds(db, ct);
        var invoices = portalIds.Count == 0 ? [] : await ReadOracle(oracle, [.. portalIds], ct);
        await using var conn = await Pg(db, ct);
        await using var command = new NpgsqlCommand(@"SELECT oracle_invoice_id::bigint FROM gl_date_revision_items
            WHERE status IN ('PENDING_APPROVAL','APPROVED_PROCESSING','APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')", conn);
        var locked = new HashSet<long>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct)) locked.Add(reader.GetInt64(0));
        return Results.Ok(invoices.Where(x => !locked.Contains(x.Id) && GlDateEligibility.IsEligible(x))
            .Select(x => new { invoiceId=x.Id, invoiceNumber=x.Number, orgId=x.OrgId, ledgerId=x.LedgerId, currentGlDate=x.GlDate,
                paymentStatus="UNPAID", vendor=x.Vendor, invoiceDate=x.InvoiceDate, amount=x.Amount, currency=x.Currency, description=x.Description,
                lines=x.Lines, distributions=x.Distributions }));
    }

    private static async Task<IResult> Create(CreateRevisionRequest input, CurrentUser user, AppDbContext db, OracleOptions oracle,
        HttpContext http, ILoggerFactory loggers, CancellationToken ct)
    {
        if (!await IsFinance(user, db, ct)) return Results.Forbid();
        var log = loggers.CreateLogger("GlDateRevision");
        var correlation = Correlation(http);
        var ids = input.InvoiceIds?.Distinct().ToArray() ?? [];
        if (ids.Length is 0 or > 100 || ids.Any(x => x <= 0) || string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 2000 ||
            input.RevisedGlDate == default)
            return Results.BadRequest(new { message="Select 1-100 invoices, a revised GL Date and a reason (max 2000 characters)." });
        var portalIds = await PortalOracleIds(db, ct);
        var allowedIds = ids.Where(portalIds.Contains).ToArray();
        var invoices = allowedIds.Length == 0 ? [] : await ReadOracle(oracle, allowedIds, ct);
        var problems = new List<string>();
        foreach (var notPortal in ids.Where(x => !portalIds.Contains(x)))
            problems.Add($"Invoice ID {notPortal}: not submitted through this portal or not successfully created in Oracle");
        foreach (var missing in allowedIds.Except(invoices.Select(x => x.Id)))
            problems.Add($"Invoice ID {missing}: not found, cancelled or not UNPAID");
        foreach (var inv in invoices)
        {
            var reasons = GlDateEligibility.Reasons(inv);
            if (reasons.Count > 0) problems.Add($"{inv.Number}: {string.Join("; ", reasons)}");
        }
        if (problems.Count > 0)
            return Results.BadRequest(new { message="Ineligible invoice(s) — " + string.Join(" | ", problems.Take(5)) + (problems.Count > 5 ? $" (+{problems.Count - 5} more)" : "") });
        foreach (var ledger in invoices.Select(x => x.LedgerId).Distinct())
            if (!await OpenPeriod(oracle, ledger, input.RevisedGlDate, ct))
                return Results.BadRequest(new { message=$"Revised GL Date {input.RevisedGlDate:yyyy-MM-dd} is not in an OPEN Payables period for ledger {ledger}." });
        var id = Guid.NewGuid();
        await using var conn = await Pg(db, ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        try
        {
            await using (var cmd = new NpgsqlCommand(@"INSERT INTO gl_date_revision_requests(id,requested_by,revised_gl_date,reason)
                VALUES (@id,@user,@date,@reason)", conn, tx))
            {
                cmd.Parameters.AddWithValue("id", id);
                cmd.Parameters.AddWithValue("user", user.UserId);
                cmd.Parameters.AddWithValue("date", input.RevisedGlDate);
                cmd.Parameters.AddWithValue("reason", input.Reason.Trim());
                await cmd.ExecuteNonQueryAsync(ct);
            }
            foreach (var inv in invoices)
            {
                await using var cmd = new NpgsqlCommand(@"INSERT INTO gl_date_revision_items
                    (id,request_id,oracle_invoice_id,invoice_number,org_id,ledger_id,original_gl_date)
                    VALUES (@id,@request,@invoice,@number,@org,@ledger,@date)", conn, tx);
                cmd.Parameters.AddWithValue("id", Guid.NewGuid());
                cmd.Parameters.AddWithValue("request", id);
                cmd.Parameters.AddWithValue("invoice", inv.Id);
                cmd.Parameters.AddWithValue("number", inv.Number);
                cmd.Parameters.AddWithValue("org", inv.OrgId);
                cmd.Parameters.AddWithValue("ledger", inv.LedgerId);
                cmd.Parameters.AddWithValue("date", inv.GlDateOnly);
                await cmd.ExecuteNonQueryAsync(ct);
            }
            await Audit(conn, tx, id, user.UserId, "SUBMITTED", input.Reason.Trim(), null, correlation, ct);
            await tx.CommitAsync(ct);
            log.LogInformation("GL date revision request {RequestId} submitted by {UserId} for {Count} invoice(s) correlation {CorrelationId}", id, user.UserId, invoices.Count, correlation);
            return Results.Created($"/api/v1/gl-date-revisions/requests/{id}", new { id, status="PENDING_APPROVAL" });
        }
        catch (PostgresException e) when (e.SqlState == "23505")
        {
            await tx.RollbackAsync(ct);
            return Results.Conflict(new { message="One or more invoices already have an active revision request." });
        }
    }

    private static async Task<IResult> ListRequests(CurrentUser user, AppDbContext db, CancellationToken ct)
    {
        if (!await IsFinance(user, db, ct)) return Results.Forbid();
        var head = await IsHead(user, db, ct);
        await using var conn = await Pg(db, ct);
        await using var cmd = new NpgsqlCommand(@"SELECT r.id,r.requested_by,r.requested_at,r.revised_gl_date,r.reason,r.status,
          r.decided_at,r.rejection_remarks,i.oracle_invoice_id::bigint,i.invoice_number,i.status,i.oracle_error,i.attempt_count,i.verified_gl_date
          FROM gl_date_revision_requests r JOIN gl_date_revision_items i ON i.request_id=r.id
          WHERE (@head OR r.requested_by=@user) ORDER BY r.requested_at DESC,i.invoice_number", conn);
        cmd.Parameters.AddWithValue("head", head);
        cmd.Parameters.AddWithValue("user", user.UserId);
        var rows = new List<object>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) rows.Add(new {
            id=reader.GetGuid(0), requestedBy=reader.GetGuid(1), requestedAt=reader.GetDateTime(2),
            revisedGlDate=reader.GetFieldValue<DateOnly>(3), reason=reader.GetString(4), status=reader.GetString(5),
            decidedAt=reader.IsDBNull(6) ? (DateTime?)null : reader.GetDateTime(6),
            rejectionRemarks=reader.IsDBNull(7) ? null : reader.GetString(7),
            invoiceId=reader.GetInt64(8), invoiceNumber=reader.GetString(9), itemStatus=reader.GetString(10),
            oracleError=reader.IsDBNull(11) ? null : reader.GetString(11),
            attemptCount=reader.GetInt32(12),
            verifiedGlDate=reader.IsDBNull(13) ? (DateOnly?)null : reader.GetFieldValue<DateOnly>(13)
        });
        return Results.Ok(new { isFinanceHead=head, rows });
    }

    private static async Task<IResult> AuditHistory(Guid id, CurrentUser user, AppDbContext db, CancellationToken ct)
    {
        if (!await IsFinance(user, db, ct)) return Results.Forbid();
        var head = await IsHead(user, db, ct);
        await using var conn = await Pg(db, ct);
        await using var cmd = new NpgsqlCommand(@"SELECT a.created_at,a.actor_id,a.event_type,a.detail,a.item_id,a.correlation_id
            FROM gl_date_revision_audit a JOIN gl_date_revision_requests r ON r.id=a.request_id
            WHERE a.request_id=@id AND (@head OR r.requested_by=@user) ORDER BY a.created_at", conn);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("head", head);
        cmd.Parameters.AddWithValue("user", user.UserId);
        var events = new List<object>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) events.Add(new {
            at=reader.GetDateTime(0), actorId=reader.GetGuid(1), eventType=reader.GetString(2),
            detail=reader.IsDBNull(3) ? null : reader.GetString(3), itemId=reader.IsDBNull(4) ? (Guid?)null : reader.GetGuid(4),
            correlationId=reader.IsDBNull(5) ? null : reader.GetString(5) });
        return Results.Ok(events);
    }

    private static async Task Audit(NpgsqlConnection conn, NpgsqlTransaction? tx, Guid id, Guid actor, string action, string? detail,
        Guid? itemId, string? correlation, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand(@"INSERT INTO gl_date_revision_audit(id,request_id,actor_id,event_type,detail,item_id,correlation_id)
            VALUES (@id,@request,@actor,@action,@detail,@item,@corr)", conn, tx);
        cmd.Parameters.AddWithValue("id", Guid.NewGuid());
        cmd.Parameters.AddWithValue("request", id);
        cmd.Parameters.AddWithValue("actor", actor);
        cmd.Parameters.AddWithValue("action", action);
        cmd.Parameters.AddWithValue("detail", (object?)detail ?? DBNull.Value);
        cmd.Parameters.AddWithValue("item", (object?)itemId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("corr", (object?)correlation ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task<IResult> Reject(Guid id, DecisionRequest input, CurrentUser user, AppDbContext db, HttpContext http, CancellationToken ct)
    {
        if (!await IsHead(user, db, ct)) return Results.Forbid();
        if (string.IsNullOrWhiteSpace(input.Remarks) || input.Remarks.Length > 2000)
            return Results.BadRequest(new { message="Rejection remarks are required (max 2000 characters)." });
        await using var conn = await Pg(db, ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand(@"UPDATE gl_date_revision_requests SET status='REJECTED',
            rejection_remarks=@remarks,decided_by=@actor,decided_at=now(),updated_at=now()
            WHERE id=@id AND status='PENDING_APPROVAL'", conn, tx);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("actor", user.UserId);
        cmd.Parameters.AddWithValue("remarks", input.Remarks.Trim());
        if (await cmd.ExecuteNonQueryAsync(ct) != 1) return Results.Conflict(new { message="Request is not pending or was not found." });
        await using (var items = new NpgsqlCommand("UPDATE gl_date_revision_items SET status='REJECTED' WHERE request_id=@id", conn, tx))
        {
            items.Parameters.AddWithValue("id", id);
            await items.ExecuteNonQueryAsync(ct);
        }
        await Audit(conn, tx, id, user.UserId, "REJECTED", input.Remarks.Trim(), null, Correlation(http), ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new { status="REJECTED", message="Request rejected." });
    }

    private static async Task<IResult> Approve(Guid id, CurrentUser user, AppDbContext db, OracleOptions oracle,
        IConfiguration configuration, IHttpClientFactory httpFactory, ILoggerFactory loggers, HttpContext http, CancellationToken ct)
    {
        if (!await IsHead(user, db, ct)) return Results.Forbid();
        var correlation = Correlation(http);
        await using var conn = await Pg(db, ct);
        await using (var tx = await conn.BeginTransactionAsync(ct))
        {
            await using var cmd = new NpgsqlCommand(@"UPDATE gl_date_revision_requests
                SET status='APPROVED_PENDING_INTEGRATION',decided_by=@actor,decided_at=now(),updated_at=now()
                WHERE id=@id AND status='PENDING_APPROVAL'", conn, tx);
            cmd.Parameters.AddWithValue("id", id);
            cmd.Parameters.AddWithValue("actor", user.UserId);
            if (await cmd.ExecuteNonQueryAsync(ct) != 1) return Results.Conflict(new { message="Request is not pending or was not found." });
            await using (var items = new NpgsqlCommand("UPDATE gl_date_revision_items SET status='APPROVED_PENDING_INTEGRATION' WHERE request_id=@id AND status='PENDING_APPROVAL'", conn, tx))
            {
                items.Parameters.AddWithValue("id", id);
                await items.ExecuteNonQueryAsync(ct);
            }
            await Audit(conn, tx, id, user.UserId, "APPROVED", null, null, correlation, ct);
            await tx.CommitAsync(ct);
        }
        loggers.CreateLogger("GlDateRevision").LogInformation("GL date revision request {RequestId} approved by {UserId} correlation {CorrelationId}", id, user.UserId, correlation);
        return await ProcessAndRespond(id, user.UserId, correlation, conn, oracle, configuration, httpFactory, loggers, ct);
    }

    private static async Task<IResult> Retry(Guid id, CurrentUser user, AppDbContext db, OracleOptions oracle,
        IConfiguration configuration, IHttpClientFactory httpFactory, ILoggerFactory loggers, HttpContext http, CancellationToken ct)
    {
        if (!await IsHead(user, db, ct)) return Results.Forbid();
        var correlation = Correlation(http);
        await using var conn = await Pg(db, ct);
        await using (var check = new NpgsqlCommand("SELECT status FROM gl_date_revision_requests WHERE id=@id", conn))
        {
            check.Parameters.AddWithValue("id", id);
            var current = (await check.ExecuteScalarAsync(ct))?.ToString();
            if (current is not ("APPROVED_PENDING_INTEGRATION" or "UPDATE_FAILED" or "APPROVED_PROCESSING"))
                return Results.Conflict(new { message = current == null ? "Request not found." : $"Request is {current}; only approved requests awaiting Oracle, failed or stale-processing requests can be retried." });
        }
        await Audit(conn, null, id, user.UserId, "RETRY_REQUESTED", null, null, correlation, ct);
        return await ProcessAndRespond(id, user.UserId, correlation, conn, oracle, configuration, httpFactory, loggers, ct);
    }

    private static async Task<IResult> ProcessAndRespond(Guid id, Guid actor, string correlation, NpgsqlConnection conn, OracleOptions oracle,
        IConfiguration configuration, IHttpClientFactory httpFactory, ILoggerFactory loggers, CancellationToken ct)
    {
        var outcome = await Process(id, actor, correlation, conn, oracle, configuration, httpFactory, loggers, ct);
        string requestStatus;
        await using (var cmd = new NpgsqlCommand("SELECT status FROM gl_date_revision_requests WHERE id=@id", conn))
        {
            cmd.Parameters.AddWithValue("id", id);
            requestStatus = (await cmd.ExecuteScalarAsync(CancellationToken.None))?.ToString() ?? "UNKNOWN";
        }
        var failed = outcome.Items.Count(x => x.Status == "UPDATE_FAILED");
        var updated = outcome.Items.Count(x => x.Status == "UPDATED");
        var message = !outcome.AdapterConfigured
            ? "Approved, but the Oracle update adapter is not configured. The request stays 'Approved – Awaiting Oracle'; nothing was updated in Oracle."
            : requestStatus == "UPDATED" ? $"Approved. Oracle confirmed the new GL Date for {updated} invoice(s)."
            : outcome.BudgetExhausted ? $"Approved. {updated} confirmed, {failed} failed; remaining invoices are still awaiting Oracle — use Retry."
            : failed > 0 ? $"Approved, but the Oracle update failed for {failed} invoice(s) ({updated} confirmed). See Request History for the Oracle error."
            : $"Approved. {updated} confirmed; other invoices are still awaiting Oracle.";
        return Results.Ok(new { requestId=id, status=requestStatus, adapterConfigured=outcome.AdapterConfigured, message,
            items=outcome.Items.Select(x => new { invoiceId=x.InvoiceId, invoiceNumber=x.InvoiceNumber, status=x.Status, error=x.Error }) });
    }

    private sealed record WorkItem(Guid Id, long InvoiceId, string Number, long OrgId, long LedgerId, DateOnly Original, DateOnly Revised);

    private static async Task FinishItem(NpgsqlConnection conn, Guid requestId, Guid actor, WorkItem row, string status, string? error,
        GlDateAdapterResult? adapter, DateOnly? verified, string correlation)
    {
        // Final state is always written with CancellationToken.None so a dropped HTTP request cannot strand an item in APPROVED_PROCESSING.
        await using var tx = await conn.BeginTransactionAsync(CancellationToken.None);
        await using (var update = new NpgsqlCommand(@"UPDATE gl_date_revision_items SET status=@status,oracle_error=@error,processed_at=now(),
            adapter_status=@astatus,adapter_message=@amsg,verified_gl_date=@verified WHERE id=@id", conn, tx))
        {
            update.Parameters.AddWithValue("status", status);
            update.Parameters.AddWithValue("error", (object?)error ?? DBNull.Value);
            update.Parameters.AddWithValue("astatus", (object?)adapter?.Status ?? DBNull.Value);
            update.Parameters.AddWithValue("amsg", (object?)adapter?.Message ?? DBNull.Value);
            update.Parameters.AddWithValue("verified", (object?)verified ?? DBNull.Value);
            update.Parameters.AddWithValue("id", row.Id);
            await update.ExecuteNonQueryAsync(CancellationToken.None);
        }
        await Audit(conn, tx, requestId, actor, status == "UPDATED" ? "ORACLE_UPDATED_VERIFIED" : "ORACLE_UPDATE_FAILED",
            $"{row.Number}: {(status == "UPDATED" ? "Oracle confirmed GL Date " + verified?.ToString("yyyy-MM-dd") : error)}", row.Id, correlation, CancellationToken.None);
        await tx.CommitAsync(CancellationToken.None);
    }

    // The ONLY Oracle write path is the separately deployed, EBS-approved adapter. The portal never UPDATEs AP tables.
    private static async Task<ProcessOutcome> Process(Guid id, Guid actor, string correlation, NpgsqlConnection conn, OracleOptions oracle,
        IConfiguration config, IHttpClientFactory factory, ILoggerFactory loggers, CancellationToken ct)
    {
        var log = loggers.CreateLogger("GlDateRevision");
        var options = GlDateAdapterOptions.From(config);
        var results = new List<ItemResult>();
        if (!options.IsConfigured)
        {
            log.LogWarning("GL date adapter not configured; request {RequestId} remains awaiting integration. Correlation {CorrelationId}", id, correlation);
            await Audit(conn, null, id, actor, "INTEGRATION_NOT_CONFIGURED", "GL_DATE_UPDATE_API_URL / GL_DATE_UPDATE_API_TOKEN not set; no Oracle call made.", null, correlation, CancellationToken.None);
            return new ProcessOutcome(false, false, results);
        }
        GlDateAdapterContract.BuildUri(options.Url, 1); // fail fast on a bad URL before claiming anything
        var client = new GlDateAdapterClient(factory, log);
        var rows = new List<WorkItem>();
        await using (var cmd = new NpgsqlCommand($@"SELECT i.id,i.oracle_invoice_id::bigint,i.invoice_number,i.org_id::bigint,i.ledger_id::bigint,i.original_gl_date,r.revised_gl_date
            FROM gl_date_revision_items i JOIN gl_date_revision_requests r ON r.id=i.request_id
            WHERE r.id=@id AND r.status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED','APPROVED_PROCESSING')
              AND (i.status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')
                   OR (i.status='APPROVED_PROCESSING' AND i.last_attempt_at < now() - interval '{StaleProcessingMinutes} minutes'))
            ORDER BY i.invoice_number", conn))
        {
            cmd.Parameters.AddWithValue("id", id);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) rows.Add(new WorkItem(reader.GetGuid(0), reader.GetInt64(1), reader.GetString(2),
                reader.GetInt64(3), reader.GetInt64(4), reader.GetFieldValue<DateOnly>(5), reader.GetFieldValue<DateOnly>(6)));
        }
        var clock = Stopwatch.StartNew();
        var exhausted = false;
        foreach (var row in rows)
        {
            if (clock.Elapsed > ProcessingBudget || ct.IsCancellationRequested) { exhausted = true; break; }
            // Atomic claim: only one approver/retry/worker can send an item to Oracle at a time.
            await using (var claim = new NpgsqlCommand($@"UPDATE gl_date_revision_items SET status='APPROVED_PROCESSING',
                attempt_count=attempt_count+1,last_attempt_at=now(),correlation_id=@corr
                WHERE id=@id AND (status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')
                   OR (status='APPROVED_PROCESSING' AND last_attempt_at < now() - interval '{StaleProcessingMinutes} minutes'))", conn))
            {
                claim.Parameters.AddWithValue("id", row.Id);
                claim.Parameters.AddWithValue("corr", correlation);
                if (await claim.ExecuteNonQueryAsync(CancellationToken.None) != 1) continue;
            }
            await using (var rs = new NpgsqlCommand("UPDATE gl_date_revision_requests SET status='APPROVED_PROCESSING',updated_at=now() WHERE id=@id AND status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')", conn))
            {
                rs.Parameters.AddWithValue("id", id);
                await rs.ExecuteNonQueryAsync(CancellationToken.None);
            }
            await Audit(conn, null, id, actor, "ORACLE_UPDATE_STARTED", row.Number, row.Id, correlation, CancellationToken.None);
            var status = "UPDATE_FAILED";
            string? error = null;
            GlDateAdapterResult? adapter = null;
            DateOnly? verifiedDate = null;
            try
            {
                if (!(await PortalOracleIds(conn, ct)).Contains(row.InvoiceId))
                    throw new InvalidOperationException("Invoice is not mapped to a portal invoice that was successfully created in Oracle; manual review required.");
                var inv = (await ReadOracle(oracle, [row.InvoiceId], ct)).SingleOrDefault();
                if (inv == null) throw new InvalidOperationException("Invoice is no longer an unpaid, uncancelled invoice in Oracle; manual review required.");
                if (inv.OrgId != row.OrgId || inv.LedgerId != row.LedgerId)
                    throw new InvalidOperationException("Oracle org/ledger changed since the request was submitted; manual review required.");
                if (GlDateEligibility.IsAppliedEverywhere(inv, row.Revised))
                {
                    // Idempotent retry: a previous attempt (possibly with an unknown outcome) already applied the date. Do not call the adapter again.
                    verifiedDate = inv.GlDateOnly;
                    status = "UPDATED";
                    log.LogInformation("Invoice {InvoiceId} already at revised GL Date; marked UPDATED without adapter call. Item {ItemId} correlation {CorrelationId}", row.InvoiceId, row.Id, correlation);
                }
                else
                {
                    var reasons = GlDateEligibility.Reasons(inv);
                    if (inv.GlDateOnly != row.Original) reasons = [.. reasons, "Oracle GL Date no longer equals the original date captured at submission"];
                    if (reasons.Count > 0) throw new InvalidOperationException("Oracle invoice eligibility changed: " + string.Join("; ", reasons));
                    if (!await OpenPeriod(oracle, row.LedgerId, row.Revised, ct))
                        throw new InvalidOperationException($"Revised GL Date {row.Revised:yyyy-MM-dd} is not in an OPEN Payables period for ledger {row.LedgerId}.");
                    adapter = await client.UpdateAsync(options, new GlDateAdapterRequest(row.InvoiceId, row.OrgId, row.LedgerId, row.Original, row.Revised, id, row.Id, correlation), ct);
                    // Always read Oracle back — even after an adapter error — because the outcome of a failed/timed-out call can be unknown.
                    var after = (await ReadOracle(oracle, [row.InvoiceId], CancellationToken.None)).SingleOrDefault();
                    if (after != null && GlDateEligibility.IsAppliedEverywhere(after, row.Revised))
                    {
                        verifiedDate = after.GlDateOnly;
                        status = "UPDATED";
                        if (!adapter.Accepted) log.LogWarning("Adapter reported failure but Oracle shows revised date for invoice {InvoiceId}; marking UPDATED on Oracle evidence. Correlation {CorrelationId}", row.InvoiceId, correlation);
                    }
                    else if (!adapter.Accepted)
                        throw new InvalidOperationException((adapter.Message ?? "Oracle adapter rejected the update.") + (adapter.OutcomeUnknown ? " Outcome unknown; Oracle still shows the old date. Check Oracle before retrying." : ""));
                    else
                        throw new InvalidOperationException("Adapter accepted the call but Oracle did not confirm the revised GL Date on header, lines and distributions. Verify in Oracle before retrying.");
                }
            }
            catch (Exception ex)
            {
                status = "UPDATE_FAILED";
                error = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
                log.LogError(ex, "Oracle GL Date revision failed for request {RequestId} item {ItemId} invoice {InvoiceId} correlation {CorrelationId}", id, row.Id, row.InvoiceId, correlation);
            }
            await FinishItem(conn, id, actor, row, status, error, adapter, verifiedDate, correlation);
            results.Add(new ItemResult(row.Id, row.InvoiceId, row.Number, status, error));
        }
        await using var summary = new NpgsqlCommand(@"UPDATE gl_date_revision_requests r SET status=
            CASE WHEN NOT EXISTS (SELECT 1 FROM gl_date_revision_items i WHERE i.request_id=r.id AND i.status<>'UPDATED') THEN 'UPDATED'
                 WHEN EXISTS (SELECT 1 FROM gl_date_revision_items i WHERE i.request_id=r.id AND i.status='APPROVED_PROCESSING') THEN 'APPROVED_PROCESSING'
                 WHEN EXISTS (SELECT 1 FROM gl_date_revision_items i WHERE i.request_id=r.id AND i.status='UPDATE_FAILED') THEN 'UPDATE_FAILED'
                 ELSE 'APPROVED_PENDING_INTEGRATION' END,updated_at=now()
            WHERE r.id=@id AND r.status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED','APPROVED_PROCESSING')", conn);
        summary.Parameters.AddWithValue("id", id);
        await summary.ExecuteNonQueryAsync(CancellationToken.None);
        return new ProcessOutcome(true, exhausted, results);
    }
}
