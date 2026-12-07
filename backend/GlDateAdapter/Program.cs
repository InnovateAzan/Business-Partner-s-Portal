using System.Collections.Concurrent;
using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Oracle.ManagedDataAccess.Client;
using Oracle.ManagedDataAccess.Types;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

var cfg = AdapterSettings.From(app.Configuration);
var problems = cfg.Validate();
foreach (var p in problems) app.Logger.LogError("Configuration problem: {Problem}", p);
if (!cfg.ProcedureApproved)
    app.Logger.LogWarning("ADAPTER_PROCEDURE_APPROVED is not true: every update request will be rejected with 403.");

// One update per invoice at a time (the portal also sends an Idempotency-Key per item).
var invoiceLocks = new ConcurrentDictionary<long, SemaphoreSlim>();

app.MapGet("/health", () => Results.Ok(new { status = "ok", procedureApproved = cfg.ProcedureApproved }));

app.MapPost("/invoices/{invoiceId:long}/gl-date", async (long invoiceId, GlDateRequest req, HttpRequest http, ILogger<Program> log) =>
{
    var correlationId = http.Headers["X-Correlation-ID"].FirstOrDefault() ?? Guid.NewGuid().ToString("N");
    var idempotencyKey = http.Headers["Idempotency-Key"].FirstOrDefault();
    using var scope = log.BeginScope(new Dictionary<string, object?>
    {
        ["CorrelationId"] = correlationId, ["InvoiceId"] = invoiceId, ["IdempotencyKey"] = idempotencyKey
    });

    // 1. Authentication
    if (!IsAuthorized(http, cfg.Token))
    {
        log.LogWarning("Rejected: missing or invalid bearer token.");
        return Results.Json(new { invoiceId, error = "Unauthorized." }, statusCode: 401);
    }

    // 2. Safety switch and configuration
    if (!cfg.ProcedureApproved)
    {
        log.LogWarning("Rejected: procedure not approved (ADAPTER_PROCEDURE_APPROVED=false).");
        return Results.Json(new { invoiceId, error = "Oracle procedure has not been approved for use yet." }, statusCode: 403);
    }
    if (problems.Count > 0)
    {
        log.LogError("Rejected: adapter is misconfigured.");
        return Results.Json(new { invoiceId, error = "Adapter is not configured correctly." }, statusCode: 500);
    }

    // 3. Request validation
    if (req.InvoiceId is { } bodyId && bodyId != invoiceId)
        return Results.Json(new { invoiceId, error = "invoiceId in the body does not match the URL." }, statusCode: 400);
    if (!TryParseDate(req.GlDate, out var glDate))
        return Results.Json(new { invoiceId, error = "glDate is required in yyyy-MM-dd format." }, statusCode: 400);

    var gate = invoiceLocks.GetOrAdd(invoiceId, _ => new SemaphoreSlim(1, 1));
    if (!await gate.WaitAsync(TimeSpan.FromSeconds(5)))
        return Results.Json(new { invoiceId, error = "Another update for this invoice is already running." }, statusCode: 409);

    try
    {
        await using var conn = new OracleConnection(cfg.ConnectionString);
        await conn.OpenAsync();

        // 4. Read-only pre-check: skip the procedure when everything already has the revised date.
        var state = await ReadInvoiceAsync(conn, invoiceId, glDate, cfg.CommandTimeoutSeconds);
        if (state is null)
        {
            log.LogWarning("Invoice not found.");
            return Results.Json(new { invoiceId, error = "Invoice not found in Oracle." }, statusCode: 404);
        }
        if (state.AlreadyAligned)
        {
            log.LogInformation("GL date already {GlDate} on header, lines and distributions; procedure not called.", glDate);
            return Results.Ok(new { invoiceId, status = "S", message = "GL date was already set to the requested date; no change made." });
        }

        // 5. Call the procedure inside a transaction: commit only on 'S'.
        await using var tx = (OracleTransaction)await conn.BeginTransactionAsync();
        await using var cmd = new OracleCommand(cfg.ProcedureName, conn)
        {
            CommandType = CommandType.StoredProcedure,
            BindByName = true,
            CommandTimeout = cfg.CommandTimeoutSeconds,
            Transaction = tx
        };
        cmd.Parameters.Add("p_invoice_id", OracleDbType.Int64).Value = invoiceId;
        cmd.Parameters.Add("p_gl_date", OracleDbType.Date).Value = glDate.ToDateTime(TimeOnly.MinValue);
        cmd.Parameters.Add("p_user_id", OracleDbType.Int64).Value = cfg.UserId;
        cmd.Parameters.Add("p_resp_id", OracleDbType.Int64).Value = cfg.RespId;
        cmd.Parameters.Add("p_resp_appl_id", OracleDbType.Int64).Value = cfg.RespApplId;
        var status = cmd.Parameters.Add("p_status", OracleDbType.Varchar2, 1, null, ParameterDirection.Output);
        var message = cmd.Parameters.Add("p_message", OracleDbType.Varchar2, 4000, null, ParameterDirection.Output);

        log.LogInformation("Calling {Procedure} for GL date {GlDate}.", cfg.ProcedureName, glDate);
        await cmd.ExecuteNonQueryAsync();

        var s = OutValue(status.Value)?.Trim().ToUpperInvariant();
        var m = OutValue(message.Value) ?? "";

        switch (s)
        {
            case "S":
                await tx.CommitAsync();
                log.LogInformation("Procedure returned S: {Message}", m);
                return Results.Ok(new { invoiceId, status = "S", message = m });
            case "E":
                await tx.RollbackAsync();
                log.LogWarning("Procedure returned E: {Message}", m);
                return Results.Json(new { invoiceId, status = "E", error = m }, statusCode: 422);
            default:
                await tx.RollbackAsync();
                log.LogError("Procedure returned unexpected status '{Status}': {Message}", s, m);
                return Results.Json(new { invoiceId, status = s, error = string.IsNullOrWhiteSpace(m) ? "Unexpected procedure result." : m }, statusCode: 500);
        }
    }
    catch (OracleException ex)
    {
        // Full detail stays in the log; the portal gets a short message and treats 500 as outcome-unknown.
        log.LogError(ex, "Oracle error (ORA-{Number}).", ex.Number);
        return Results.Json(new { invoiceId, error = $"Oracle error ORA-{ex.Number:00000}. See adapter log, correlation id {correlationId}." }, statusCode: 500);
    }
    catch (Exception ex)
    {
        log.LogError(ex, "Unexpected adapter error.");
        return Results.Json(new { invoiceId, error = $"Unexpected adapter error. See adapter log, correlation id {correlationId}." }, statusCode: 500);
    }
    finally
    {
        gate.Release();
    }
});

