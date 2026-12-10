import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { exchangeSsoCode } from "../api/auth";
import { getApiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";

const LAST_ACTIVITY_KEY = "bpp-last-user-activity";

/** Landing page after Microsoft sign-in: swaps the one-time code for the portal session. */
export function SsoCallbackPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get("code");
    if (!code) { navigate("/login?sso_error=failed", { replace: true }); return; }
    exchangeSsoCode(code)
      .then(session => {
        localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
        setSession(session);
        navigate(session.user.userType === "ADMIN" ? "/admin" : "/internal", { replace: true });
      })
      .catch(err => setError(getApiErrorMessage(err)));
  }, [navigate, params, setSession]);

  return (
    <main className="login-page">
      <div className="login-card" style={{ padding: 40, textAlign: "center" }}>
        {error ? (
          <>
            <p className="login-reference-error" role="alert">{error}</p>
            <button className="login-reference-submit" type="button" onClick={() => navigate("/login", { replace: true })}>Back to Sign In</button>
          </>
        ) : <p>Signing you in with Microsoft...</p>}
      </div>
    </main>
  );
}
