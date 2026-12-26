import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HeroSignatureSvg } from "@/components/HeroSignatureSvg";
import { TOTP_CHALLENGE_COOKIE } from "@/server/auth/constants";
import { getAdminSession } from "@/server/auth/guard";
import { getAuthService } from "@/server/modules/auth";
import { getPasskeyService } from "@/server/modules/auth/passkey";
import {
  getOAuthService,
  OAUTH_PROVIDER_LABELS,
  type OAuthProvider,
  type OAuthPublicProviderInfo,
} from "@/server/modules/oauth";
import { loadAdminBrand } from "../_lib/brand-server";
import { resolveAdminBrandStrokeWidth } from "../_lib/constants";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

function loadEnabledOAuthProviders(): OAuthPublicProviderInfo[] {
  try {
    return getOAuthService().listEnabledProviders();
  } catch {
    return [];
  }
}

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ oauth_error?: string | string[] }>;
}) {
  const session = await getAdminSession();
  if (session) {
    redirect("/admin");
  }

  const sp = await searchParams;
  const initialError =
    typeof sp.oauth_error === "string" ? sp.oauth_error : null;

  const cookieStore = await cookies();
  let pendingChallenge = null;
  try {
    pendingChallenge = await getAuthService().inspectTotpChallenge(
      cookieStore.get(TOTP_CHALLENGE_COOKIE)?.value,
    );
  } catch {
    pendingChallenge = null;
  }
  const initialTotpChallenge = pendingChallenge
    ? {
        providerLabel:
          pendingChallenge.provider &&
          pendingChallenge.provider in OAUTH_PROVIDER_LABELS
            ? OAUTH_PROVIDER_LABELS[pendingChallenge.provider as OAuthProvider]
            : pendingChallenge.provider,
        returnTo: pendingChallenge.returnTo,
      }
    : null;

  const brand = loadAdminBrand();
  const enabledProviders = loadEnabledOAuthProviders();
  let hasPasskeys = false;
  try {
    hasPasskeys = getPasskeyService().hasAnyEnrolled();
  } catch {
    hasPasskeys = false;
  }
  const brandStrokeWidth = resolveAdminBrandStrokeWidth(
    brand.signature.strokeWidth,
  );

  return (
    <div className="admin-login-wrap">
      <div className="admin-login-card">
        <div
          style={{
            marginBottom: 24,
            paddingBottom: 16,
            borderBottom: "3px double var(--border-strong)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <h1
              className="admin-brand-title"
              style={{ margin: 0 }}
              aria-label={brand.title}
            >
              <span className="admin-sr-only">{brand.title}</span>
              <HeroSignatureSvg
                text={brand.title}
                config={brand.signature}
                mode="full"
                strokeWidthOverride={brandStrokeWidth}
                animateOverride={false}
                decorative
                className="admin-brand-sig-svg"
              />
            </h1>
            <span className="admin-brand-tag">书房编辑部</span>
          </div>
          <p className="admin-subtitle" style={{ marginTop: 8 }}>
            请验证管理员身份以进入写作与内容管理台
          </p>
        </div>
        <LoginForm
          providers={enabledProviders}
          hasPasskeys={hasPasskeys}
          initialError={initialError}
          initialTotpChallenge={initialTotpChallenge}
        />
      </div>
      <Link href="/" className="admin-login-back">
        ← 返回前台书房
      </Link>
    </div>
  );
}
