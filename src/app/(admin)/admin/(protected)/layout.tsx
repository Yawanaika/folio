import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getAdminSession } from "@/server/auth/guard";
import { loadAdminBrand } from "../_lib/brand-server";
import { AdminShell } from "./AdminShell";

export const dynamic = "force-dynamic";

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