app.Run();

// ---------------------------------------------------------------------------

static bool IsAuthorized(HttpRequest http, string expectedToken)
{
    if (string.IsNullOrEmpty(expectedToken)) return false;
    var header = http.Headers.Authorization.FirstOrDefault();
    const string prefix = "Bearer ";
    if (header is null || !header.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return false;
    var supplied = Encoding.UTF8.GetBytes(header[prefix.Length..].Trim());
    var expected = Encoding.UTF8.GetBytes(expectedToken);
    return supplied.Length == expected.Length && CryptographicOperations.FixedTimeEquals(supplied, expected);
}

static bool TryParseDate(string? value, out DateOnly date)
{
    date = default;
    if (string.IsNullOrWhiteSpace(value)) return false;
    var v = value.Trim();
    if (DateOnly.TryParseExact(v, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date)) return true;
    if (DateTime.TryParse(v, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var dt)) { date = DateOnly.FromDateTime(dt); return true; }
    return false;
}

static string? OutValue(object? value) => value switch
{
    OracleString os => os.IsNull ? null : os.Value,
    null => null,
    DBNull => null,
    _ => value.ToString()
};

// Read-only: header GL date plus counts of lines/distributions that do not yet have the requested date.
static async Task<InvoiceState?> ReadInvoiceAsync(OracleConnection conn, long invoiceId, DateOnly glDate, int timeoutSeconds)
{
    const string sql = @"
SELECT TRUNC(i.gl_date),
       (SELECT COUNT(*) FROM ap_invoice_lines_all l
         WHERE l.invoice_id = i.invoice_id AND TRUNC(l.accounting_date) <> :d),
       (SELECT COUNT(*) FROM ap_invoice_distributions_all d
         WHERE d.invoice_id = i.invoice_id AND TRUNC(d.accounting_date) <> :d)
  FROM ap_invoices_all i
 WHERE i.invoice_id = :id";
    await using var cmd = new OracleCommand(sql, conn) { BindByName = true, CommandTimeout = timeoutSeconds };
    cmd.Parameters.Add("d", OracleDbType.Date).Value = glDate.ToDateTime(TimeOnly.MinValue);
    cmd.Parameters.Add("id", OracleDbType.Int64).Value = invoiceId;
    await using var r = await cmd.ExecuteReaderAsync();
    if (!await r.ReadAsync()) return null;
    var header = r.IsDBNull(0) ? (DateTime?)null : r.GetDateTime(0);
    var badLines = Convert.ToInt64(r.GetValue(1), CultureInfo.InvariantCulture);
    var badDists = Convert.ToInt64(r.GetValue(2), CultureInfo.InvariantCulture);
    var aligned = header?.Date == glDate.ToDateTime(TimeOnly.MinValue).Date && badLines == 0 && badDists == 0;
    return new InvoiceState(aligned);
}

internal sealed record InvoiceState(bool AlreadyAligned);

// Extra fields sent by the portal (orgId, ledgerId, ...) are ignored; only glDate is needed.
internal sealed record GlDateRequest(string? GlDate, long? InvoiceId);

internal sealed class AdapterSettings
{
    public string Token { get; init; } = "";
    public string ConnectionString { get; init; } = "";
    public long UserId { get; init; }
    public long RespId { get; init; }
    public long RespApplId { get; init; } = 200;
    public bool ProcedureApproved { get; init; }
    public string ProcedureName { get; init; } = "APPS.XX_UPDATE_INVOICE_GL_DATE";
    public int CommandTimeoutSeconds { get; init; } = 90;

    public static AdapterSettings From(IConfiguration c) => new()
    {
        Token = c["ADAPTER_TOKEN"]?.Trim() ?? "",
        ConnectionString = c["ORACLE_CONNECTION_STRING"]?.Trim() ?? "",
        UserId = long.TryParse(c["EBS_USER_ID"], out var u) ? u : 0,
        RespId = long.TryParse(c["EBS_RESP_ID"], out var r) ? r : 0,
        RespApplId = long.TryParse(c["EBS_RESP_APPL_ID"], out var a) ? a : 200,
        ProcedureApproved = string.Equals(c["ADAPTER_PROCEDURE_APPROVED"]?.Trim(), "true", StringComparison.OrdinalIgnoreCase),
        ProcedureName = string.IsNullOrWhiteSpace(c["ADAPTER_PROCEDURE_NAME"]) ? "APPS.XX_UPDATE_INVOICE_GL_DATE" : c["ADAPTER_PROCEDURE_NAME"]!.Trim(),
        CommandTimeoutSeconds = int.TryParse(c["ADAPTER_COMMAND_TIMEOUT_SECONDS"], out var t) && t is > 4 and <= 600 ? t : 90
    };

    public List<string> Validate()
    {
        var list = new List<string>();
        if (Token.Length < 16) list.Add("ADAPTER_TOKEN must be set and at least 16 characters.");
        if (string.IsNullOrWhiteSpace(ConnectionString)) list.Add("ORACLE_CONNECTION_STRING is not set.");
        if (UserId <= 0) list.Add("EBS_USER_ID is not set.");
        if (RespId <= 0) list.Add("EBS_RESP_ID is not set.");
        if (!System.Text.RegularExpressions.Regex.IsMatch(ProcedureName, @"^[A-Za-z0-9_$#.]+$"))
            list.Add("ADAPTER_PROCEDURE_NAME contains invalid characters.");
        return list;
    }
}
