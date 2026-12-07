using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace BusinessPartnerPortal.Api.Features.GlDateRevision;

/// <summary>Portal-side snapshot of an Oracle AP invoice (read-only data from APPS views/tables).</summary>
public sealed record OracleInvoiceSnapshot(
    long Id, string Number, long OrgId, long LedgerId, DateTime GlDate, string PaymentStatus,
    decimal AmountPaid, bool Cancelled, int Posted, int Holds, int Lines, int Distributions,
    int Accounted, int LineDateMismatch, int DistDateMismatch, int Payments = 0,
    string? Vendor = null, DateTime? InvoiceDate = null, decimal? Amount = null, string? Currency = null, string? Description = null,
    string? ValidationStatus = null)
{
    public DateOnly GlDateOnly => DateOnly.FromDateTime(GlDate);
}

/// <summary>Single source of truth for "can this invoice's GL Date be revised?" (used by list, submit and processing).</summary>
public static class GlDateEligibility
{
    public static IReadOnlyList<string> Reasons(OracleInvoiceSnapshot x)
    {
        var r = new List<string>();
        // Oracle's own approval (validation) status from AP_INVOICES_PKG.GET_APPROVAL_STATUS. Only invoices that are
        // never validated (NEVER APPROVED) may be revised; NEEDS REVALIDATION means it was validated before, so it is excluded; never use the portal submission status for this.
        if (x.ValidationStatus != "NEVER APPROVED")
            r.Add(x.ValidationStatus == null ? "Oracle validation status is unavailable"
                : $"invoice is already validated in Oracle (status {x.ValidationStatus})");
        if (x.Cancelled) r.Add("invoice is cancelled");
        if (x.PaymentStatus != "N" || x.AmountPaid != 0 || x.Payments > 0) r.Add("invoice is paid, partially paid or has payments");
        if (x.Posted > 0) r.Add("distributions are already posted/transferred to GL");
        if (x.Accounted > 0) r.Add("invoice already has final or draft subledger accounting");
        if (x.Holds > 0) r.Add("invoice has active holds");
        if (x.Lines == 0 || x.Distributions == 0) r.Add("invoice has no lines or distributions");
        if (x.LineDateMismatch > 0 || x.DistDateMismatch > 0) r.Add("line/distribution accounting dates do not match the invoice GL Date");
        return r;
    }

    public static bool IsEligible(OracleInvoiceSnapshot x) => Reasons(x).Count == 0;

    /// <summary>True only when Oracle shows header, every line and every distribution on the revised date.</summary>
    public static bool IsAppliedEverywhere(OracleInvoiceSnapshot x, DateOnly revised) =>
        x.GlDateOnly == revised && x.LineDateMismatch == 0 && x.DistDateMismatch == 0;
}

public sealed class GlDateAdapterOptions
{
    public string Url { get; init; } = "";
    public string Token { get; init; } = "";
    public int TimeoutSeconds { get; init; } = 60;
    public bool IsConfigured => !string.IsNullOrWhiteSpace(Url) && !string.IsNullOrWhiteSpace(Token);

    public static GlDateAdapterOptions From(IConfiguration c) => new()
    {
        Url = c["GL_DATE_UPDATE_API_URL"]?.Trim() ?? "",
        Token = c["GL_DATE_UPDATE_API_TOKEN"]?.Trim() ?? "",
        TimeoutSeconds = int.TryParse(c["GL_DATE_UPDATE_API_TIMEOUT_SECONDS"], out var s) && s is > 4 and <= 300 ? s : 60
    };
}

public sealed record GlDateAdapterRequest(long InvoiceId, long OrgId, long LedgerId, DateOnly OriginalGlDate,
    DateOnly RevisedGlDate, Guid RequestId, Guid ItemId, string CorrelationId);

/// <param name="Accepted">Adapter reported success (or returned 2xx without a status). Never means UPDATED by itself.</param>
/// <param name="OutcomeUnknown">True for timeouts, 5xx, 408/429 and network errors: Oracle may or may not have applied the change.</param>
public sealed record GlDateAdapterResult(bool Accepted, bool OutcomeUnknown, int? HttpStatus, string? Status, string? Message);

