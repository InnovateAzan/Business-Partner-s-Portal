using System.Net.Mail;
using Azure.Identity;
using Microsoft.Graph;
using Microsoft.Graph.Models.ODataErrors;
using Microsoft.Graph.Users.Item.SendMail;
using GraphAttachment = Microsoft.Graph.Models.Attachment;
using GraphBodyType = Microsoft.Graph.Models.BodyType;
using GraphEmailAddress = Microsoft.Graph.Models.EmailAddress;
using GraphFileAttachment = Microsoft.Graph.Models.FileAttachment;
using GraphItemBody = Microsoft.Graph.Models.ItemBody;
using GraphMessage = Microsoft.Graph.Models.Message;
using GraphRecipient = Microsoft.Graph.Models.Recipient;
using KiotaApiException = Microsoft.Kiota.Abstractions.ApiException;

namespace BusinessPartnerPortal.Api.Services;

/// <summary>Failure while talking to Microsoft Entra ID or Microsoft Graph. Never contains secrets or tokens.</summary>
public sealed class GraphMailException(string message, int? statusCode = null, string? graphCode = null, Exception? inner = null)
    : Exception(message, inner)
{
    public int? StatusCode { get; } = statusCode;
    public string? GraphErrorCode { get; } = graphCode;
}

/// <summary>One file attached to a portal email.</summary>
public sealed record EmailAttachment(string FileName, byte[] Content, string ContentType = "application/octet-stream");

/// <summary>A portal email: HTML or plain text, several recipients, CC, BCC and attachments.</summary>
public sealed record PortalEmail(
    IReadOnlyList<string> To,
    string Subject,
    string Body,
    bool IsHtml = true,
    IReadOnlyList<string>? Cc = null,
    IReadOnlyList<string>? Bcc = null,
    IReadOnlyList<EmailAttachment>? Attachments = null)
{
    /// <summary>The usual single-recipient HTML email used by the existing notifications.</summary>
    public static PortalEmail Html(string to, string subject, string htmlBody) => new(new[] { to }, subject, htmlBody);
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

    /// <summary>Redacted on purpose: the generated record ToString would print the client secret.</summary>
    public override string ToString() => "GraphMailSettings { secrets redacted }";
}

/// <summary>
/// Sends mail through Microsoft Graph (SendMail.PostAsync) using ClientSecretCredential, the
/// https://graph.microsoft.com/.default scope and the Mail.Send application permission.
/// ClientSecretCredential caches and refreshes the access token itself; the token is never read or logged here.
/// The Graph SDK retries 429/503 responses (honouring Retry-After) before an error reaches this class.
/// </summary>
public sealed class GraphMailClient
{
    private static readonly string[] GraphScopes = ["https://graph.microsoft.com/.default"];

    // Graph accepts file attachments up to 3 MB each in a single sendMail request, and the whole JSON request
    // (attachments are base64, about 4/3 of their size) has to stay under roughly 4 MB.
    public const int MaxAttachmentBytes = 3 * 1024 * 1024;
    public const int MaxTotalAttachmentBytes = 3 * 1024 * 1024;

    private readonly IConfiguration _config;
    private readonly ILogger<GraphMailClient> _logger;
    private readonly object _clientLock = new();
    private GraphServiceClient? _client;
    private GraphMailSettings? _clientSettings;

    public GraphMailClient(IConfiguration config, ILogger<GraphMailClient> logger)
    {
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

    /// <summary>Sends one single-recipient HTML email (the shape every existing notification uses).</summary>
    public Task<(string Sender, int StatusCode)> SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct) =>
        SendAsync(PortalEmail.Html(recipient, subject, htmlBody), ct);

    /// <summary>
    /// Sends one email. Returns the sender address and HTTP 202: Graph has ACCEPTED the message for delivery.
    /// That is not proof the recipient received it; bounces and spam filtering happen after this point.
    /// </summary>
    public async Task<(string Sender, int StatusCode)> SendAsync(PortalEmail email, CancellationToken ct)
    {
        var settings = LoadSettings();
        var missing = settings.Missing();
        if (missing.Count > 0)
            throw new GraphMailException("Microsoft Graph email is not configured. Missing setting(s): " + string.Join(", ", missing) + ".");

        var sender = NormalizeAddress(settings.SenderEmail!, "GRAPH_SENDER_EMAIL");
        var to = NormalizeAll(email.To, "recipient");
        if (to.Count == 0) throw new GraphMailException("The email has no recipient.");
        var cc = NormalizeAll(email.Cc, "CC recipient");
        var bcc = NormalizeAll(email.Bcc, "BCC recipient");
        var attachments = BuildAttachments(email.Attachments);

        var body = new SendMailPostRequestBody
        {
            Message = new GraphMessage
            {
                Subject = email.Subject,
                Body = new GraphItemBody
                {
                    ContentType = email.IsHtml ? GraphBodyType.Html : GraphBodyType.Text,
                    Content = email.Body
                },
                ToRecipients = to.Select(ToRecipient).ToList()
            },
            SaveToSentItems = true
        };

        // Only send these properties when they have content: Graph rejects a null/empty 'attachments' value.
        if (cc.Count > 0) body.Message.CcRecipients = cc.Select(ToRecipient).ToList();
        if (bcc.Count > 0) body.Message.BccRecipients = bcc.Select(ToRecipient).ToList();
        if (attachments is { Count: > 0 }) body.Message.Attachments = attachments;

        try
        {
            await GetClient(settings).Users[sender].SendMail.PostAsync(body, cancellationToken: ct);
            return (sender, 202);
        }
        catch (ODataError ex)
        {
            var status = ex.ResponseStatusCode;
            var code = ex.Error?.Code;
            throw new GraphMailException(DescribeGraphFailure(status, code, Trim(ex.Error?.Message)), status, code, ex);
        }
        catch (AuthenticationFailedException ex)
        {
            throw new GraphMailException(DescribeAuthFailure(ex.Message), 401, ExtractAadCode(ex.Message), ex);
        }
        catch (KiotaApiException ex)
        {
            throw new GraphMailException(DescribeGraphFailure(ex.ResponseStatusCode, null, Trim(ex.Message)), ex.ResponseStatusCode, null, ex);
        }
    }

