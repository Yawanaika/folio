"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  OAuthPublicProviderInfo,
  OAuthPublicUser,
  OAuthStatusResponse,
} from "@/server/modules/oauth/contracts";

interface VisitorAdminInfo {
  id: number;
  displayName: string;
  username: string;
}

interface VisitorAuthContextValue {
  authLoaded: boolean;
  providers: OAuthPublicProviderInfo[];
  allowGuestComments: boolean;
  oauthUser: OAuthPublicUser | null;
  adminUser: VisitorAdminInfo | null;
  loggingOut: boolean;
  ensureLoaded: () => Promise<void>;
  refresh: () => Promise<void>;
  logout: () => Promise<boolean>;
}

const VisitorAuthContext = createContext<VisitorAuthContextValue | null>(null);

export function VisitorAuthProvider({ children }: { children: ReactNode }) {
  const [authLoaded, setAuthLoaded] = useState(false);
  const [providers, setProviders] = useState<OAuthPublicProviderInfo[]>([]);
  const [allowGuestComments, setAllowGuestComments] = useState(true);
  const [oauthUser, setOauthUser] = useState<OAuthPublicUser | null>(null);
  const [adminUser, setAdminUser] = useState<VisitorAdminInfo | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const loadedRef = useRef(false);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const refresh = useCallback(async () => {
    if (inFlightRef.current) {
      return inFlightRef.current;
    }
    const task = (async () => {
      try {
        const res = await fetch("/api/auth/oauth/status", {
          credentials: "same-origin",
        });
        if (res.ok) {
          const data = (await res.json()) as OAuthStatusResponse;
          setProviders(data.providers ?? []);
          setAllowGuestComments(data.allowGuestComments);
          setOauthUser(data.user ?? null);
          setAdminUser(data.adminUser ?? null);
          loadedRef.current = true;
        }
      } catch {
        // Keep default guest state on transient failure
      } finally {
        setAuthLoaded(true);
        inFlightRef.current = null;
      }
    })();
    inFlightRef.current = task;
    return task;
  }, []);

  const ensureLoaded = useCallback(async () => {
    if (loadedRef.current) return;
    await refresh();
  }, [refresh]);

  const logout = useCallback(async (): Promise<boolean> => {
    setLoggingOut(true);
    try {
      const res = await fetch("/api/auth/oauth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.ok) {
        setOauthUser(null);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setLoggingOut(false);
    }
  }, []);

  const value = useMemo<VisitorAuthContextValue>(
    () => ({
      authLoaded,
      providers,
      allowGuestComments,
      oauthUser,
      adminUser,
      loggingOut,
      ensureLoaded,
      refresh,
      logout,
    }),
    [
      adminUser,
      allowGuestComments,
      authLoaded,
      ensureLoaded,
      loggingOut,
      logout,
      oauthUser,
      providers,
      refresh,
    ],
  );

  return (
    <VisitorAuthContext.Provider value={value}>
      {children}
    </VisitorAuthContext.Provider>
  );
}

export function useVisitorAuth(): VisitorAuthContextValue {
  const ctx = useContext(VisitorAuthContext);
  if (!ctx) {
    throw new Error("useVisitorAuth must be used within VisitorAuthProvider");
  }
  return ctx;
}
