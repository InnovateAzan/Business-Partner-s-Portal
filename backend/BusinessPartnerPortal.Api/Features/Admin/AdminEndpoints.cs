using BusinessPartnerPortal.Api.Common;
using BusinessPartnerPortal.Api.Data;
using BusinessPartnerPortal.Api.Domain;
using BusinessPartnerPortal.Api.Security;
using BusinessPartnerPortal.Api.Services;

using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace BusinessPartnerPortal.Api.Features.Admin;

public static class AdminEndpoints
{
    public static IEndpointRouteBuilder MapAdminEndpoints(
        this IEndpointRouteBuilder app)
    {
        var group = app
            .MapGroup("/api/v1/admin")
            .RequireAuthorization()
            .WithTags("Admin");

        // =========================================================
        // ROLES
        // =========================================================

        group.MapGet(
            "/roles",
            async (
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var roles =
                    await db.Roles
                        .Where(x => x.IsActive)
                        .OrderBy(x => x.Name)
                        .Select(
                            x => new
                            {
                                x.Id,
                                x.Code,
                                x.Name
                            })
                        .ToListAsync(ct);

                return Results.Ok(roles);
            });

        // =========================================================
        // CREATE ROLE
        // =========================================================

        group.MapPost(
            "/roles",
            async (
                RoleMutationRequest request,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var name =
                    request.Name
                        .Trim();

                var code =
                    request.Code
                        .Trim()
                        .ToUpperInvariant();

                if (string.IsNullOrWhiteSpace(name))
                {
                    throw new ApiException(
                        400,
                        "Role name is required.");
                }

                if (string.IsNullOrWhiteSpace(code))
                {
                    throw new ApiException(
                        400,
                        "Role code is required.");
                }

                var duplicate =
                    await db.Roles
                        .AnyAsync(
                            x =>
                                x.Code.ToUpper() == code ||
                                x.Name.ToUpper() ==
                                name.ToUpper(),
                            ct);

                if (duplicate)
                {
                    throw new ApiException(
                        409,
                        "A role with this name or code already exists.");
                }

                var role =
                    new Role
                    {
                        Id =
                            Guid.NewGuid(),

                        Code =
                            code,

                        Name =
                            name,

                        IsActive =
                            true
                    };

                db.Roles.Add(role);

                await db.SaveChangesAsync(ct);

                await Audit(
                    db,
                    current.UserId,
                    "ROLE_CREATED",
                    "Role",
                    role.Id,
                    ct);

                return Results.Ok(
                    new
                    {
                        role.Id,
                        role.Code,
                        role.Name
                    });
            });

        // =========================================================
        // ROLE MEMBERS (group-style membership management)
        // =========================================================

        group.MapGet(
            "/roles/{roleId:guid}/members",
            async (
                Guid roleId,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var role =
                    await db.Roles.FirstOrDefaultAsync(x => x.Id == roleId, ct)
                    ?? throw new ApiException(404, "Role not found.");

                var memberIds =
                    await db.UserRoles
                        .Where(x => x.RoleId == roleId)
                        .Select(x => x.UserId)
                        .ToListAsync(ct);

                var members =
                    await db.Users
                        .Where(x => memberIds.Contains(x.Id))
                        .OrderBy(x => x.FullName)
                        .Select(x => new { x.Id, x.FullName, x.Email, x.UserType, x.IsActive })
                        .ToListAsync(ct);

                var candidates =
                    await db.Users
                        .Where(x => x.IsActive &&
                                    x.UserType == "INTERNAL" &&
                                    !memberIds.Contains(x.Id))
                        .OrderBy(x => x.FullName)
                        .Select(x => new { x.Id, x.FullName, x.Email })
                        .ToListAsync(ct);

                return Results.Ok(
                    new
                    {
                        role = new { role.Id, role.Code, role.Name },
                        locked = IsMembershipLocked(role),
                        members,
                        candidates
                    });
            });

        group.MapPost(
            "/roles/{roleId:guid}/members",
            async (
                Guid roleId,
                RoleMemberRequest request,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var role =
                    await db.Roles.FirstOrDefaultAsync(x => x.Id == roleId, ct)
                    ?? throw new ApiException(404, "Role not found.");

                if (IsMembershipLocked(role))
                    throw new ApiException(400, "Members of this role cannot be changed here.");

                var user =
                    await db.Users.FirstOrDefaultAsync(x => x.Id == request.UserId, ct)
                    ?? throw new ApiException(404, "User not found.");

                if (user.UserType != "INTERNAL")
                    throw new ApiException(400, "Only internal users can be added to a role from here.");

                if (!await db.UserRoles.AnyAsync(x => x.UserId == user.Id && x.RoleId == roleId, ct))
                {
                    db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = roleId });
                    await db.SaveChangesAsync(ct);
                    await Audit(db, current.UserId, "ROLE_MEMBER_ADDED", "Role", roleId, ct);
                }

                return Results.Ok(new { roleId, userId = user.Id });
            });

        group.MapDelete(
            "/roles/{roleId:guid}/members/{userId:guid}",
            async (
                Guid roleId,
                Guid userId,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var role =
                    await db.Roles.FirstOrDefaultAsync(x => x.Id == roleId, ct)
                    ?? throw new ApiException(404, "Role not found.");

                if (IsMembershipLocked(role))
                    throw new ApiException(400, "Members of this role cannot be changed here.");

                var link =
                    await db.UserRoles.FirstOrDefaultAsync(x => x.UserId == userId && x.RoleId == roleId, ct);

                if (link is not null)
                {
                    db.UserRoles.Remove(link);
                    await db.SaveChangesAsync(ct);
                    await Audit(db, current.UserId, "ROLE_MEMBER_REMOVED", "Role", roleId, ct);
                }

                return Results.Ok(new { roleId, userId });
            });

        // =========================================================
        // PERMISSIONS
        // =========================================================

        group.MapGet(
            "/permissions",
            async (
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var permissions =
                    await db.Permissions
                        .OrderBy(x => x.Code)
                        .Select(
                            x => new
                            {
                                x.Id,
                                x.Code,
                                x.Name
                            })
                        .ToListAsync(ct);

                return Results.Ok(
                    permissions);
            });

        // =========================================================
        // ROLE PERMISSIONS
        // =========================================================

        group.MapGet(
            "/roles/{roleId:guid}/permissions",
            async (
                Guid roleId,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var role =
                    await db.Roles
                        .FirstOrDefaultAsync(
                            x =>
                                x.Id ==
                                roleId,
                            ct)
                    ?? throw new ApiException(
                        404,
                        "Role not found.");

                /*
                 * ADMIN permissions are implicit/unrestricted.
                 *
                 * Return all IDs so frontend can show
                 * all checked.
                 */
                if (
                    role.Code.Equals(
                        "ADMIN",
                        StringComparison.OrdinalIgnoreCase))
                {
                    var allIds =
                        await db.Permissions
                            .Select(x => x.Id)
                            .ToListAsync(ct);

                    return Results.Ok(
                        allIds);
                }

                var ids =
                    await db.RolePermissions
                        .Where(
                            x =>
                                x.RoleId ==
                                roleId)
                        .Select(
                            x =>
                                x.PermissionId)
                        .ToListAsync(ct);

                return Results.Ok(ids);
            });

        group.MapPut(
            "/roles/{roleId:guid}/permissions",
            async (
                Guid roleId,
                RolePermissionsRequest request,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var role =
                    await db.Roles
                        .FirstOrDefaultAsync(
                            x =>
                                x.Id ==
                                roleId,
                            ct)
                    ?? throw new ApiException(
                        404,
                        "Role not found.");

                if (
                    role.Code.Equals(
                        "ADMIN",
                        StringComparison.OrdinalIgnoreCase))
                {
                    throw new ApiException(
                        409,
                        "Administrator permissions are implicitly unrestricted and cannot be reduced here.");
                }

                var requestedIds =
                    request.PermissionIds
                    ?? new List<Guid>();

                var valid =
                    await db.Permissions
                        .Where(
                            x =>
                                requestedIds.Contains(
                                    x.Id))
                        .Select(x => x.Id)
                        .ToListAsync(ct);

                var existing =
                    await db.RolePermissions
                        .Where(
                            x =>
                                x.RoleId ==
                                roleId)
                        .ToListAsync(ct);

                db.RolePermissions.RemoveRange(
                    existing);

                foreach (
                    var permissionId
                    in valid)
                {
                    db.RolePermissions.Add(
                        new RolePermission
                        {
                            RoleId =
                                roleId,

                            PermissionId =
                                permissionId
                        });
                }

                await db.SaveChangesAsync(ct);

                await Audit(
                    db,
                    current.UserId,
                    "ROLE_PERMISSIONS_UPDATED",
                    "Role",
                    roleId,
                    ct);

                return Results.Ok(
                    new
                    {
                        roleId,
                        permissionIds =
                            valid
                    });
            });

        // =========================================================
        // USERS
        // =========================================================

        group.MapGet(
            "/users",
            async (
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var users =
                    await db.Users
                        .Where(x =>
                            x.UserType != "VENDOR" ||
                            db.VendorUsers.Any(mapping =>
                                mapping.UserId == x.Id))
                        .OrderBy(
                            x =>
                                x.FullName)
                        .ToListAsync(ct);

                var result =
                    new List<object>();

                foreach (var user in users)
                {
                    var roles =
                        await (
                            from userRole
                                in db.UserRoles

                            join role
                                in db.Roles

                                on userRole.RoleId
                                equals role.Id

                            where
                                userRole.UserId ==
                                user.Id

                            select
                                role.Code
                        )
                        .ToListAsync(ct);

                    result.Add(
                        new
                        {
                            user.Id,
                            user.FullName,
                            user.Email,
                            user.UserType,
                            user.IsActive,
                            user.IsSuperAdmin,
                            user.LastLoginAt,
                            user.FailedLoginAttempts,
                            user.LockoutUntil,
                            isLocked =
                                user.LockoutUntil is not null &&
                                user.LockoutUntil > DateTimeOffset.UtcNow,
                            roles
                        });
                }

                return Results.Ok(result);
            });

        // =========================================================
        // CREATE USER
        // =========================================================

        group.MapPost(
            "/users",
            async (
                UserMutationRequest request,
                CurrentUser current,
                AppDbContext db,
                PasswordSetupTokenService passwordTokens,
                EmailOtpSender emailSender,
                IConfiguration config,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var email =
                    request.Email
                        .Trim()
                        .ToLowerInvariant();

                if (string.IsNullOrWhiteSpace(request.FullName))
                {
                    throw new ApiException(
                        400,
                        "Full name is required.");
                }

                if (string.IsNullOrWhiteSpace(email))
                {
                    throw new ApiException(
                        400,
                        "Email is required.");
                }

                var requestedRoles =
                    (request.RoleCodes ?? new List<string>())
                        .Where(x => !string.IsNullOrWhiteSpace(x))
                        .Select(x => x.Trim().ToUpperInvariant())
                        .Distinct()
                        .ToList();

                var allowedInternalRoles =
                    new HashSet<string>(
                        new[]
                        {
                            "FINANCE",
                            "SUPPLY_CHAIN"
                        },
                        StringComparer.OrdinalIgnoreCase);

                if (requestedRoles.Count == 0)
                {
                    throw new ApiException(
                        400,
                        "Select Finance / AP or Supply Chain role.");
                }

                if (requestedRoles.Any(x => !allowedInternalRoles.Contains(x)))
                {
                    throw new ApiException(
                        400,
                        "Add User can only onboard Finance / AP and Supply Chain internal users.");
                }

                var exists =
                    await db.Users
                        .AnyAsync(
                            x =>
                                x.Email
                                    .ToLower() ==
                                email,
                            ct);

                if (exists)
                {
                    throw new ApiException(
                        409,
                        "A user with this email already exists.");
                }

                var user =
                    new User
                    {
                        Id =
                            Guid.NewGuid(),

                        FullName =
                            request.FullName
                                .Trim(),

                        Email =
                            email,

                        UserType =
                            "INTERNAL",

                        PasswordHash =
                            null,

                        IsActive =
                            request.IsActive,

                        IsSuperAdmin =
                            false,

                        CreatedAt =
                            DateTimeOffset.UtcNow,

                        UpdatedAt =
                            DateTimeOffset.UtcNow
                    };

                db.Users.Add(user);

                await db.SaveChangesAsync(ct);

                await ReplaceRoles(
                    db,
                    user.Id,
                    requestedRoles,
                    ct);

                await Audit(
                    db,
                    current.UserId,
                    "USER_CREATED",
                    "User",
                    user.Id,
                    ct);

                var token =
                    passwordTokens.Create(
                        user);

                var frontendUrl =
                    FrontendUrlResolver.Resolve(config);

                var setupUrl =
                    $"{frontendUrl}/set-password?token={Uri.EscapeDataString(token)}";

                await emailSender.SendPortalAccessAsync(
                    user.Email,
                    user.FullName,
                    setupUrl,
                    ct);

                return Results.Ok(
                    new
                    {
                        id =
                            user.Id,

                        passwordSetupEmailSent =
                            true
                    });
            });

        // =========================================================
        // UPDATE USER
        // =========================================================

        group.MapPut(
            "/users/{userId:guid}",
            async (
                Guid userId,
                UserMutationRequest request,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var user =
                    await db.Users
                        .FirstOrDefaultAsync(
                            x =>
                                x.Id ==
                                userId,
                            ct)
                    ?? throw new ApiException(
                        404,
                        "User not found.");

                var email =
                    request.Email
                        .Trim()
                        .ToLowerInvariant();

                var duplicate =
                    await db.Users
                        .AnyAsync(
                            x =>
                                x.Id !=
                                    userId &&
                                x.Email
                                    .ToLower() ==
                                email,
                            ct);

                if (duplicate)
                {
                    throw new ApiException(
                        409,
                        "Another user already uses this email.");
                }

                user.FullName =
                    request.FullName.Trim();

                user.Email =
                    email;

                user.UserType =
                    request.UserType
                        .Trim()
                        .ToUpperInvariant();

                user.IsActive =
                    request.IsActive;

                user.IsSuperAdmin =
                    request.IsSuperAdmin;

                user.UpdatedAt =
                    DateTimeOffset.UtcNow;

                if (
                    !string.IsNullOrWhiteSpace(
                        request.Password))
                {
                    if (
                        request.Password.Length <
                        10)
                    {
                        throw new ApiException(
                            400,
                            "Password must be at least 10 characters.");
                    }

                    user.PasswordHash =
                        new PasswordHasher<User>()
                            .HashPassword(
                                user,
                                request.Password);
                }

                await db.SaveChangesAsync(ct);

                await ReplaceRoles(
                    db,
                    user.Id,
                    request.RoleCodes,
                    ct);

                await Audit(
                    db,
                    current.UserId,
                    "USER_UPDATED",
                    "User",
                    user.Id,
                    ct);

                return Results.Ok(
                    new
                    {
                        id =
                            user.Id
                    });
            });

        // =========================================================
        // EMAIL PROVIDER TEST (admin only)
        // =========================================================

        group.MapPost(
            "/email/test",
            async (
                EmailTestRequest? input,
                CurrentUser current,
                AppDbContext db,
                EmailOtpSender emailSender,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var recipient = string.IsNullOrWhiteSpace(input?.To)
                    ? await db.Users.Where(x => x.Id == current.UserId).Select(x => x.Email).FirstOrDefaultAsync(ct)
                    : input!.To!.Trim();
                if (string.IsNullOrWhiteSpace(recipient))
                    return Results.BadRequest(new { message = "No recipient: pass {\"to\":\"user@example.com\"} or sign in with an account that has an email." });

                object? configuration = null;
                try
                {
                    configuration = emailSender.DescribeConfiguration();
                    await emailSender.SendTestEmailAsync(recipient, ct);
                    return Results.Ok(new { message = "Test email was accepted by the configured email provider.", recipient, configuration });
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    // Messages are built without secrets, tokens or links (see GraphMailClient / EmailOtpSender).
                    return Results.Json(new { message = ex.Message, recipient, configuration }, statusCode: StatusCodes.Status502BadGateway);
                }
            });

        // =========================================================
        // MICROSOFT 365 SIGN-IN - per-user overview and password exception
        // =========================================================
        group.MapGet(
            "/sso/users",
            async (CurrentUser current, AppDbContext db, CancellationToken ct) =>
            {
                DemandAdmin(current);
                var rows = await db.UserSso
                    .Select(x => new { userId = x.UserId, linked = x.ExternalId != null, allowPasswordLogin = x.AllowPasswordLogin, lastSsoLoginAt = x.LastSsoLoginAt })
                    .ToListAsync(ct);
                return Results.Ok(rows);
            });

        group.MapPut(
            "/users/{userId:guid}/allow-password-login",
            async (Guid userId, AllowPasswordLoginRequest input, CurrentUser current, AppDbContext db, CancellationToken ct) =>
            {
                DemandAdmin(current);
                var exists = await db.Users.AnyAsync(x => x.Id == userId, ct);
                if (!exists) throw new ApiException(404, "User was not found.");

                var now = DateTimeOffset.UtcNow;
                var link = await db.UserSso.FirstOrDefaultAsync(x => x.UserId == userId, ct);
                if (link is null)
                {
                    link = new UserSso { UserId = userId, CreatedAt = now };
                    db.UserSso.Add(link);
                }
                link.AllowPasswordLogin = input.Allow;
                link.UpdatedAt = now;
                await db.SaveChangesAsync(ct);
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $@"INSERT INTO audit.audit_logs (user_id, action, entity_type, entity_id, created_at) VALUES ({current.UserId}, {(input.Allow ? "USER_PASSWORD_LOGIN_EXCEPTION_ON" : "USER_PASSWORD_LOGIN_EXCEPTION_OFF")}, {"User"}, {userId}, {now})",
                    ct);
                return Results.Ok(new { userId, allowPasswordLogin = input.Allow });
            });

        // =========================================================
        // RESEND PASSWORD SETUP EMAIL - INTERNAL USER
        // =========================================================

        group.MapPost(
            "/users/{userId:guid}/resend-setup-email",
            async (
                Guid userId,
                CurrentUser current,
                AppDbContext db,
                PasswordSetupTokenService passwordTokens,
                EmailOtpSender emailSender,
                IConfiguration config,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var user =
                    await db.Users
                        .FirstOrDefaultAsync(
                            x =>
                                x.Id ==
                                userId,
                            ct)
                    ?? throw new ApiException(
                        404,
                        "User not found.");

                if (
                    !string.Equals(
                        user.UserType,
                        "INTERNAL",
                        StringComparison.OrdinalIgnoreCase))
                {
                    throw new ApiException(
                        400,
                        "Password setup email can be resent here only for internal users.");
                }

                if (!user.IsActive)
                {
                    throw new ApiException(
                        409,
                        "Enable this user before sending a password setup email.");
                }

                var token =
                    passwordTokens.Create(
                        user);

                var frontendUrl =
                    FrontendUrlResolver.Resolve(config);

                var setupUrl =
                    $"{frontendUrl}/set-password?token={Uri.EscapeDataString(token)}";

                try
                {
                    await emailSender.SendPortalAccessAsync(
                        user.Email,
                        user.FullName,
                        setupUrl,
                        ct);
                }
                catch
                {
                    throw new ApiException(
                        500,
                        "Password setup email could not be sent. Please check the user's email address or email configuration.");
                }

                await Audit(
                    db,
                    current.UserId,
                    "USER_PASSWORD_SETUP_EMAIL_RESENT",
                    "User",
                    user.Id,
                    ct);

                return Results.Ok(
                    new
                    {
                        message =
                            "Password setup email has been sent successfully."
                    });
            });

        // =========================================================
        // DELETE USER
        //
        // Administrator-only permanent deletion.
        // Historical business records are retained. References that
        // cannot be null (invoice creator / document uploader) are
        // reassigned to the administrator performing the deletion.
        // Nullable historical actor references are cleared.
        // =========================================================

        group.MapDelete(
            "/users/{userId:guid}",
            async (
                Guid userId,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                if (userId == current.UserId)
                {
                    throw new ApiException(
                        400,
                        "You cannot delete your own signed-in account.");
                }

                var user =
                    await db.Users
                        .FirstOrDefaultAsync(
                            x => x.Id == userId,
                            ct)
                    ?? throw new ApiException(
                        404,
                        "User not found.");

                await using var transaction =
                    await db.Database
                        .BeginTransactionAsync(ct);

                try
                {
                    // -------------------------------------------------
                    // Preserve historical/business rows while removing
                    // the FK dependency on the account being deleted.
                    // -------------------------------------------------

                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE security.users
                        SET created_by = NULL
                        WHERE created_by = {userId}
                        """,
                        ct);

                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE security.user_roles
                        SET assigned_by = NULL
                        WHERE assigned_by = {userId}
                        """,
                        ct);

                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE security.user_permission_overrides
                        SET granted_by = NULL
                        WHERE granted_by = {userId}
                        """,
                        ct);

                    // invoice.invoices.created_by is NOT NULL, so retain
                    // the invoice and assign ownership history to the
                    // administrator performing this controlled deletion.
                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE invoice.invoices
                        SET created_by = {current.UserId}
                        WHERE created_by = {userId}
                        """,
                        ct);

                    // invoice.documents.uploaded_by is also NOT NULL.
                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE invoice.documents
                        SET uploaded_by = {current.UserId}
                        WHERE uploaded_by = {userId}
                        """,
                        ct);

                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE invoice.invoice_status_history
                        SET changed_by = NULL
                        WHERE changed_by = {userId}
                        """,
                        ct);

                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE audit.audit_logs
                        SET user_id = NULL
                        WHERE user_id = {userId}
                        """,
                        ct);

                    // -------------------------------------------------
                    // Remove account-owned security / access records.
                    // -------------------------------------------------

                    var userRoles =
                        await db.UserRoles
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.UserRoles.RemoveRange(userRoles);

                    var permissionOverrides =
                        await db.UserPermissionOverrides
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.UserPermissionOverrides.RemoveRange(
                        permissionOverrides);

                    var vendorMappings =
                        await db.VendorUsers
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.VendorUsers.RemoveRange(vendorMappings);

                    var resetTokens =
                        await db.PasswordResetTokens
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.PasswordResetTokens.RemoveRange(resetTokens);

                    var otpChallenges =
                        await db.LoginOtpChallenges
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.LoginOtpChallenges.RemoveRange(otpChallenges);

                    var trustedDevices =
                        await db.TrustedDevices
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.TrustedDevices.RemoveRange(trustedDevices);

                    var idempotencyRequests =
                        await db.IdempotencyRequests
                            .Where(x => x.UserId == userId)
                            .ToListAsync(ct);

                    db.IdempotencyRequests.RemoveRange(
                        idempotencyRequests);

                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        DELETE FROM notification.notifications
                        WHERE user_id = {userId}
                        """,
                        ct);

                    await db.SaveChangesAsync(ct);

                    // -------------------------------------------------
                    // Finally remove the actual portal identity.
                    // -------------------------------------------------

                    db.Users.Remove(user);
                    await db.SaveChangesAsync(ct);

                    await Audit(
                        db,
                        current.UserId,
                        "USER_DELETED",
                        "User",
                        userId,
                        ct);

                    await transaction.CommitAsync(ct);
                }
                catch (DbUpdateException ex)
                {
                    await transaction.RollbackAsync(ct);

                    throw new ApiException(
                        409,
                        "The user is still referenced by another protected record and could not be permanently deleted. " +
                        "No data was changed. Database error: " +
                        (ex.InnerException?.Message ?? ex.Message));
                }
                catch
                {
                    await transaction.RollbackAsync(ct);
                    throw;
                }

                return Results.Ok(
                    new
                    {
                        userId,
                        message =
                            "User permanently deleted successfully by administrator. Historical business records were preserved."
                    });
            });

        // =========================================================
        // UNLOCK USER ACCOUNT
        // =========================================================

        group.MapPost(
            "/users/{userId:guid}/unlock",
            async (
                Guid userId,
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var user =
                    await db.Users
                        .FirstOrDefaultAsync(
                            x => x.Id == userId,
                            ct)
                    ?? throw new ApiException(
                        404,
                        "User not found.");

                user.FailedLoginAttempts = 0;
                user.LockoutUntil = null;
                user.UpdatedAt = DateTimeOffset.UtcNow;

                await db.SaveChangesAsync(ct);

                await Audit(
                    db,
                    current.UserId,
                    "USER_ACCOUNT_UNLOCKED",
                    "User",
                    user.Id,
                    ct);

                return Results.Ok(
                    new
                    {
                        userId = user.Id,
                        isLocked = false,
                        failedLoginAttempts = 0,
                        lockoutUntil = (DateTimeOffset?)null,
                        message = "User account unlocked successfully."
                    });
            });

        // =========================================================
        // SYSTEM CONFIG
        // =========================================================

        group.MapGet(
            "/system",
            (
                CurrentUser current,
                IConfiguration config) =>
            {
                DemandAdmin(current);

                return Results.Ok(
                    new
                    {
                        environment =
                            config["APP_ENV"]
                            ?? "Development",

                        oracleConfigured =
                            !string.IsNullOrWhiteSpace(
                                config[
                                    "ORACLE_HOST"]) &&
                            !string.IsNullOrWhiteSpace(
                                config[
                                    "ORACLE_SERVICE_NAME"]),

                        oracleInvoicePostConfigured =
                            !string.IsNullOrWhiteSpace(
                                config[
                                    "ORACLE_INVOICE_POST_URL"]),

                        smtpEnabled =
                            bool.TryParse(
                                config[
                                    "SMTP_ENABLED"],
                                out var smtp)
                            && smtp,

                        maxUploadSizeMb =
                            config[
                                "MAX_UPLOAD_SIZE_MB"]
                            ?? "10",

                        dataRetentionDays =
                            config[
                                "DATA_RETENTION_DAYS"]
                            ?? "0"
                    });
            });

        // =========================================================
        // AUDIT
        // =========================================================

        group.MapGet(
            "/audit",
            async (
                CurrentUser current,
                AppDbContext db,
                CancellationToken ct) =>
            {
                DemandAdmin(current);

                var connection =
                    db.Database.GetDbConnection();

                if (
                    connection.State !=
                    System.Data.ConnectionState.Open)
                {
                    await connection.OpenAsync(ct);
                }

                await using var command =
                    connection.CreateCommand();

                command.CommandText =
                    """
                    SELECT
                        a.id,
                        a.user_id,
                        COALESCE(
                            CASE
                                WHEN UPPER(COALESCE(actor.user_type, '')) = 'VENDOR'
                                    THEN actor_vendor.vendor_name
                                ELSE actor.full_name
                            END,
                            actor.full_name,
                            'System'
                        ) AS user_name,
                        COALESCE(
                            (
                                SELECT string_agg(r.name, ', ' ORDER BY r.name)
                                FROM security.user_roles ur
                                JOIN security.roles r
                                    ON r.id = ur.role_id
                                WHERE ur.user_id = a.user_id
                            ),
                            CASE
                                WHEN UPPER(COALESCE(actor.user_type, '')) = 'VENDOR' THEN 'Vendor'
                                WHEN UPPER(COALESCE(actor.user_type, '')) = 'ADMIN' THEN 'Administrator'
                                WHEN NULLIF(actor.user_type, '') IS NOT NULL THEN initcap(replace(lower(actor.user_type), '_', ' '))
                                ELSE 'System'
                            END
                        ) AS role_name,
                        a.action,
                        a.entity_type,
                        a.entity_id,
                        CASE
                            WHEN UPPER(COALESCE(a.entity_type, '')) = 'INVOICE'
                                THEN COALESCE(invoice_row.invoice_number, a.entity_id::text, '-')
                            WHEN UPPER(COALESCE(a.entity_type, '')) = 'USER'
                                THEN COALESCE(target_user.full_name, a.entity_id::text, '-')
                            WHEN UPPER(COALESCE(a.entity_type, '')) = 'ROLE'
                                THEN COALESCE(target_role.name, a.entity_id::text, '-')
                            WHEN UPPER(COALESCE(a.entity_type, '')) IN ('VENDOR', 'VENDORUSER')
                                THEN COALESCE(target_vendor.vendor_name, actor_vendor.vendor_name, a.entity_id::text, '-')
                            ELSE COALESCE(a.entity_id::text, '-')
                        END AS reference,
                        CASE
                            WHEN UPPER(COALESCE(a.entity_type, '')) = 'INVOICE'
                                THEN NULLIF(
                                    concat_ws(
                                        ', ',
                                        CASE
                                            WHEN NULLIF(invoice_row.po_number, '') IS NOT NULL
                                                THEN 'PO ' || invoice_row.po_number
                                        END,
                                        CASE
                                            WHEN NULLIF(invoice_row.grn_numbers, '') IS NOT NULL
                                                THEN 'GRN ' || invoice_row.grn_numbers
                                        END
                                    ),
                                    ''
                                )
                            WHEN UPPER(COALESCE(a.entity_type, '')) = 'USER'
                                THEN COALESCE(target_user.email, 'User record updated')
                            WHEN UPPER(COALESCE(a.entity_type, '')) = 'ROLE'
                                THEN COALESCE(target_role.code, 'Role record updated')
                            WHEN UPPER(COALESCE(a.entity_type, '')) IN ('VENDOR', 'VENDORUSER')
                                THEN COALESCE(target_vendor.oracle_vendor_id, actor_vendor.oracle_vendor_id, 'Vendor access record updated')
                            ELSE NULL
                        END AS details,
                        a.correlation_id,
                        a.created_at
                    FROM audit.audit_logs a
                    LEFT JOIN security.users actor
                        ON actor.id = a.user_id
                    LEFT JOIN master.vendor_users actor_vendor_user
                        ON actor_vendor_user.user_id = actor.id
                       AND actor_vendor_user.is_active = true
                    LEFT JOIN master.vendors actor_vendor
                        ON actor_vendor.id = actor_vendor_user.vendor_id
                    LEFT JOIN invoice.invoices invoice_row
                        ON invoice_row.id = a.entity_id
                       AND UPPER(COALESCE(a.entity_type, '')) = 'INVOICE'
                    LEFT JOIN security.users target_user
                        ON target_user.id = a.entity_id
                       AND UPPER(COALESCE(a.entity_type, '')) = 'USER'
                    LEFT JOIN security.roles target_role
                        ON target_role.id = a.entity_id
                       AND UPPER(COALESCE(a.entity_type, '')) = 'ROLE'
                    LEFT JOIN master.vendors target_vendor
                        ON target_vendor.id = a.entity_id
                       AND UPPER(COALESCE(a.entity_type, '')) = 'VENDOR'
                    ORDER BY a.created_at DESC
                    LIMIT 500
                    """;

                var list = new List<object>();

                await using var reader =
                    await command.ExecuteReaderAsync(ct);

                while (await reader.ReadAsync(ct))
                {
                    var action =
                        reader.IsDBNull(4)
                            ? string.Empty
                            : reader.GetString(4);

                    var entityType =
                        reader.IsDBNull(5)
                            ? string.Empty
                            : reader.GetString(5);

                    list.Add(
                        new
                        {
                            id = reader.GetInt64(0),

                            userId =
                                reader.IsDBNull(1)
                                    ? null
                                    : reader.GetGuid(1).ToString(),

                            user =
                                reader.IsDBNull(2)
                                    ? "System"
                                    : reader.GetString(2),

                            role =
                                reader.IsDBNull(3)
                                    ? "System"
                                    : reader.GetString(3),

                            action = ToDisplayText(action),
                            module = ToDisplayText(entityType),

                            recordReference =
                                reader.IsDBNull(7)
                                    ? "-"
                                    : reader.GetString(7),

                            details =
                                reader.IsDBNull(8)
                                    ? "-"
                                    : reader.GetString(8),

                            correlationId =
                                reader.IsDBNull(9)
                                    ? null
                                    : reader.GetGuid(9).ToString(),

                            createdAt =
                                reader.GetFieldValue<DateTimeOffset>(10)
                        });
                }

                return Results.Ok(list);
            });

        return app;
    }

    // =============================================================
    // ADMIN ACCESS
    // =============================================================

    private static bool IsMembershipLocked(Role role) =>
        string.Equals(role.Code, "ADMIN", StringComparison.OrdinalIgnoreCase);

    public sealed record EmailTestRequest(string? To);

