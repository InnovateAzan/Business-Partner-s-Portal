using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Text;
using System.Text.Json;

namespace BusinessPartnerPortal.Api.Services;

/// <summary>Failure while talking to Microsoft Entra ID or Microsoft Graph. Never contains secrets or tokens.</summary>
public sealed class GraphMailException(string message, int? statusCode = null, string? graphCode = null, Exception? inner = null)
    : Exception(message, inner)
{
    public int? StatusCode { get; } = statusCode;
    public string? GraphErrorCode { get; } = graphCode;
}

public sealed record GraphMailSettings(string? TenantId, string? ClientId, string? ClientSecret, string? SenderEmail)
{
    /// <summary>Names (never values) of the settings that are missing.</summary>
    public IReadOnlyList<string> Missing()
    {
        var missing = new List<string>();
        if (string.IsNullOrWhiteSpace(TenantId)) missing.Add("GRAPH_TENANT_ID");
        if (string.IsNullOrWhiteSpace(ClientId)) missing.Add("GRAPH_CLIENT_ID");
        if (string.IsNullOrWhiteSpace(ClientSecret)) missing.Add("GRAPH_CLIENT_SECRET");
        if (string.IsNullOrWhiteSpace(SenderEmail)) missing.Add("GRAPH_SENDER_EMAIL");
        return missing;
    }
}

/// <summary>
/// Sends mail through Microsoft Graph (POST /users/{sender}/sendMail) using OAuth 2.0 client credentials and the
/// Mail.Send application permission. The access token is cached in memory until shortly before it expires.
/// </summary>
public sealed class GraphMailClient
{
    private const string GraphScope = "https://graph.microsoft.com/.default";
    private static readonly TimeSpan ExpirySkew = TimeSpan.FromMinutes(5);

    private readonly IHttpClientFactory _httpFactory;
    private readonly IConfiguration _config;
    private readonly ILogger<GraphMailClient> _logger;
    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    private string? _token;
    private DateTimeOffset _tokenExpiresAt = DateTimeOffset.MinValue;

    public GraphMailClient(IHttpClientFactory httpFactory, IConfiguration config, ILogger<GraphMailClient> logger)
    {
        _httpFactory = httpFactory;
        _config = config;
        _logger = logger;
    }

    public GraphMailSettings LoadSettings() => new(
        Setting("GRAPH_TENANT_ID"), Setting("GRAPH_CLIENT_ID"), Setting("GRAPH_CLIENT_SECRET"), Setting("GRAPH_SENDER_EMAIL"));

