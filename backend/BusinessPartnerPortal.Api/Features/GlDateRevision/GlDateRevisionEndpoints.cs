using System.Data;
using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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
    private sealed record OracleInvoice(long Id, string Number, long OrgId, long LedgerId, DateTime GlDate, string PaymentStatus,
        decimal AmountPaid, bool Cancelled, int Posted, int Holds, int Lines, int Distributions, int Accounted, int LineDateMismatch, int DistDateMismatch);

    public static IEndpointRouteBuilder MapGlDateRevisionEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/gl-date-revisions").RequireAuthorization();
        group.MapGet("/eligible", Eligible);
        group.MapGet("/requests", ListRequests);
        group.MapPost("/requests", Create);
        group.MapPost("/requests/{id:guid}/approve", Approve);
        group.MapPost("/requests/{id:guid}/reject", Reject);
        group.MapPost("/requests/{id:guid}/retry", Retry);
        return app;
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

    private static async Task<List<OracleInvoice>> ReadOracle(OracleOptions oracle, long[]? ids, CancellationToken ct)
    {
        var list = new List<OracleInvoice>();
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
       (SELECT COUNT(*) FROM apps.ap_invoice_distributions_all d WHERE d.invoice_id=a.invoice_id AND d.posted_flag='Y'),
       (SELECT COUNT(*) FROM apps.ap_holds_all h WHERE h.invoice_id=a.invoice_id AND h.release_lookup_code IS NULL),
       (SELECT COUNT(*) FROM apps.ap_invoice_lines_all l WHERE l.invoice_id=a.invoice_id),
       (SELECT COUNT(*) FROM apps.ap_invoice_distributions_all d WHERE d.invoice_id=a.invoice_id),
       (SELECT COUNT(*) FROM apps.xla_transaction_entities x WHERE x.application_id=200 AND x.entity_code='AP_INVOICES' AND x.source_id_int_1=a.invoice_id
          AND EXISTS (SELECT 1 FROM apps.xla_ae_headers ah WHERE ah.application_id=x.application_id AND ah.entity_id=x.entity_id AND ah.accounting_entry_status_code='F')),
       (SELECT COUNT(*) FROM apps.ap_invoice_lines_all l WHERE l.invoice_id=a.invoice_id AND (l.accounting_date IS NULL OR TRUNC(l.accounting_date)<>TRUNC(a.gl_date))),
       (SELECT COUNT(*) FROM apps.ap_invoice_distributions_all d WHERE d.invoice_id=a.invoice_id AND (d.accounting_date IS NULL OR TRUNC(d.accounting_date)<>TRUNC(a.gl_date)))
FROM apps.ap_invoices_all a
WHERE a.payment_status_flag='N' AND NVL(a.amount_paid,0)=0 AND a.cancelled_date IS NULL
" + filter + " ORDER BY a.invoice_date DESC, a.invoice_id DESC";
        if (ids == null) cmd.CommandText = "SELECT * FROM (" + cmd.CommandText + ") WHERE ROWNUM <= 200";
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            list.Add(new OracleInvoice(Convert.ToInt64(reader.GetValue(0)), reader.GetString(1), Convert.ToInt64(reader.GetValue(2)),
                Convert.ToInt64(reader.GetValue(3)), reader.GetDateTime(4), reader.IsDBNull(5) ? "" : reader.GetString(5),
                Convert.ToDecimal(reader.GetValue(6)), !reader.IsDBNull(7), Convert.ToInt32(reader.GetValue(8)),
                Convert.ToInt32(reader.GetValue(9)), Convert.ToInt32(reader.GetValue(10)), Convert.ToInt32(reader.GetValue(11)), Convert.ToInt32(reader.GetValue(12)), Convert.ToInt32(reader.GetValue(13)), Convert.ToInt32(reader.GetValue(14))));
        return list;
    }

    private static async Task<bool> OpenPeriod(OracleOptions oracle, long ledgerId, DateOnly date, CancellationToken ct)
    {
        await using var conn = new OracleConnection(oracle.ConnectionString);
        await conn.OpenAsync(ct);
        await using var cmd = conn.CreateCommand();
        cmd.BindByName = true;
        cmd.CommandText = @"SELECT COUNT(*) FROM apps.gl_period_statuses WHERE application_id=200 AND ledger_id=:ledger
            AND :revisionDate BETWEEN start_date AND end_date AND closing_status='O'";
        cmd.Parameters.Add("ledger", OracleDbType.Int64).Value = ledgerId;
        cmd.Parameters.Add("revisionDate", OracleDbType.Date).Value = date.ToDateTime(TimeOnly.MinValue);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync(ct)) > 0;
    }

    private static async Task<IResult> Eligible(CurrentUser user, AppDbContext db, OracleOptions oracle, CancellationToken ct)
    {
        if (!await IsFinance(user, db, ct)) return Results.Forbid();
        var invoices = await ReadOracle(oracle, null, ct);
        await using var conn = await Pg(db, ct);
        await using var command = new NpgsqlCommand(@"SELECT oracle_invoice_id::bigint FROM gl_date_revision_items
            WHERE status IN ('PENDING_APPROVAL','APPROVED_PROCESSING','APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')", conn);
        var locked = new HashSet<long>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct)) locked.Add(reader.GetInt64(0));
        return Results.Ok(invoices.Where(x => !locked.Contains(x.Id) && x.Posted == 0 && x.Accounted == 0 && x.LineDateMismatch == 0 && x.DistDateMismatch == 0 && x.Lines > 0 && x.Distributions > 0)
            .Select(x => new { invoiceId=x.Id, invoiceNumber=x.Number, orgId=x.OrgId, ledgerId=x.LedgerId, currentGlDate=x.GlDate,
                paymentStatus="UNPAID" }));
    }

    private static async Task<IResult> Create(CreateRevisionRequest input, CurrentUser user, AppDbContext db, OracleOptions oracle, CancellationToken ct)
    {
        if (!await IsFinance(user, db, ct)) return Results.Forbid();
        var ids = input.InvoiceIds?.Distinct().ToArray() ?? [];
        if (ids.Length is 0 or > 100 || ids.Any(x => x <= 0) || string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 2000)
            return Results.BadRequest(new { message="Select 1-100 invoices and enter a reason (max 2000 characters)." });
        var invoices = await ReadOracle(oracle, ids, ct);
        if (invoices.Count != ids.Length || invoices.Any(x => x.Posted > 0 || x.Accounted > 0 || x.Holds > 0 || x.LineDateMismatch > 0 || x.DistDateMismatch > 0 || x.Lines == 0 || x.Distributions == 0))
            return Results.BadRequest(new { message="One or more invoices are paid, accounted, on hold, or otherwise ineligible." });
        foreach (var ledger in invoices.Select(x => x.LedgerId).Distinct())
            if (!await OpenPeriod(oracle, ledger, input.RevisedGlDate, ct))
                return Results.BadRequest(new { message=$"Revised GL Date is not in an OPEN Payables period for ledger {ledger}." });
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
                cmd.Parameters.AddWithValue("date", DateOnly.FromDateTime(inv.GlDate));
                await cmd.ExecuteNonQueryAsync(ct);
            }
            await Audit(conn, tx, id, user.UserId, "SUBMITTED", input.Reason.Trim(), ct);
            await tx.CommitAsync(ct);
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
          r.decided_at,r.rejection_remarks,i.oracle_invoice_id::bigint,i.invoice_number,i.status,i.oracle_error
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
            oracleError=reader.IsDBNull(11) ? null : reader.GetString(11)
        });
        return Results.Ok(new { isFinanceHead=head, rows });
    }

    private static async Task Audit(NpgsqlConnection conn, NpgsqlTransaction tx, Guid id, Guid actor, string action, string? detail, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand(@"INSERT INTO gl_date_revision_audit(id,request_id,actor_id,event_type,detail)
            VALUES (@id,@request,@actor,@action,@detail)", conn, tx);
        cmd.Parameters.AddWithValue("id", Guid.NewGuid());
        cmd.Parameters.AddWithValue("request", id);
        cmd.Parameters.AddWithValue("actor", actor);
        cmd.Parameters.AddWithValue("action", action);
        cmd.Parameters.AddWithValue("detail", (object?)detail ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task<IResult> Reject(Guid id, DecisionRequest input, CurrentUser user, AppDbContext db, CancellationToken ct)
    {
        if (!await IsHead(user, db, ct)) return Results.Forbid();
        if (string.IsNullOrWhiteSpace(input.Remarks) || input.Remarks.Length > 2000)
            return Results.BadRequest(new { message="Rejection remarks are required (max 2000 characters)." });
        await using var conn = await Pg(db, ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand(@"UPDATE gl_date_revision_requests SET status='REJECTED',
            rejection_remarks=@remarks,decided_by=@actor,decided_at=now(),updated_at=now()
            WHERE id=@id AND status='PENDING_APPROVAL' AND requested_by<>@actor", conn, tx);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("actor", user.UserId);
        cmd.Parameters.AddWithValue("remarks", input.Remarks.Trim());
        if (await cmd.ExecuteNonQueryAsync(ct) != 1) return Results.Conflict(new { message="Request not pending, not found, or self-approval is prohibited." });
        await using (var items = new NpgsqlCommand("UPDATE gl_date_revision_items SET status='REJECTED' WHERE request_id=@id", conn, tx))
        {
            items.Parameters.AddWithValue("id", id);
            await items.ExecuteNonQueryAsync(ct);
        }
        await Audit(conn, tx, id, user.UserId, "REJECTED", input.Remarks.Trim(), ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new { status="REJECTED" });
    }

    private static async Task<IResult> Approve(Guid id, CurrentUser user, AppDbContext db, OracleOptions oracle,
        IConfiguration configuration, IHttpClientFactory httpFactory, ILoggerFactory loggers, CancellationToken ct)
    {
        if (!await IsHead(user, db, ct)) return Results.Forbid();
        await using var conn = await Pg(db, ct);
        await using (var tx = await conn.BeginTransactionAsync(ct))
        {
            await using var cmd = new NpgsqlCommand(@"UPDATE gl_date_revision_requests
                SET status='APPROVED_PENDING_INTEGRATION',decided_by=@actor,decided_at=now(),updated_at=now()
                WHERE id=@id AND status='PENDING_APPROVAL' AND requested_by<>@actor", conn, tx);
            cmd.Parameters.AddWithValue("id", id);
            cmd.Parameters.AddWithValue("actor", user.UserId);
            if (await cmd.ExecuteNonQueryAsync(ct) != 1) return Results.Conflict(new { message="Request not pending, not found, or self-approval is prohibited." });
            await using (var items = new NpgsqlCommand("UPDATE gl_date_revision_items SET status='APPROVED_PENDING_INTEGRATION' WHERE request_id=@id", conn, tx))
            {
                items.Parameters.AddWithValue("id", id);
                await items.ExecuteNonQueryAsync(ct);
            }
            await Audit(conn, tx, id, user.UserId, "APPROVED", null, ct);
            await tx.CommitAsync(ct);
        }
        await Process(id, user.UserId, conn, oracle, configuration, httpFactory, loggers, ct);
        return Results.Ok(new { message="Approved. Check item statuses for Oracle processing result." });
    }

    private static async Task<IResult> Retry(Guid id, CurrentUser user, AppDbContext db, OracleOptions oracle,
        IConfiguration configuration, IHttpClientFactory httpFactory, ILoggerFactory loggers, CancellationToken ct)
    {
        if (!await IsHead(user, db, ct)) return Results.Forbid();
        await using var conn = await Pg(db, ct);
        await Process(id, user.UserId, conn, oracle, configuration, httpFactory, loggers, ct);
        return Results.Ok(new { message="Processing attempted. Refresh to see results." });
    }

    // Only calls a separately deployed, EBS-approved update adapter. Never performs direct AP table UPDATEs.
    private static async Task Process(Guid id, Guid actor, NpgsqlConnection conn, OracleOptions oracle,
        IConfiguration config, IHttpClientFactory factory, ILoggerFactory loggers, CancellationToken ct)
    {
        var url = config["GL_DATE_UPDATE_API_URL"];
        var token = config["GL_DATE_UPDATE_API_TOKEN"];
        if (string.IsNullOrWhiteSpace(url) || string.IsNullOrWhiteSpace(token)) return;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            throw new InvalidOperationException("GL_DATE_UPDATE_API_URL must be an HTTPS URL.");
        var rows = new List<(Guid Id,long InvoiceId,long OrgId,long LedgerId,DateOnly Original,DateOnly Revised)>();
        await using (var cmd = new NpgsqlCommand(@"SELECT i.id,i.oracle_invoice_id::bigint,i.org_id::bigint,i.ledger_id::bigint,i.original_gl_date,r.revised_gl_date
            FROM gl_date_revision_items i JOIN gl_date_revision_requests r ON r.id=i.request_id
            WHERE r.id=@id AND r.status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')
              AND i.status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')", conn))
        {
            cmd.Parameters.AddWithValue("id", id);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) rows.Add((reader.GetGuid(0),reader.GetInt64(1),reader.GetInt64(2),
                reader.GetInt64(3),reader.GetFieldValue<DateOnly>(4),reader.GetFieldValue<DateOnly>(5)));
        }
        foreach (var row in rows)
        {
            // Reserve the item atomically to prevent two approvers/retries sending duplicate updates.
            await using (var claim = new NpgsqlCommand(@"UPDATE gl_date_revision_items SET status='APPROVED_PROCESSING'
                WHERE id=@id AND status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')", conn))
            {
                claim.Parameters.AddWithValue("id", row.Id);
                if (await claim.ExecuteNonQueryAsync(ct) != 1) continue;
            }
            var status = "UPDATE_FAILED";
            string? error = null;
            try
            {
                var latest = await ReadOracle(oracle, [row.InvoiceId], ct);
                var inv = latest.SingleOrDefault();
                if (inv == null || inv.OrgId != row.OrgId || inv.LedgerId != row.LedgerId ||
                    DateOnly.FromDateTime(inv.GlDate) != row.Original || inv.Posted != 0 || inv.Accounted != 0 || inv.Holds != 0 || inv.LineDateMismatch != 0 || inv.DistDateMismatch != 0 ||
                    !await OpenPeriod(oracle, row.LedgerId, row.Revised, ct))
                    throw new InvalidOperationException("Oracle invoice eligibility changed; manual review required.");
                using var http = factory.CreateClient();
                http.Timeout = TimeSpan.FromSeconds(60);
                using var request = new HttpRequestMessage(HttpMethod.Post, uri);
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                request.Headers.Add("Idempotency-Key", row.Id.ToString());
                request.Content = JsonContent.Create(new { invoiceId=row.InvoiceId, orgId=row.OrgId, ledgerId=row.LedgerId,
                    originalGlDate=row.Original, revisedGlDate=row.Revised, requestId=id, itemId=row.Id });
                using var response = await http.SendAsync(request, ct);
                if (!response.IsSuccessStatusCode) throw new InvalidOperationException($"Oracle adapter returned HTTP {(int)response.StatusCode}.");
                // Verify Oracle state; an HTTP 200 alone must not mark the item updated.
                var verified = await ReadOracle(oracle, [row.InvoiceId], ct);
                if (verified.Count != 1 || DateOnly.FromDateTime(verified[0].GlDate) != row.Revised || verified[0].LineDateMismatch != 0 || verified[0].DistDateMismatch != 0)
                    throw new InvalidOperationException("Oracle did not confirm the revised GL Date. Verify before retrying.");
                status = "UPDATED";
            }
            catch (Exception ex)
            {
                error = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
                loggers.CreateLogger("GlDateRevision").LogError(ex,"Oracle GL Date revision failed for request {RequestId} item {ItemId}",id,row.Id);
            }
            await using var update = new NpgsqlCommand(@"UPDATE gl_date_revision_items
                SET status=@status,oracle_error=@error,processed_at=now() WHERE id=@id", conn);
            update.Parameters.AddWithValue("status", status);
            update.Parameters.AddWithValue("error", (object?)error ?? DBNull.Value);
            update.Parameters.AddWithValue("id", row.Id);
            await update.ExecuteNonQueryAsync(ct);
        }
        await using var summary = new NpgsqlCommand(@"UPDATE gl_date_revision_requests r SET status=
            CASE WHEN NOT EXISTS (SELECT 1 FROM gl_date_revision_items i WHERE i.request_id=r.id AND i.status<>'UPDATED') THEN 'UPDATED'
                 WHEN EXISTS (SELECT 1 FROM gl_date_revision_items i WHERE i.request_id=r.id AND i.status='UPDATE_FAILED') THEN 'UPDATE_FAILED'
                 ELSE 'APPROVED_PENDING_INTEGRATION' END,updated_at=now()
            WHERE r.id=@id AND r.status IN ('APPROVED_PENDING_INTEGRATION','UPDATE_FAILED')", conn);
        summary.Parameters.AddWithValue("id", id);
        await summary.ExecuteNonQueryAsync(ct);
    }
}
