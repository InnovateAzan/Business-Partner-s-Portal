using BusinessPartnerPortal.Api.Auth;
using BusinessPartnerPortal.Api.Common;
using BusinessPartnerPortal.Api.Data;
using BusinessPartnerPortal.Api.Domain;
using BusinessPartnerPortal.Api.Security;
using BusinessPartnerPortal.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace BusinessPartnerPortal.Api.Features.Auth;

/// <summary>
/// Microsoft 365 sign-in for INTERNAL and ADMIN users. Endpoints are anonymous because they run before a session exists.
/// start -> Microsoft -> callback (portal checks the user) -> frontend /sso-callback -> exchange -> portal JWT.
/// </summary>
public static class MicrosoftSsoEndpoints
{
    private const string StateCookie = "bpp_sso_state";

    public sealed record ExchangeRequest(string Code);

    public static void Map(RouteGroupBuilder group)
    {
        // What the login page needs to know: show the Microsoft button? is password login locked for staff?
        group.MapGet(
            "/sso-config",
            (MicrosoftSsoService sso) =>
            {
                var s = sso.Load();
                // enabled only needs the switch (so the button can be previewed); sign-in itself still needs full config.
                return Results.Ok(new { enabled = s.Enabled, enforce = s.IsReady && s.Enforce, domain = s.AllowedDomain });
            })
            .AllowAnonymous();

        group.MapGet(
            "/microsoft/start",
            async (MicrosoftSsoService sso, HttpContext http, ILogger<MicrosoftSsoService> logger, CancellationToken ct, string? login_hint = null) =>
            {
                var frontend = sso.Load().FrontendUrl;
                try
                {
                    var (url, state) = await sso.CreateAuthorizeUrlAsync(login_hint, ct);
                    http.Response.Cookies.Append(StateCookie, state, new CookieOptions
                    {
                        HttpOnly = true,
                        Secure = http.Request.IsHttps,
                        SameSite = SameSiteMode.Lax,
                        MaxAge = TimeSpan.FromMinutes(10),
                        Path = "/api/v1/auth/microsoft"
                    });
                    return Results.Redirect(url);
                }
                catch (SsoException ex)
                {
                    return Results.Redirect($"{frontend}/login?sso_error={ex.Code}");
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogError(ex, "Could not start Microsoft sign-in.");
                    return Results.Redirect($"{frontend}/login?sso_error=failed");
                }
            })
            .AllowAnonymous();

        group.MapGet(
            "/microsoft/callback",
            async (HttpContext http, MicrosoftSsoService sso, AppDbContext db, ILogger<MicrosoftSsoService> logger, CancellationToken ct) =>
            {
                var frontend = sso.Load().FrontendUrl;
                IResult Fail(string reason) => Results.Redirect($"{frontend}/login?sso_error={reason}");

                var query = http.Request.Query;
                var browserState = http.Request.Cookies[StateCookie];
                http.Response.Cookies.Delete(StateCookie, new CookieOptions { Path = "/api/v1/auth/microsoft" });

                // The user closed the Microsoft page or Microsoft refused: query has error=... and no code.
                if (query.ContainsKey("error"))
                {
                    logger.LogWarning("SSO_LOGIN_CANCELLED Microsoft returned error={Error}", (string?)query["error"]);
                    return Fail("cancelled");
                }

                string code = query["code"].ToString();
                string state = query["state"].ToString();
                if (string.IsNullOrWhiteSpace(code) || string.IsNullOrWhiteSpace(state)) return Fail("failed");

                SsoIdentity identity;
                try
                {
                    identity = await sso.CompleteAsync(code, state, browserState, ct);
                }
                catch (SsoException ex)
                {
                    logger.LogWarning("SSO_LOGIN_FAILED Reason={Code} Detail={Detail}", ex.Code, ex.Message);
                    return Fail(ex.Code);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogError(ex, "SSO_LOGIN_FAILED Unexpected error during Microsoft sign-in.");
                    return Fail("failed");
                }

                // 1) the account already linked to this Microsoft object id, 2) otherwise the portal user with this email.
                var link = await db.UserSso.FirstOrDefaultAsync(x => x.ExternalId == identity.ObjectId, ct);
                User? user = link is null
                    ? null
                    : await db.Users.FirstOrDefaultAsync(x => x.Id == link.UserId, ct);

                if (user is null)
                {
                    user = await db.Users.FirstOrDefaultAsync(x => x.Email.ToLower() == identity.Email, ct);
                    if (user is not null)
                    {
                        link = await db.UserSso.FirstOrDefaultAsync(x => x.UserId == user.Id, ct);
                        if (link?.ExternalId is { Length: > 0 } && link.ExternalId != identity.ObjectId)
                        {
                            await WriteAuditAsync(db, user.Id, "USER_SSO_LOGIN_BLOCKED", ct);
                            logger.LogWarning("SSO_LOGIN_FAILED Reason=mismatch UserId={UserId}", user.Id);
                            return Fail("mismatch");
                        }
                    }
                }

                if (user is null)
                {
                    logger.LogWarning("SSO_LOGIN_FAILED Reason=not_registered Email={Email}", identity.Email);
                    return Fail("not_registered");
                }

                if (!user.IsActive)
                {
                    await WriteAuditAsync(db, user.Id, "USER_SSO_LOGIN_BLOCKED", ct);
                    logger.LogWarning("SSO_LOGIN_FAILED Reason=inactive UserId={UserId}", user.Id);
                    return Fail("inactive");
                }

                if (!IsStaff(user))
                {
                    await WriteAuditAsync(db, user.Id, "USER_SSO_LOGIN_BLOCKED", ct);
                    logger.LogWarning("SSO_LOGIN_FAILED Reason=vendor UserId={UserId}", user.Id);
                    return Fail("vendor");
                }

                var now = DateTimeOffset.UtcNow;
                link ??= await db.UserSso.FirstOrDefaultAsync(x => x.UserId == user.Id, ct);
                if (link is null)
                {
                    link = new UserSso { UserId = user.Id, CreatedAt = now };
                    db.UserSso.Add(link);
                }
                link.ExternalId = identity.ObjectId;
                link.LastSsoLoginAt = now;
                link.UpdatedAt = now;
                user.LastLoginAt = now;
                user.UpdatedAt = now;
                await db.SaveChangesAsync(ct);

                await WriteAuditAsync(db, user.Id, "USER_SSO_LOGIN", ct);
                logger.LogInformation("SSO_LOGIN_SUCCESS UserId={UserId}", user.Id);

                return Results.Redirect($"{frontend}/sso-callback?code={Uri.EscapeDataString(sso.CreateExchangeCode(user.Id))}");
            })
            .AllowAnonymous();

        // The browser swaps the one-time code for the normal portal login response (token, roles, permissions).
        // Microsoft already did MFA, so the portal's own login OTP is not asked again.
        group.MapPost(
            "/microsoft/exchange",
            async (ExchangeRequest request, MicrosoftSsoService sso, AppDbContext db, JwtTokenService jwt, CancellationToken ct) =>
            {
                var userId = string.IsNullOrWhiteSpace(request.Code) ? null : sso.RedeemExchangeCode(request.Code);
                if (userId is null)
                    throw new ApiException(401, "The sign-in link expired. Please sign in with Microsoft again.");

                var user = await db.Users.FirstOrDefaultAsync(x => x.Id == userId.Value && x.IsActive, ct);
                if (user is null || !IsStaff(user))
                    throw new ApiException(401, "The sign-in link is not valid. Please sign in with Microsoft again.");

                return await AuthEndpoints.CreateLoginResponseAsync(user, db, jwt, ct);
            })
            .AllowAnonymous();
    }

