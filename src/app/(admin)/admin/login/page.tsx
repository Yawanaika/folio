import { redirect } from "next/navigation";
import { getAdminSession } from "@/server/auth/guard";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const session = await getAdminSession();
  if (session) {
    redirect("/admin");
  }

  return (
    <div className="admin-login-wrap">
      <div className="admin-login-card">
        <div style={{ marginBottom: 22 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h1 className="admin-title" style={{ fontSize: 20 }}>
              Folio
            </h1>
            <span className="admin-brand-tag">Studio</span>
          </div>
          <p className="admin-subtitle">个人博客与数字花园管理后台</p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