    private string? Setting(string key)
    {
        var env = Environment.GetEnvironmentVariable(key);
        if (!string.IsNullOrWhiteSpace(env)) return env.Trim();
        var value = _config[key];
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    /// <summary>Sends one HTML email. Returns the sender address used and the Graph HTTP status (202 on success).</summary>
    public async Task<(string Sender, int StatusCode)> SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct)
    {
        var settings = LoadSettings();
        var missing = settings.Missing();
        if (missing.Count > 0)
            throw new GraphMailException("Microsoft Graph email is not configured. Missing setting(s): " + string.Join(", ", missing) + ".");

        string recipientAddress;
        string senderAddress;
        try
        {
            recipientAddress = new MailAddress(recipient).Address;
            senderAddress = new MailAddress(settings.SenderEmail!).Address;
        }
        catch (FormatException)
        {
            throw new GraphMailException("Recipient or GRAPH_SENDER_EMAIL is not a valid email address.");
        }

        var payload = JsonSerializer.Serialize(new
        {
            message = new
            {
                subject,
                body = new { contentType = "HTML", content = htmlBody },
                toRecipients = new[] { new { emailAddress = new { address = recipientAddress } } }
            },
            saveToSentItems = false
        });

        var url = "https://graph.microsoft.com/v1.0/users/" + Uri.EscapeDataString(senderAddress) + "/sendMail";
        var http = _httpFactory.CreateClient("graph-mail");

        // At most two attempts: a 401 usually means the cached token expired or was revoked, so refresh it once.
        for (var attempt = 1; ; attempt++)
        {
            var token = await GetTokenAsync(settings, forceRefresh: attempt > 1, ct);
            using var request = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(payload, Encoding.UTF8, "application/json")
            };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            using var response = await http.SendAsync(request, ct);
            var status = (int)response.StatusCode;
            if (response.IsSuccessStatusCode) return (senderAddress, status);

            if (response.StatusCode == HttpStatusCode.Unauthorized && attempt == 1)
            {
                _logger.LogWarning("Microsoft Graph returned 401; refreshing the access token and retrying once.");
                continue;
            }

            var body = await response.Content.ReadAsStringAsync(ct);
            var (code, message) = ParseGraphError(body);
            var requestId = response.Headers.TryGetValues("request-id", out var ids) ? ids.FirstOrDefault() : null;
            throw new GraphMailException(Describe(status, code, message, response, requestId), status, code);
        }
    }

    private async Task<string> GetTokenAsync(GraphMailSettings settings, bool forceRefresh, CancellationToken ct)
    {
        if (!forceRefresh && _token != null && DateTimeOffset.UtcNow < _tokenExpiresAt - ExpirySkew) return _token;

        await _tokenLock.WaitAsync(ct);
        try
        {
            if (!forceRefresh && _token != null && DateTimeOffset.UtcNow < _tokenExpiresAt - ExpirySkew) return _token;

            var http = _httpFactory.CreateClient("graph-mail");
            var tokenUrl = $"https://login.microsoftonline.com/{Uri.EscapeDataString(settings.TenantId!)}/oauth2/v2.0/token";
            using var request = new HttpRequestMessage(HttpMethod.Post, tokenUrl)
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["client_id"] = settings.ClientId!,
                    ["client_secret"] = settings.ClientSecret!,
                    ["scope"] = GraphScope,
                    ["grant_type"] = "client_credentials"
                })
            };

            using var response = await http.SendAsync(request, ct);
            var body = await response.Content.ReadAsStringAsync(ct);
            if (!response.IsSuccessStatusCode)
            {
                var (error, description) = ParseTokenError(body);
                throw new GraphMailException(DescribeTokenFailure((int)response.StatusCode, error, description),
                    (int)response.StatusCode, error);
            }

            using var doc = JsonDocument.Parse(body);
            var accessToken = doc.RootElement.TryGetProperty("access_token", out var t) ? t.GetString() : null;
            if (string.IsNullOrWhiteSpace(accessToken))
                throw new GraphMailException("Microsoft Entra ID returned no access token.");
            var seconds = doc.RootElement.TryGetProperty("expires_in", out var e) && e.TryGetInt32(out var s) ? s : 3600;

            _token = accessToken;
            _tokenExpiresAt = DateTimeOffset.UtcNow.AddSeconds(seconds);
            _logger.LogInformation("Microsoft Graph access token acquired; valid for {Seconds}s.", seconds);
            return _token;
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    private static (string? Code, string? Message) ParseGraphError(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("error", out var err) && err.ValueKind == JsonValueKind.Object)
                return (err.TryGetProperty("code", out var c) ? c.GetString() : null,
                        err.TryGetProperty("message", out var m) ? Trim(m.GetString()) : null);
        }
        catch (JsonException) { }
        return (null, null);
    }

    private static (string? Error, string? Description) ParseTokenError(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            return (doc.RootElement.TryGetProperty("error", out var e) ? e.GetString() : null,
                    doc.RootElement.TryGetProperty("error_description", out var d) ? Trim(d.GetString()?.Split('\r', '\n')[0]) : null);
        }
        catch (JsonException) { return (null, null); }
    }

    private static string? Trim(string? value) =>
        value == null ? null : value.Length > 300 ? value[..300] + "..." : value;

    private static string DescribeTokenFailure(int status, string? error, string? description)
    {
        var hint = error switch
        {
            "invalid_client" => "The client secret is wrong, expired or not yet active. Create a new secret in the app registration and update GRAPH_CLIENT_SECRET.",
            "unauthorized_client" or "invalid_request" => "Check GRAPH_TENANT_ID and GRAPH_CLIENT_ID.",
            "invalid_scope" => "The app is not allowed to request Microsoft Graph application permissions.",
            _ => "Check GRAPH_TENANT_ID, GRAPH_CLIENT_ID and GRAPH_CLIENT_SECRET."
        };
        return $"Could not get a Microsoft Graph access token (HTTP {status}, {error ?? "unknown_error"}). {hint} {description}".Trim();
    }

    private static string Describe(int status, string? code, string? message, HttpResponseMessage response, string? requestId)
    {
        var hint = status switch
        {
            403 => "Access denied: the app needs the Microsoft Graph 'Mail.Send' APPLICATION permission with admin consent, and any Exchange Application Access Policy must include the sender mailbox.",
            404 => "The sender mailbox was not found: check GRAPH_SENDER_EMAIL and that it is a licensed Exchange Online mailbox.",
            400 => "Graph rejected the message as invalid.",
            401 => "Graph rejected the access token even after a refresh.",
            429 => "Microsoft Graph is throttling requests" + (response.Headers.RetryAfter?.Delta is { } d ? $" (retry after {(int)d.TotalSeconds}s)." : "."),
            >= 500 => "Microsoft Graph is temporarily unavailable.",
            _ => "Microsoft Graph returned an unexpected response."
        };
        return $"Microsoft Graph sendMail failed (HTTP {status}, {code ?? "no_error_code"}). {hint}"
             + (message != null ? " " + message : "")
             + (requestId != null ? $" request-id={requestId}" : "");
    }
}
