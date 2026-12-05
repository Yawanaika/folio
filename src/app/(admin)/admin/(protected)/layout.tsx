import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getAdminSession } from "@/server/auth/guard";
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

  return (
    <AdminShell
      user={{
        username: admin.username,
        displayName: admin.displayName,
      }}
    >
      {children}
    </AdminShell>
  );
}
