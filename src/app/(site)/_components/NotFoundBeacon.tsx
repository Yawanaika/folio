"use client";

import { useEffect } from "react";

export function NotFoundBeacon() {
  useEffect(() => {
    const path = window.location.pathname;
    if (!path || path.startsWith("/admin") || path.startsWith("/api")) return;
    void fetch("/api/stats/not-found", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path,
        referrer: document.referrer || "",
      }),
    }).catch(() => {});
  }, []);

  return null;
}
