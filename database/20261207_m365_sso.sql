-- Microsoft 365 sign-in for internal and admin users.
-- Run once on the portal database BEFORE enabling M365_SSO_ENABLED. Existing tables are not changed.
CREATE TABLE IF NOT EXISTS security.user_sso (
    user_id              uuid PRIMARY KEY REFERENCES security.users(id) ON DELETE CASCADE,
    external_id          varchar(64),
    allow_password_login boolean NOT NULL DEFAULT false,
    last_sso_login_at    timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_user_sso_external_id ON security.user_sso (external_id) WHERE external_id IS NOT NULL;

-- Emergency access: super admins may keep password login when SSO is enforced.
INSERT INTO security.user_sso (user_id, allow_password_login)
SELECT id, true FROM security.users WHERE is_super_admin
ON CONFLICT (user_id) DO NOTHING;

-- If the app connects as a different database user, grant it access, for example:
-- GRANT SELECT, INSERT, UPDATE ON security.user_sso TO appuser;
