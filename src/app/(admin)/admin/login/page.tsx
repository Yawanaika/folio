import Link from "next/link";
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
              alignItems: "baseline",
              justifyContent: "space-between",
            }}
          >
            <h1 className="admin-brand-title" style={{ margin: 0 }}>
              <span>Folio</span>
              <span className="admin-brand-dot" aria-hidden="true" />
            </h1>
            <span className="admin-brand-tag">书房编辑部</span>
          </div>
          <p className="admin-subtitle" style={{ marginTop: 8 }}>
            请验证管理员身份以进入写作与内容管理台
          </p>
        </div>
        <LoginForm />
      </div>
      <Link href="/" className="admin-login-back">
        ← 返回前台书房
      </Link>
    </div>
  );
}
