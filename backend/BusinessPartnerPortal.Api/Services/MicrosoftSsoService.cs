using System.IdentityModel.Tokens.Jwt;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace BusinessPartnerPortal.Api.Services;

/// <summary>A sign-in failure with a short code the login page turns into a message. Never carries secrets.</summary>
public sealed class SsoException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

public sealed record SsoSettings(
    bool Enabled, bool Enforce, string? TenantId, string? ClientId, string? ClientSecret, string? RedirectUri, string FrontendUrl, string AllowedDomain)
{
    public IReadOnlyList<string> Missing()
    {
        var missing = new List<string>();
        if (string.IsNullOrWhiteSpace(TenantId)) missing.Add("M365_SSO_TENANT_ID");
        if (string.IsNullOrWhiteSpace(ClientId)) missing.Add("M365_SSO_CLIENT_ID");
        if (string.IsNullOrWhiteSpace(ClientSecret)) missing.Add("M365_SSO_CLIENT_SECRET");
        if (string.IsNullOrWhiteSpace(RedirectUri)) missing.Add("M365_SSO_REDIRECT_URI");
        return missing;
    }

    /// <summary>True only when SSO is switched on and fully configured.</summary>
    public bool IsReady => Enabled && Missing().Count == 0;

    public override string ToString() => "SsoSettings { secrets redacted }";
}

public sealed record SsoIdentity(string ObjectId, string Email, string? Name);

/// <summary>
/// Microsoft Entra ID sign-in (OpenID Connect authorization code flow with PKCE, confidential client).
/// Validates the id_token (signature, issuer, audience, expiry, nonce, tenant) and hands back who signed in.
/// The portal then issues its own JWT, so roles and permissions keep working unchanged.
/// </summary>
public sealed class MicrosoftSsoService
{
    private sealed record Pending(string Nonce, string CodeVerifier);

    private readonly IConfiguration _config;
    private readonly IHttpClientFactory _httpFactory;
    private readonly IMemoryCache _cache;
    private readonly ILogger<MicrosoftSsoService> _logger;
    private readonly object _lock = new();
    private ConfigurationManager<OpenIdConnectConfiguration>? _oidc;
    private string? _oidcTenant;

    public MicrosoftSsoService(IConfiguration config, IHttpClientFactory httpFactory, IMemoryCache cache, ILogger<MicrosoftSsoService> logger)
    {
        _config = config;
        _httpFactory = httpFactory;
        _cache = cache;
        _logger = logger;
    }

    public SsoSettings Load() => new(
        Bool("M365_SSO_ENABLED"),
        Bool("M365_SSO_ENFORCE"),
        Setting("M365_SSO_TENANT_ID"),
        Setting("M365_SSO_CLIENT_ID"),
        Setting("M365_SSO_CLIENT_SECRET"),
        Setting("M365_SSO_REDIRECT_URI") ?? "http://localhost:8099/api/v1/auth/microsoft/callback",
        (Setting("M365_SSO_FRONTEND_URL") ?? "http://localhost:8088").TrimEnd('/'),
        (Setting("M365_SSO_ALLOWED_DOMAIN") ?? "pakistancables.com").TrimStart('@').ToLowerInvariant());

