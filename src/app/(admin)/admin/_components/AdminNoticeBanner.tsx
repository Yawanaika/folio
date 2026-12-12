"use client";

import { X } from "lucide-react";

export type AdminNotice = {
  type: "ok" | "error";
  text: string;
} | null;

export function AdminNoticeBanner({
  notice,
  onDismiss,
}: {
  notice: AdminNotice;
  onDismiss?: () => void;
}) {
  if (!notice) return null;
  return (
    <div
      className={`admin-banner ${
        notice.type === "error" ? "admin-banner-error" : "admin-banner-ok"
      }`}
    >
      <span>{notice.text}</span>
      {onDismiss ? (
        <button
          type="button"
          className="admin-btn admin-btn-sm admin-btn-ghost"
          onClick={onDismiss}
        >
          <X size={13} />
        </button>
      ) : null}
    </div>
  );
}
