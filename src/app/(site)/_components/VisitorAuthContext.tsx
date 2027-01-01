"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { OAuthProviderIcon } from "@/components/OAuthProviderIcons";
import { TelegramLoginButton } from "@/components/TelegramLoginButton";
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

export interface VisitorAuthSnapshot {
  isSignedIn: boolean;
  oauthUser: OAuthPublicUser | null;
  adminUser: VisitorAdminInfo | null;
}

export interface LoginModalOptions {
  kicker?: string;
  title?: string;
  reason?: string;
  successText?: string;
  onSignedIn?: () => void;
}

interface VisitorAuthContextValue {
  authLoaded: boolean;
  isSignedIn: boolean;
  authGeneration: number;
  providers: OAuthPublicProviderInfo[];
  allowGuestComments: boolean;
  oauthUser: OAuthPublicUser | null;
  adminUser: VisitorAdminInfo | null;
  loggingOut: boolean;
  ensureLoaded: () => Promise<VisitorAuthSnapshot>;
  refresh: () => Promise<VisitorAuthSnapshot>;
  logout: () => Promise<boolean>;
  openLoginModal: (options?: string | LoginModalOptions) => void;
  closeLoginModal: () => void;
}

const VisitorAuthContext = createContext<VisitorAuthContextValue | null>(null);

