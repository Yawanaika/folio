import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getAdminSession } from "@/server/auth/guard";
import { getSettingsService } from "@/server/modules/settings";
import {
  DEFAULT_HERO_SIGNATURE,
  type HeroSignatureConfig,
} from "@/server/modules/settings/contracts";
import { AdminShell } from "./AdminShell";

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

export default async function ProtectedAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const admin = await getAdminSession();
  if (!admin) {
    redirect("/admin/login");
  }

  const brand = loadAdminBrand();

  return (
    <AdminShell
      user={{
        username: admin.username,
        displayName: admin.displayName,
      }}
      siteTitle={brand.title}
      signature={brand.signature}
    >
      {children}
    </AdminShell>
  );
}