    private GraphServiceClient GetClient(GraphMailSettings settings)
    {
        lock (_clientLock)
        {
            if (_client != null && _clientSettings == settings) return _client;
            var credential = new ClientSecretCredential(settings.TenantId, settings.ClientId, settings.ClientSecret);
            _client = new GraphServiceClient(credential, GraphScopes);
            _clientSettings = settings;
            _logger.LogInformation("Microsoft Graph mail client created for sender {Sender}.", settings.SenderEmail);
            return _client;
        }
    }

    private static GraphRecipient ToRecipient(string address) =>
        new() { EmailAddress = new GraphEmailAddress { Address = address } };

    private static string NormalizeAddress(string value, string what)
    {
        try { return new MailAddress(value.Trim()).Address; }
        catch (FormatException) { throw new GraphMailException($"{what} is not a valid email address."); }
    }

    private static List<string> NormalizeAll(IReadOnlyList<string>? values, string what) =>
        (values ?? Array.Empty<string>()).Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => NormalizeAddress(v, what)).ToList();

    private static List<GraphAttachment>? BuildAttachments(IReadOnlyList<EmailAttachment>? files)
    {
        if (files == null || files.Count == 0) return null;

        long total = 0;
        var list = new List<GraphAttachment>(files.Count);
        foreach (var file in files)
        {
            if (file.Content.Length > MaxAttachmentBytes)
                throw new GraphMailException(
                    $"Attachment '{file.FileName}' is {file.Content.Length / 1024 / 1024.0:0.#} MB; Microsoft Graph sendMail accepts at most {MaxAttachmentBytes / 1024 / 1024} MB per attachment.");
            total += file.Content.Length;
            if (total > MaxTotalAttachmentBytes)
                throw new GraphMailException(
                    $"Attachments total more than {MaxTotalAttachmentBytes / 1024 / 1024} MB, which is the most this email path sends in one request.");

            list.Add(new GraphFileAttachment
            {
                OdataType = "#microsoft.graph.fileAttachment",
                Name = file.FileName,
                ContentType = file.ContentType,
                ContentBytes = file.Content
            });
        }
        return list;
    }

    private static string? Trim(string? value)
    {
        if (value == null) return null;
        var firstLine = value.Split('\r', '\n')[0];
        return firstLine.Length > 300 ? firstLine[..300] + "..." : firstLine;
    }

    private static string? ExtractAadCode(string message)
    {
        var match = System.Text.RegularExpressions.Regex.Match(message, @"AADSTS\d+");
        return match.Success ? match.Value : null;
    }

    private static string DescribeAuthFailure(string message)
    {
        var code = ExtractAadCode(message);
        var hint = code switch
        {
            "AADSTS7000215" or "AADSTS7000222" => "The client secret is wrong or expired. Create a new secret in the app registration and update GRAPH_CLIENT_SECRET (use the secret Value, not the Secret ID).",
            "AADSTS700016" => "The client ID was not found in this tenant. Check GRAPH_CLIENT_ID and GRAPH_TENANT_ID.",
            "AADSTS90002" or "AADSTS900023" => "The tenant was not found. Check GRAPH_TENANT_ID.",
            _ => "Check GRAPH_TENANT_ID, GRAPH_CLIENT_ID and GRAPH_CLIENT_SECRET."
        };
        return $"Could not authenticate to Microsoft Entra ID ({code ?? "no AADSTS code"}). {hint}";
    }

    private static string DescribeGraphFailure(int status, string? code, string? message)
    {
        var hint = status switch
        {
            401 => "Graph rejected the access token. Check the app registration and the client secret.",
            403 => "Access denied: the app needs the Microsoft Graph 'Mail.Send' APPLICATION permission with admin consent, and any Exchange Application Access Policy must include the sender mailbox.",
            404 => "The sender mailbox was not found: check GRAPH_SENDER_EMAIL and that it is a licensed Exchange Online mailbox.",
            400 => "Graph rejected the message as invalid.",
            413 => "The message is too large for Graph sendMail (reduce or remove attachments).",
            429 => "Microsoft Graph is throttling requests and retries did not clear it. Try again later.",
            >= 500 => "Microsoft Graph is temporarily unavailable.",
            _ => "Microsoft Graph returned an unexpected response."
        };
        return $"Microsoft Graph sendMail failed (HTTP {status}, {code ?? "no_error_code"}). {hint}" + (message != null ? " " + message : "");
    }
}
