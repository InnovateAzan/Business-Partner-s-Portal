import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { getSsoConfig, login, microsoftStartUrl, type LoginOtpChallenge } from "../api/auth";
import { getApiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";

const LAST_ACTIVITY_KEY = "bpp-last-user-activity";

const SSO_ERRORS: Record<string, string> = {
  not_registered: "Your Microsoft account is not registered in this portal. Please contact the administrator.",
  inactive: "Your portal account is inactive. Please contact the administrator.",
  vendor: "Vendor accounts sign in with email and password.",
  guest: "Guest accounts cannot sign in. Use your company Microsoft account.",
  tenant: "This Microsoft account does not belong to the company directory.",
  mismatch: "This portal account is linked to a different Microsoft account. Please contact the administrator.",
  cancelled: "Microsoft sign-in was cancelled.",
  disabled: "Microsoft sign-in is not available right now.",
  failed: "Microsoft sign-in failed. Please try again."
};

export function LoginPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [staffDomain, setStaffDomain] = useState("pakistancables.com");
  const [step, setStep] = useState<"email" | "password">("email");
  const [lockHint, setLockHint] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [ssoError, setSsoError] = useState<string | null>(searchParams.get("sso_error"));

  // Show the Microsoft error once, then drop it from the URL so a refresh does not bring it back.
  useEffect(() => {
    const code = searchParams.get("sso_error");
    if (code) {
      setSsoError(code);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    let alive = true;
    getSsoConfig().then(c => { if (alive) { setSsoEnabled(c.enabled); if (c.domain) setStaffDomain(c.domain); } }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] =
    useState(false);

  const [error, setError] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  const normalizedEmail = email.trim().toLowerCase();
  // The shared admin account always signs in with a password, never Microsoft.
  const isStaffEmail = normalizedEmail.endsWith("@" + staffDomain) && normalizedEmail.split("@")[0] !== "admin";

  // Step 1: company addresses go to Microsoft, everyone else (vendors) is asked for a password.
  function handleContinue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSsoError(null);
    const value = email.trim();
    if (!value) return;
    if (ssoEnabled && isStaffEmail) {
      window.location.href = microsoftStartUrl(value);
      return;
    }
    setStep("password");
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setError("");
    setLoading(true);

    try {
      const session = await login(
        email.trim(),
        password
      );

      if ("otpRequired" in session) {
        const challenge = session as LoginOtpChallenge;
        navigate(`/verify-device?challengeId=${encodeURIComponent(challenge.challengeId)}&email=${encodeURIComponent(challenge.maskedEmail)}`);
        return;
      }

      /*
       * IMPORTANT:
       * Successful login ke time idle-session timestamp reset.
       *
       * Isse previous session ka old idle timestamp
       * new login ko immediately logout nahi karega.
       */
      localStorage.setItem(
        LAST_ACTIVITY_KEY,
        String(Date.now())
      );

      setSession(session);

      const userType =
        session.user.userType;

      if (userType === "VENDOR") {
        navigate(
          "/vendor",
          { replace: true }
        );

        return;
      }

      if (userType === "ADMIN") {
        navigate(
          "/admin",
          { replace: true }
        );

        return;
      }

      navigate(
        "/internal",
        { replace: true }
      );
    } catch (err) {
      setError(
        getApiErrorMessage(err)
      );
    } finally {
      setLoading(false);
    }
  }

  function handleForgotPassword() { navigate("/forgot-password"); }

  return (
    <main className="login-page login-reference-page">
      <div className="login-card login-reference-card">
        <section className="login-reference-left">
          <div className="login-reference-dots" aria-hidden="true" />
          <div className="login-reference-brand"><div className="login-reference-logo"><img src="/pakistan-cables-logo.png" alt="Pakistan Cables" /></div><div className="login-reference-brand-name">PAKISTAN CABLES LIMITED</div></div>
          <div className="login-reference-copy">
            <p className="login-reference-welcome">Welcome to</p>
            <h1>Business Partner&apos;s<br />Portal</h1>
            <p className="login-reference-description">Access purchase orders, GRNs, invoices and payment status securely.</p>
          </div>
          <div className="login-reference-hero">
            <img className="login-reference-hero-glow" src="/Factory.png" alt="" aria-hidden="true" />
            <img className="login-reference-hero-image" src="/Factory.png" alt="Pakistan Cables factory" />
          </div>
          <div className="login-reference-bottom-bar" />
        </section>
        <section className="login-reference-right">
          <div className="login-reference-secure">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.3" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>
            Secure Vendor Portal
          </div>
          <h2>Sign In</h2>
          {ssoError && <p className="login-reference-error" role="alert">{SSO_ERRORS[ssoError] ?? SSO_ERRORS.failed}</p>}
          <form key={step} className="login-reference-form" onSubmit={step === "email" ? handleContinue : handleSubmit}>
            {step === "password" && lockHint && <p className="login-reference-error login-lock-hint" role="alert">Email is locked. Click the lock icon to unlock and change it.</p>}
            <label htmlFor="login-email">Email Address</label>
            <div className="login-reference-input">
              <span className="login-reference-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg></span>
              <input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="username" readOnly={step === "password"} onKeyDown={() => { if (step === "password") setLockHint(true); }} onClick={() => { if (step === "password") setLockHint(true); }} required />
              {step === "password" && (
                <button className={"login-reference-eye login-lock-btn" + (unlocking ? " is-unlocking" : "")} type="button" title="Email is locked. Click to unlock and change it" aria-label="Unlock email to change it" onClick={() => { setUnlocking(true); setTimeout(() => { setStep("email"); setPassword(""); setError(""); setLockHint(false); setUnlocking(false); }, 280); }}>{unlocking ? <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg> : <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg>}</button>
              )}
            </div>
            {step === "email" ? (
              <>
                {error && <p className="login-reference-error" role="alert">{error}</p>}
                <button key={ssoEnabled && isStaffEmail ? "ms" : "go"} className={"login-reference-submit login-continue-btn" + (ssoEnabled && isStaffEmail ? " login-ms-btn" : "")} type="submit">{ssoEnabled && isStaffEmail ? <><svg viewBox="0 0 23 23" width="19" height="19" aria-hidden="true"><path fill="#f25022" d="M1 1h10v10H1z"/><path fill="#7fba00" d="M12 1h10v10H12z"/><path fill="#00a4ef" d="M1 12h10v10H1z"/><path fill="#ffb900" d="M12 12h10v10H12z"/></svg>Sign in with Microsoft</> : "Continue"}</button>
              </>
            ) : ssoEnabled && isStaffEmail ? (
              <>
                <button className="login-reference-submit login-ms-btn" type="button" onClick={() => { window.location.href = microsoftStartUrl(email.trim()); }}><svg viewBox="0 0 23 23" width="19" height="19" aria-hidden="true"><path fill="#f25022" d="M1 1h10v10H1z"/><path fill="#7fba00" d="M12 1h10v10H12z"/><path fill="#00a4ef" d="M1 12h10v10H1z"/><path fill="#ffb900" d="M12 12h10v10H12z"/></svg>Sign in with Microsoft</button>
              </>
            ) : (
              <>
                <label htmlFor="login-password">Password</label>
                <div className="login-reference-input">
                  <span className="login-reference-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></span>
                  <input id="login-password" type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" autoComplete="current-password" autoFocus required />
                  <button className="login-reference-eye" type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Hide password" : "Show password"}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>{!showPassword && <path d="M4 20 20 4"/>}</svg></button>
                </div>
                <div className="login-step-links">
                  <button className="login-reference-forgot" type="button" onClick={handleForgotPassword}>Forgot Password?</button>
                </div>
                {error && <p className="login-reference-error" role="alert">{error}</p>}
                <button className="login-reference-submit" type="submit" disabled={loading}>
                  {loading ? "Signing in..." : <><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Sign In</>}
                </button>
              </>
            )}
          </form>
          <div className="login-reference-note"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7v1"/></svg><span>Only registered Pakistan Cables Vendors and Staff can sign in. New user? Contact your Pakistan Cables Support Team.</span></div>
        </section>
      </div>
    </main>
  );
}