public sealed record AllowPasswordLoginRequest(bool Allow);

    private static void DemandAdmin(
        CurrentUser current)
    {
        if (!current.IsAdmin)
        {
            throw new ApiException(
                403,
                "Administrator access is required.");
        }
    }

    // =============================================================
    // REPLACE USER ROLES
    // =============================================================

    private static async Task ReplaceRoles(
        AppDbContext db,
        Guid userId,
        List<string>? codes,
        CancellationToken ct)
    {
        var wanted =
            (codes ?? new List<string>())
                .Select(
                    x =>
                        x.Trim()
                            .ToUpperInvariant())
                .Where(
                    x =>
                        !string.IsNullOrWhiteSpace(
                            x))
                .Distinct()
                .ToList();

        var roleIds =
            await db.Roles
                .Where(
                    x =>
                        x.IsActive &&
                        wanted.Contains(
                            x.Code))
                .Select(
                    x =>
                        x.Id)
                .ToListAsync(ct);

        var existing =
            await db.UserRoles
                .Where(
                    x =>
                        x.UserId ==
                        userId)
                .ToListAsync(ct);

        db.UserRoles.RemoveRange(
            existing);

        foreach (
            var roleId
            in roleIds)
        {
            db.UserRoles.Add(
                new UserRole
                {
                    UserId =
                        userId,

                    RoleId =
                        roleId
                });
        }

        await db.SaveChangesAsync(ct);
    }

    // =============================================================
    // AUDIT HELPER
    // =============================================================

    private static Task<int> Audit(
        AppDbContext db,
        Guid userId,
        string action,
        string entityType,
        Guid entityId,
        CancellationToken ct)
    {
        return db.Database
            .ExecuteSqlInterpolatedAsync(
                $"""
                INSERT INTO audit.audit_logs
                (
                    user_id,
                    action,
                    entity_type,
                    entity_id,
                    created_at
                )
                VALUES
                (
                    {userId},
                    {action},
                    {entityType},
                    {entityId},
                    now()
                )
                """,
                ct);
    }

    // =============================================================
    // DISPLAY TEXT HELPER
    // =============================================================

    private static string ToDisplayText(
        string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "-";
        }

        return string.Join(
            " ",
            value
                .Trim()
                .Replace('-', '_')
                .Split(
                    '_',
                    StringSplitOptions.RemoveEmptyEntries)
                .Select(
                    part =>
                        part.Length == 1
                            ? part.ToUpperInvariant()
                            : char.ToUpperInvariant(part[0]) +
                              part[1..].ToLowerInvariant()));
    }

    // =============================================================
    // REQUEST MODELS
    // =============================================================

    public sealed record UserMutationRequest(
        string FullName,
        string Email,
        string UserType,
        List<string>? RoleCodes,
        string? Password,
        bool IsActive = true,
        bool IsSuperAdmin = false);

    public sealed record RolePermissionsRequest(
        List<Guid>? PermissionIds);

    public sealed record RoleMutationRequest(
        string Name,
        string Code);
}

internal sealed record RoleMemberRequest(Guid UserId);