    private string? Setting(string key)
    {
        var env = Environment.GetEnvironmentVariable(key);
        if (!string.IsNullOrWhiteSpace(env)) return env.Trim();
        var value = _config[key];
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private bool Bool(string key) => bool.TryParse(Setting(key), out var v) && v;

    private static string RandomToken() => Base64Url(RandomNumberGenerator.GetBytes(32));

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private async Task<OpenIdConnectConfiguration> GetConfigAsync(SsoSettings s, CancellationToken ct)
    {
        ConfigurationManager<OpenIdConnectConfiguration> manager;
        lock (_lock)
        {
            if (_oidc == null || _oidcTenant != s.TenantId)
            {
                _oidc = new ConfigurationManager<OpenIdConnectConfiguration>(
                    $"https://login.microsoftonline.com/{s.TenantId}/v2.0/.well-known/openid-configuration",
                    new OpenIdConnectConfigurationRetriever(),
                    new HttpDocumentRetriever(_httpFactory.CreateClient()) { RequireHttps = true });
                _oidcTenant = s.TenantId;
            }
            manager = _oidc;
        }
        return await manager.GetConfigurationAsync(ct);
    }

    /// <summary>Builds the Microsoft sign-in URL and remembers state, nonce and the PKCE verifier for 10 minutes.</summary>
    public async Task<(string Url, string State)> CreateAuthorizeUrlAsync(string? loginHint, CancellationToken ct)
    {
        var s = Load();
        if (!s.IsReady) throw new SsoException("disabled", "Microsoft sign-in is not enabled.");

        var config = await GetConfigAsync(s, ct);
        var state = RandomToken();
        var nonce = RandomToken();
        var verifier = RandomToken();
        var challenge = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
        _cache.Set("sso:state:" + state, new Pending(nonce, verifier), TimeSpan.FromMinutes(10));

        var query = new Dictionary<string, string>
        {
            ["client_id"] = s.ClientId!,
            ["response_type"] = "code",
            ["redirect_uri"] = s.RedirectUri!,
            ["response_mode"] = "query",
            ["scope"] = "openid profile email",
            ["state"] = state,
            ["nonce"] = nonce,
            ["code_challenge"] = challenge,
            ["code_challenge_method"] = "S256",
            ["prompt"] = "select_account"
        };
        // Pre-fill the Microsoft sign-in box with the email the user already typed (only for company addresses).
        if (!string.IsNullOrWhiteSpace(loginHint) && loginHint.Length <= 254
            && loginHint.EndsWith("@" + s.AllowedDomain, StringComparison.OrdinalIgnoreCase))
            query["login_hint"] = loginHint.Trim();
        var url = config.AuthorizationEndpoint + "?" + string.Join("&", query.Select(kv => kv.Key + "=" + Uri.EscapeDataString(kv.Value)));
        return (url, state);
    }

    /// <summary>Completes the sign-in: checks state, exchanges the code, validates the id_token.</summary>
    public async Task<SsoIdentity> CompleteAsync(string code, string state, string? browserState, CancellationToken ct)
    {
        var s = Load();
        if (!s.IsReady) throw new SsoException("disabled", "Microsoft sign-in is not enabled.");

        var key = "sso:state:" + state;
        if (!_cache.TryGetValue(key, out Pending? pending) || pending == null)
            throw new SsoException("failed", "Sign-in session expired or unknown state.");
        _cache.Remove(key);
        // The state must also match the cookie set in this browser when the sign-in started (blocks login CSRF).
        if (!string.Equals(browserState, state, StringComparison.Ordinal))
            throw new SsoException("failed", "State cookie does not match.");

        var config = await GetConfigAsync(s, ct);
        var http = _httpFactory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, config.TokenEndpoint)
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = s.ClientId!,
                ["client_secret"] = s.ClientSecret!,
                ["grant_type"] = "authorization_code",
                ["code"] = code,
                ["redirect_uri"] = s.RedirectUri!,
                ["code_verifier"] = pending.CodeVerifier,
                ["scope"] = "openid profile email"
            })
        };
        using var response = await http.SendAsync(request, ct);
        var body = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            // Log only the error code and the first line of the description; never the request or any token.
            string? error = null, description = null;
            try
            {
                using var err = JsonDocument.Parse(body);
                error = err.RootElement.TryGetProperty("error", out var e) ? e.GetString() : null;
                description = err.RootElement.TryGetProperty("error_description", out var d) ? d.GetString()?.Split('\r', '\n')[0] : null;
            }
            catch (JsonException) { }
            _logger.LogError("Microsoft SSO token request failed: HTTP {Status} {Error} {Description}", (int)response.StatusCode, error, description);
            throw new SsoException("failed", "Microsoft rejected the sign-in code.");
        }

        string? idToken;
        using (var doc = JsonDocument.Parse(body))
            idToken = doc.RootElement.TryGetProperty("id_token", out var t) ? t.GetString() : null;
        if (string.IsNullOrWhiteSpace(idToken))
            throw new SsoException("failed", "Microsoft returned no id_token.");

        JwtSecurityToken jwt;
        try { jwt = Validate(idToken, s, config); }
        catch (SecurityTokenSignatureKeyNotFoundException)
        {
            // Microsoft rotated its signing keys: refresh once and try again.
            _oidc?.RequestRefresh();
            config = await GetConfigAsync(s, ct);
            jwt = Validate(idToken, s, config);
        }
        catch (SecurityTokenException ex)
        {
            _logger.LogWarning("Microsoft SSO id_token rejected: {Reason}", ex.GetType().Name);
            throw new SsoException("failed", "The Microsoft id_token is not valid.");
        }

        string? Claim(string type) => jwt.Claims.FirstOrDefault(c => c.Type == type)?.Value;

        if (!string.Equals(Claim("nonce"), pending.Nonce, StringComparison.Ordinal))
            throw new SsoException("failed", "Nonce mismatch.");
        if (!string.Equals(Claim("tid"), s.TenantId, StringComparison.OrdinalIgnoreCase))
            throw new SsoException("tenant", "Account belongs to a different tenant.");

        var oid = Claim("oid");
        var preferred = Claim("preferred_username");
        var email = Claim("email") ?? preferred ?? Claim("upn");
        if (string.IsNullOrWhiteSpace(oid) || string.IsNullOrWhiteSpace(email))
            throw new SsoException("failed", "The Microsoft account has no object id or email.");
        // Guest (B2B) accounts carry #EXT# in their user name: only real company members may sign in.
        if ((preferred ?? "").Contains("#EXT#", StringComparison.OrdinalIgnoreCase) || email.Contains("#EXT#", StringComparison.OrdinalIgnoreCase))
            throw new SsoException("guest", "Guest accounts cannot sign in.");

        var normalized = email.Trim().ToLowerInvariant();
        if (!normalized.EndsWith("@" + s.AllowedDomain, StringComparison.Ordinal))
            throw new SsoException("tenant", "Email domain is not allowed.");

        return new SsoIdentity(oid, normalized, Claim("name"));
    }

    private static JwtSecurityToken Validate(string idToken, SsoSettings s, OpenIdConnectConfiguration config)
    {
        var parameters = new TokenValidationParameters
        {
            ValidIssuer = $"https://login.microsoftonline.com/{s.TenantId}/v2.0",
            ValidAudience = s.ClientId,
            IssuerSigningKeys = config.SigningKeys,
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateIssuerSigningKey = true,
            ValidateLifetime = true,
            RequireSignedTokens = true,
            ClockSkew = TimeSpan.FromMinutes(2)
        };
        new JwtSecurityTokenHandler().ValidateToken(idToken, parameters, out var validated);
        return (JwtSecurityToken)validated;
    }

    /// <summary>One-time code the browser swaps for the portal token, so no token ever travels in a URL. Valid 90 seconds.</summary>
    public string CreateExchangeCode(Guid userId)
    {
        var code = RandomToken();
        _cache.Set("sso:code:" + code, userId, TimeSpan.FromSeconds(90));
        return code;
    }

    public Guid? RedeemExchangeCode(string code)
    {
        var key = "sso:code:" + code;
        if (_cache.TryGetValue(key, out Guid userId))
        {
            _cache.Remove(key);
            return userId;
        }
        return null;
    }
}
