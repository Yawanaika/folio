"use client";

import { X } from "lucide-react";

export type AdminNotice = {
  type: "ok" | "error";
  text: string;
} | null;

export function AdminNoticeBanner({
  notice,
  onDismiss,
  sticky = false,
}: {
  notice: AdminNotice;
  onDismiss?: () => void;
  sticky?: boolean;
}) {
  if (!notice) return null;
  const isError = notice.type === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      className={`admin-banner ${
        isError ? "admin-banner-error" : "admin-banner-ok"
      }${sticky ? " admin-banner-sticky" : ""}`}
    >
      <span>{notice.text}</span>
      {onDismiss ? (
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-ghost"
          aria-label="关闭提示"
          onClick={onDismiss}
        >
          <X size={13} />
        </button>
      ) : null}
    </div>
  );
}
