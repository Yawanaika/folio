"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { adminApi, ApiClientError } from "@/lib/admin-api";

export function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await adminApi.post("/api/auth/login", { username, password });
      router.replace("/admin");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "登录失败，请稍后重试",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      style={{ display: "flex", flexDirection: "column", gap: 14 }}
    >
      {error ? (
        <div className="admin-banner admin-banner-error" style={{ marginBottom: 0 }}>
          <span>{error}</span>
        </div>
      ) : null}

      <div className="admin-field">
        <label className="admin-label" htmlFor="admin-username">
          用户名
        </label>
        <input
          id="admin-username"
          className="admin-input"
          type="text"
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="admin"
        />
      </div>

      <div className="admin-field">
        <label className="admin-label" htmlFor="admin-password">
          密码
        </label>
        <input
          id="admin-password"
          className="admin-input"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••••••"
        />
      </div>

      <button
        type="submit"
        className="admin-btn admin-btn-primary"
        disabled={submitting}
        style={{ width: "100%", height: 38, marginTop: 4 }}
      >
        {submitting ? "登录中…" : "登录管理后台"}
      </button>
    </form>
  );
}