function currentReturnTo(): string {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function VisitorAuthProvider({ children }: { children: ReactNode }) {
  const [authLoaded, setAuthLoaded] = useState(false);
  const [providers, setProviders] = useState<OAuthPublicProviderInfo[]>([]);
  const [allowGuestComments, setAllowGuestComments] = useState(true);
  const [oauthUser, setOauthUser] = useState<OAuthPublicUser | null>(null);
  const [adminUser, setAdminUser] = useState<VisitorAdminInfo | null>(null);
  const [authGeneration, setAuthGeneration] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [authError, setAuthError] = useState(false);

  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginModalKicker, setLoginModalKicker] = useState("PROTECTED MEDIA");
  const [loginModalTitle, setLoginModalTitle] = useState("登录后查看受保护图片");
  const [loginModalReason, setLoginModalReason] = useState("");
  const [loginModalSuccessText, setLoginModalSuccessText] = useState(
    "登录成功，现在可以点击图片去除模糊",
  );
  const onSignedInRef = useRef<(() => void) | null>(null);
  const [loginModalFeedback, setLoginModalFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const loadedRef = useRef(false);
  const snapshotRef = useRef<VisitorAuthSnapshot>({
    isSignedIn: false,
    oauthUser: null,
    adminUser: null,
  });
  const inFlightRef = useRef<Promise<VisitorAuthSnapshot> | null>(null);

  const refresh = useCallback(async (): Promise<VisitorAuthSnapshot> => {
    if (inFlightRef.current) {
      return inFlightRef.current;
    }
    const task = (async (): Promise<VisitorAuthSnapshot> => {
      try {
        const res = await fetch("/api/auth/oauth/status", {
          credentials: "same-origin",
        });
        if (res.ok) {
          const data = (await res.json()) as OAuthStatusResponse;
          const nextOauth = data.user ?? null;
          const nextAdmin = data.adminUser ?? null;
          const prevSignedIn = snapshotRef.current.isSignedIn;
          const nextSignedIn = Boolean(nextOauth || nextAdmin);
          setProviders(data.providers ?? []);
          setAllowGuestComments(data.allowGuestComments);
          setOauthUser(nextOauth);
          setAdminUser(nextAdmin);
          if (prevSignedIn && !nextSignedIn) {
            setAuthGeneration((g) => g + 1);
          }
          setAuthError(false);
          loadedRef.current = true;
          snapshotRef.current = {
            isSignedIn: nextSignedIn,
            oauthUser: nextOauth,
            adminUser: nextAdmin,
          };
        } else {
          setAuthError(true);
        }
      } catch {
        setAuthError(true);
      } finally {
        setAuthLoaded(true);
        inFlightRef.current = null;
      }
      return snapshotRef.current;
    })();
    inFlightRef.current = task;
    return task;
  }, []);

  const ensureLoaded = useCallback(async (): Promise<VisitorAuthSnapshot> => {
    if (loadedRef.current) return snapshotRef.current;
    return refresh();
  }, [refresh]);

  const logout = useCallback(async (): Promise<boolean> => {
    setLoggingOut(true);
    try {
      const res = await fetch("/api/auth/oauth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.ok) {
        const nextSignedIn = Boolean(snapshotRef.current.adminUser);
        setOauthUser(null);
        if (!nextSignedIn) {
          setAuthGeneration((g) => g + 1);
        }
        snapshotRef.current = {
          isSignedIn: nextSignedIn,
          oauthUser: null,
          adminUser: snapshotRef.current.adminUser,
        };
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setLoggingOut(false);
    }
  }, []);

  const openLoginModal = useCallback(
    (options?: string | LoginModalOptions) => {
      const opts: LoginModalOptions =
        typeof options === "string" ? { reason: options } : (options ?? {});
      setLoginModalKicker(opts.kicker || "PROTECTED MEDIA");
      setLoginModalTitle(opts.title || "登录后查看受保护图片");
      setLoginModalReason(
        opts.reason ||
          "该图片已开启隐私模糊保护，请登录后再手动点击去除模糊查看原图。",
      );
      setLoginModalSuccessText(
        opts.successText || "登录成功，现在可以点击图片去除模糊",
      );
      onSignedInRef.current = opts.onSignedIn ?? null;
      setLoginModalFeedback(null);
      setLoginModalOpen(true);
      void ensureLoaded();
    },
    [ensureLoaded],
  );

  const closeLoginModal = useCallback(() => {
    onSignedInRef.current = null;
    setLoginModalOpen(false);
    setLoginModalFeedback(null);
  }, []);

  useEffect(() => {
    if (!loginModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeLoginModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [loginModalOpen, closeLoginModal]);

  const isSignedIn = Boolean(oauthUser || adminUser);

  const value = useMemo<VisitorAuthContextValue>(
    () => ({
      authLoaded,
      isSignedIn,
      authGeneration,
      providers,
      allowGuestComments,
      oauthUser,
      adminUser,
      loggingOut,
      ensureLoaded,
      refresh,
      logout,
      openLoginModal,
      closeLoginModal,
    }),
    [
      adminUser,
      allowGuestComments,
      authGeneration,
      authLoaded,
      closeLoginModal,
      ensureLoaded,
      isSignedIn,
      loggingOut,
      logout,
      oauthUser,
      openLoginModal,
      providers,
      refresh,
    ],
  );

  const portalTarget =
    loginModalOpen && typeof document !== "undefined"
      ? document.querySelector(".site-root") ?? document.body
      : null;

  const returnTo = loginModalOpen ? currentReturnTo() : "/";

  return (
    <VisitorAuthContext.Provider value={value}>
      {children}
      {portalTarget
        ? createPortal(
            <div
              className="folio-login-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="folio-login-modal-title"
              onClick={closeLoginModal}
            >
              <div
                className="folio-login-modal"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="folio-login-modal-head">
                  <div>
                    <div className="folio-login-modal-kicker">
                      {loginModalKicker}
                    </div>
                    <h2
                      id="folio-login-modal-title"
                      className="folio-login-modal-title"
                    >
                      {loginModalTitle}
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="folio-login-modal-close"
                    onClick={closeLoginModal}
                    aria-label="关闭登录弹窗"
                  >
                    ✕
                  </button>
                </div>

                <p className="folio-login-modal-desc">{loginModalReason}</p>

                {loginModalFeedback ? (
                  <div
                    className={`folio-login-modal-notice is-${loginModalFeedback.type}`}
                  >
                    {loginModalFeedback.text}
                  </div>
                ) : null}

                {!authLoaded ? (
                  <div className="folio-login-modal-loading">
                    正在加载可用登录方式…
                  </div>
                ) : providers.length > 0 ? (
                  <div className="comment-oauth-buttons folio-login-modal-providers">
                    {providers.map((item) =>
                      item.provider === "telegram" ? (
                        <TelegramLoginButton
                          key={item.provider}
                          botId={item.telegramBotId}
                          intent="visitor"
                          returnTo={returnTo}
                          label={item.label}
                          className="comment-oauth-btn"
                          onSuccess={() => {
                            setLoginModalFeedback({
                              type: "ok",
                              text: loginModalSuccessText,
                            });
                            const signedInCb = onSignedInRef.current;
                            onSignedInRef.current = null;
                            void refresh().then(() => {
                              setLoginModalOpen(false);
                              signedInCb?.();
                            });
                          }}
                          onError={(msg) =>
                            setLoginModalFeedback({ type: "error", text: msg })
                          }
                        />
                      ) : (
                        <a
                          key={item.provider}
                          href={`/api/auth/oauth/${item.provider}/login?intent=visitor&returnTo=${encodeURIComponent(returnTo)}`}
                          className="comment-oauth-btn"
                        >
                          <OAuthProviderIcon
                            provider={item.provider}
                            size={15}
                          />
                          <span>使用 {item.label} 登录</span>
                        </a>
                      ),
                    )}
                  </div>
                ) : authError ? (
                  <div className="folio-login-modal-empty">
                    <span>登录状态加载失败，请稍后重试。</span>{" "}
                    <button
                      type="button"
                      className="folio-login-modal-admin-link"
                      onClick={() => void refresh()}
                    >
                      重新加载
                    </button>
                  </div>
                ) : (
                  <div className="folio-login-modal-empty">
                    当前站点暂未开启第三方访客登录，仅支持管理员登录后查看。
                  </div>
                )}

                <div className="folio-login-modal-foot">
                  <Link
                    href="/admin/login"
                    className="folio-login-modal-admin-link"
                    onClick={closeLoginModal}
                  >
                    博主 / 管理员登录 →
                  </Link>
                  <button
                    type="button"
                    className="folio-login-modal-cancel"
                    onClick={closeLoginModal}
                  >
                    暂不查看
                  </button>
                </div>
              </div>
            </div>,
            portalTarget,
          )
        : null}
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
