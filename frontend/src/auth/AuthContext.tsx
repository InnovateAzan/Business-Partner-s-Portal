import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { getMe } from "../api/auth";
import type { LoginResponse, SessionUser } from "../types";

const sessionKey = import.meta.env.VITE_SESSION_STORAGE_KEY || "bpp_auth";

type StoredSession = LoginResponse;

interface AuthContextValue {
  user: SessionUser | null;
  accessToken: string | null;
  setSession: (session: StoredSession) => void;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readSession(): StoredSession | null {
  const raw = sessionStorage.getItem(sessionKey);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    sessionStorage.removeItem(sessionKey);
    return null;
  }
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, updateSession] = useState<StoredSession | null>(() => readSession());

  // Keep roles/permissions in sync with the server (role changes apply without logging in again).
  const accessToken = session?.accessToken ?? null;
  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const fresh = await getMe();
        if (cancelled) return;
        updateSession((current) => {
          if (!current) return current;
          const old = current.user;
          const same =
            JSON.stringify([...(old.roles ?? [])].sort()) === JSON.stringify([...(fresh.roles ?? [])].sort()) &&
            JSON.stringify([...(old.permissions ?? [])].sort()) === JSON.stringify([...(fresh.permissions ?? [])].sort());
          if (same) return current;
          const next = { ...current, user: { ...old, roles: fresh.roles, permissions: fresh.permissions } };
          sessionStorage.setItem(sessionKey, JSON.stringify(next));
          return next;
        });
      } catch {
        // Ignore: the normal API error handling deals with expired sessions.
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [accessToken]);

  const value = useMemo<AuthContextValue>(() => ({
    user: session?.user ?? null,
    accessToken: session?.accessToken ?? null,
    setSession: (next) => {
      sessionStorage.setItem(sessionKey, JSON.stringify(next));
      updateSession(next);
    },
    logout: () => {
      sessionStorage.removeItem(sessionKey);
      updateSession(null);
    },
    hasPermission: (permission) => {
      if (!session?.user) return false;
      if (session.user.userType === "ADMIN") return true;
      return session.user.permissions.includes(permission);
    }
  }), [session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