    private static bool IsStaff(User user) =>
        string.Equals(user.UserType, "INTERNAL", StringComparison.OrdinalIgnoreCase)
        || string.Equals(user.UserType, "ADMIN", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// When M365_SSO_ENFORCE is on, internal and admin users cannot use the password form,
    /// except users an administrator marked "allow password login" (for example the emergency admin).
    /// Called after the password was verified, so it never reveals which emails exist.
    /// </summary>
    public static async Task EnsurePasswordLoginAllowedAsync(User user, MicrosoftSsoService sso, AppDbContext db, CancellationToken ct)
    {
        var settings = sso.Load();
        if (!settings.IsReady || !settings.Enforce || !IsStaff(user)) return;

        var allowed = await db.UserSso
            .Where(x => x.UserId == user.Id)
            .Select(x => x.AllowPasswordLogin)
            .FirstOrDefaultAsync(ct);
        if (!allowed)
            throw new ApiException(403, "Internal and admin accounts sign in with Microsoft. Use the Sign in with Microsoft button.");
    }

    private static Task<int> WriteAuditAsync(AppDbContext db, Guid userId, string action, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $@"INSERT INTO audit.audit_logs (user_id, action, entity_type, entity_id, created_at) VALUES ({userId}, {action}, {"User"}, {userId}, {DateTimeOffset.UtcNow})",
            ct);
}