/// <summary>
/// Contract with the Oracle adapter (the only Oracle write path).
/// Request:  POST {GL_DATE_UPDATE_API_URL}  ("{invoiceId}" in the URL is replaced, e.g. https://host/invoices/{invoiceId}/gl-date)
///   Headers: Authorization: Bearer token, Idempotency-Key: itemId, X-Correlation-ID
///   Body:    { "glDate":"2026-09-30", "revisedGlDate":"2026-09-30", "originalGlDate":..., "invoiceId":..., "orgId":..., "ledgerId":..., "requestId":..., "itemId":..., "correlationId":... }
///            "glDate" is the field used by the C# procedure example; the others are additive.
/// Response: 2xx with optional JSON { "status":"S"|"SUCCESS"|"E"|"ERROR", "message":"..." } (also accepts p_status / p_message,
///           the OUT parameters of APPS.XX_UPDATE_INVOICE_GL_DATE). Success is always confirmed by re-reading Oracle.
/// </summary>
public static class GlDateAdapterContract
{
    public static Uri BuildUri(string template, long invoiceId)
    {
        var url = template.Replace("{invoiceId}", invoiceId.ToString(System.Globalization.CultureInfo.InvariantCulture), StringComparison.OrdinalIgnoreCase);
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) throw new InvalidOperationException("GL_DATE_UPDATE_API_URL is not a valid absolute URL.");
        if (uri.Scheme != Uri.UriSchemeHttps && !(uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback))
            throw new InvalidOperationException("GL_DATE_UPDATE_API_URL must be HTTPS (HTTP is allowed only for loopback testing).");
        return uri;
    }

    public static string BuildBody(GlDateAdapterRequest r) => JsonSerializer.Serialize(new
    {
        glDate = r.RevisedGlDate.ToString("yyyy-MM-dd"),
        revisedGlDate = r.RevisedGlDate.ToString("yyyy-MM-dd"),
        originalGlDate = r.OriginalGlDate.ToString("yyyy-MM-dd"),
        invoiceId = r.InvoiceId, orgId = r.OrgId, ledgerId = r.LedgerId,
        requestId = r.RequestId, itemId = r.ItemId, correlationId = r.CorrelationId
    });

    public static GlDateAdapterResult Parse(int httpStatus, string? body)
    {
        string? status = null, message = null;
        if (!string.IsNullOrWhiteSpace(body))
        {
            try
            {
                using var doc = JsonDocument.Parse(body);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    foreach (var p in doc.RootElement.EnumerateObject())
                    {
                        var n = p.Name.ToLowerInvariant();
                        if (p.Value.ValueKind != JsonValueKind.String) continue;
                        if (n is "status" or "p_status") status = p.Value.GetString();
                        else if (n is "message" or "p_message" or "error" or "detail") message ??= p.Value.GetString();
                    }
            }
            catch (JsonException) { message = body.Length > 300 ? body[..300] : body; }
        }
        message = message is { Length: > 400 } ? message[..400] : message;
        if (httpStatus is >= 200 and < 300)
        {
            var s = status?.Trim().ToUpperInvariant();
            if (s is null or "" or "S" or "SUCCESS" or "OK" or "SUCCEEDED") return new(true, false, httpStatus, status, message);
            return new(false, false, httpStatus, status, message ?? $"Oracle adapter reported status '{status}'.");
        }
        var unknown = httpStatus >= 500 || httpStatus is 408 or 429;
        return new(false, unknown, httpStatus, status, message ?? $"Oracle adapter returned HTTP {httpStatus}.");
    }
}

public sealed class GlDateAdapterClient(IHttpClientFactory factory, ILogger logger)
{
    public async Task<GlDateAdapterResult> UpdateAsync(GlDateAdapterOptions options, GlDateAdapterRequest req, CancellationToken ct)
    {
        var uri = GlDateAdapterContract.BuildUri(options.Url, req.InvoiceId);
        using var http = factory.CreateClient();
        http.Timeout = Timeout.InfiniteTimeSpan; // governed by the linked token below
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(options.TimeoutSeconds));
        using var msg = new HttpRequestMessage(HttpMethod.Post, uri)
        {
            Content = new StringContent(GlDateAdapterContract.BuildBody(req), Encoding.UTF8, "application/json")
        };
        msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Token);
        msg.Headers.Add("Idempotency-Key", req.ItemId.ToString());
        msg.Headers.Add("X-Correlation-ID", req.CorrelationId);
        try
        {
            using var res = await http.SendAsync(msg, cts.Token);
            var body = await res.Content.ReadAsStringAsync(cts.Token);
            var result = GlDateAdapterContract.Parse((int)res.StatusCode, body);
            logger.LogInformation("GL date adapter responded HTTP {Http} status {Status} for invoice {InvoiceId} item {ItemId} correlation {CorrelationId}",
                (int)res.StatusCode, result.Status, req.InvoiceId, req.ItemId, req.CorrelationId);
            return result;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException)
        {
            logger.LogWarning(ex, "GL date adapter call outcome unknown for invoice {InvoiceId} item {ItemId} correlation {CorrelationId}",
                req.InvoiceId, req.ItemId, req.CorrelationId);
            return new(false, true, null, null, ex is HttpRequestException ? "Oracle adapter unreachable; outcome unknown." : "Oracle adapter timed out; outcome unknown.");
        }
    }
}
