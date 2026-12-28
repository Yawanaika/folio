"use client";

import { useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { adminApi, formatDateTime, getApiErrorMessage } from "@/lib/admin-api";
import {
  arrayBufferToBase64Url,
  base64UrlToUint8Array,
  isWebAuthnSupported,
} from "@/lib/webauthn-client";
import type { PasskeyDto } from "@/server/modules/auth/passkey";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

const ALG_LABELS: Record<number, string> = {
  [-7]: "ES256",
  [-8]: "Ed25519",
  [-257]: "RS256",
};

interface PasskeySettingsCardProps {
  initialItems: PasskeyDto[];
  onNotice: (notice: AdminNotice) => void;
}

export function PasskeySettingsCard({
  initialItems,
  onNotice,
}: PasskeySettingsCardProps) {
  const [items, setItems] = useState<PasskeyDto[]>(initialItems);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);

  async function reload() {
    const res = await adminApi.get<{ items: PasskeyDto[] }>(
      "/api/auth/passkey/register",
    );
    setItems(res.items);
  }

  async function onEnroll() {
    if (busy) return;
    if (!isWebAuthnSupported()) {
      onNotice({
        type: "error",
        text: "当前浏览器或非 HTTPS 环境不支持 WebAuthn Passkey。",
      });
      return;
    }
    setBusy(true);
    onNotice(null);
    try {
      const { options } = await adminApi.get<{
        options: {
          challenge: string;
          rp: { id: string; name: string };
          user: { id: string; name: string; displayName: string };
          pubKeyCredParams: PublicKeyCredentialParameters[];
          timeout: number;
          attestation?: AttestationConveyancePreference;
          excludeCredentials?: Array<{
            type: "public-key";
            id: string;
            transports?: AuthenticatorTransport[];
          }>;
          authenticatorSelection?: AuthenticatorSelectionCriteria;
        };
      }>("/api/auth/passkey/register?options=1");

      const credential = (await navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: base64UrlToUint8Array(options.challenge),
          user: {
            ...options.user,
            id: base64UrlToUint8Array(options.user.id),
          },
          excludeCredentials: (options.excludeCredentials ?? []).map((item) => ({
            ...item,
            id: base64UrlToUint8Array(item.id),
          })),
        },
      })) as PublicKeyCredential | null;

      if (!credential) {
        onNotice({ type: "error", text: "已取消 Passkey 绑定" });
        return;
      }
      const resp = credential.response as AuthenticatorAttestationResponse;
      const transports =
        typeof resp.getTransports === "function" ? resp.getTransports() : [];

      await adminApi.post("/api/auth/passkey/register", {
        label: label.trim() || "本机 Passkey",
        attestationObject: arrayBufferToBase64Url(resp.attestationObject),
        clientDataJSON: arrayBufferToBase64Url(resp.clientDataJSON),
        transports,
      });

      setLabel("");
      await reload();
      onNotice({
        type: "ok",
        text: "Passkey 绑定成功！下次登录可直接通过 Touch ID / Face ID 无密码进入后台。",
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        onNotice({ type: "error", text: "已取消或超时，未完成 Passkey 验证" });
      } else {
        onNotice({
          type: "error",
          text: getApiErrorMessage(err, "绑定 Passkey 失败"),
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(item: PasskeyDto) {
    if (!window.confirm(`确认移除 Passkey「${item.label}」？`)) return;
    onNotice(null);
    try {
      await adminApi.delete(`/api/auth/passkey/register?id=${item.id}`);
      await reload();
      onNotice({ type: "ok", text: `已移除 Passkey「${item.label}」` });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "移除 Passkey 失败"),
      });
    }
  }

  return (
    <section className="admin-card">
      <h2 className="admin-card-title">
        <span>Passkey 无密码登录（WebAuthn）</span>
        <span className="admin-badge">
          {items.length > 0 ? `已绑定 ${items.length} 台设备` : "未绑定"}
        </span>
      </h2>
      <p className="admin-help" style={{ marginBottom: 14 }}>
        使用设备原生的 Touch ID、Face ID、Windows Hello 或 YubiKey 硬件密钥登录管理后台，防钓鱼且免输密码与 TOTP 验证码。
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <input
          className="admin-input"
          style={{ flex: "1 1 220px", maxWidth: 320 }}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="设备备注，如 MacBook Pro Touch ID"
        />
        <button
          type="button"
          className="admin-btn admin-btn-primary"
          disabled={busy}
          onClick={() => void onEnroll()}
        >
          <Plus size={14} />
          <span>{busy ? "请在设备上验证…" : "添加此设备的 Passkey"}</span>
        </button>
      </div>

      {items.length === 0 ? (
        <div className="admin-empty">暂未绑定任何 Passkey 设备。</div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>设备名称</th>
                <th>算法</th>
                <th>最近使用</th>
                <th>绑定时间</th>
                <th style={{ textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                      <KeyRound size={13} />
                      {item.label}
                    </span>
                  </td>
                  <td className="admin-mono" style={{ fontSize: 12 }}>
                    {ALG_LABELS[item.coseAlg] ?? `ALG(${item.coseAlg})`}
                  </td>
                  <td className="admin-num">
                    {item.lastUsedAt ? formatDateTime(item.lastUsedAt) : "尚未使用"}
                  </td>
                  <td className="admin-num">{formatDateTime(item.createdAt)}</td>
                  <td style={{ textAlign: "right" }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-danger"
                      aria-label={`移除通行密钥 ${item.label || `#${item.id}`}`}
                      title="移除通行密钥"
                      onClick={() => void onDelete(item)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
