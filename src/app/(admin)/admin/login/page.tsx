import Link from "next/link";
import { redirect } from "next/navigation";
import { HeroSignatureSvg } from "@/components/HeroSignatureSvg";
import { getAdminSession } from "@/server/auth/guard";
import { getOAuthService, type OAuthPublicProviderInfo } from "@/server/modules/oauth";
import { getSettingsService } from "@/server/modules/settings";
import {
  DEFAULT_HERO_SIGNATURE,
  type HeroSignatureConfig,
} from "@/server/modules/settings/contracts";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

function loadAdminBrand(): { title: string; signature: HeroSignatureConfig } {
  try {
    const settings = getSettingsService().getPublic();
    return {
      title: settings.title,
      signature: settings.hero.signature,
    };
  } catch {
    return {
      title: "Folio",
      signature: DEFAULT_HERO_SIGNATURE,
    };
  }
}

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

  const brand = loadAdminBrand();
  const enabledProviders = loadEnabledOAuthProviders();
  const brandStrokeWidth = Number(
    Math.max(brand.signature.strokeWidth, 3.6).toFixed(2),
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
        <LoginForm providers={enabledProviders} initialError={initialError} />
      </div>
      <Link href="/" className="admin-login-back">
        ← 返回前台书房
      </Link>
    </div>
  );
}
