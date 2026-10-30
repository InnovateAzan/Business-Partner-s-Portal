
using Azure.Identity;
using Microsoft.Graph;
using Microsoft.Graph.Models;
using Microsoft.Graph.Users.Item.SendMail;

namespace BusinessPartnerPortal.Api.Services;

public sealed class Microsoft365EmailService
{
    private readonly IConfiguration _configuration;

    public Microsoft365EmailService(IConfiguration configuration)
    {
        _configuration = configuration;
    }

    public async Task SendEmailAsync(
        string recipientEmail,
        string subject,
        string htmlBody,
        CancellationToken cancellationToken = default)
    {
        string Required(string key) =>
            _configuration[key] is { Length: > 0 } value
                ? value
                : throw new InvalidOperationException(
                    $"Missing configuration: {key}");

        var credential = new ClientSecretCredential(
            Required("Microsoft365:TenantId"),
            Required("Microsoft365:ClientId"),
            Required("Microsoft365:ClientSecret"));

        var senderEmail = Required("Microsoft365:SenderEmail");

        var graphClient = new GraphServiceClient(
            credential,
            new[] { "https://graph.microsoft.com/.default" });

        var request = new SendMailPostRequestBody
        {
            Message = new Message
            {
                Subject = subject,
                Body = new ItemBody
                {
                    ContentType = BodyType.Html,
                    Content = htmlBody
                },
                ToRecipients = new List<Recipient>
                {
                    new()
                    {
                        EmailAddress = new EmailAddress
                        {
                            Address = recipientEmail
                        }
                    }
                }
            },
            SaveToSentItems = true
        };

        await graphClient.Users[senderEmail]
            .SendMail.PostAsync(
                request,
                cancellationToken: cancellationToken);
    }
}
