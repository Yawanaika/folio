import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

const MOCK_ADMIN = {
  id: 1,
  username: "admin",
  displayName: "站长",
  avatar: "",
  isAdmin: true,
  tokenVersion: 1,
};

describe("/api/admin/settings route", () => {
  it("rejects Bot Bearer/anonymous requests (401), cross-origin CSRF (403), and read-only writes (503)", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer bot-token-not-allowed" }),
    }));

    const { GET, PUT } = await import("./route");

    expect(
      (
        await GET(
          new Request("https://blog.example.com/api/admin/settings", {
            headers: {
              host: "blog.example.com",
              authorization: "Bearer bot-token-not-allowed",
            },
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await PUT(
          new Request("https://blog.example.com/api/admin/settings", {
            method: "PUT",
            headers: {
              origin: "https://evil.example.com",
              host: "blog.example.com",
              "content-type": "application/json",
            },
            body: JSON.stringify({ settings: { "site.title": "X" } }),
          }),
        )
      ).status,
    ).toBe(403);

    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      expect(
        (
          await PUT(
            new Request("https://blog.example.com/api/admin/settings", {
              method: "PUT",
              headers: {
                origin: "https://blog.example.com",
                host: "blog.example.com",
                "content-type": "application/json",
              },
              body: JSON.stringify({ settings: { "site.title": "X" } }),
            }),
          )
        ).status,
      ).toBe(503);
    } finally {
      env.SITE_READ_ONLY = false;
    }
  });

  it("blocks private.* and module-owned keys, persists allowed settings, and revalidates site cache", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const revalidateSiteSettings = vi.fn();

    try {
      vi.doMock("@/server/auth/guard", () => ({
        requireAdminSession: vi.fn().mockResolvedValue(MOCK_ADMIN),
      }));
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });
      vi.doMock("@/server/http/revalidate", () => ({
        revalidateSiteSettings,
      }));

      const { GET, PUT } = await import("./route");

      // Private key rejected by Zod (422)
      const resPrivate = await PUT(
        new Request("https://blog.example.com/api/admin/settings", {
          method: "PUT",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            settings: { "private.backup.r2": { enabled: false } },
          }),
        }),
      );
      expect(resPrivate.status).toBe(422);

      // Module-owned key (e.g. site.games) rejected by service isolation (422)
      const resOwned = await PUT(
        new Request("https://blog.example.com/api/admin/settings", {
          method: "PUT",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            settings: { "site.games": { steamApiKey: "stolen" } },
          }),
        }),
      );
      expect(resOwned.status).toBe(422);
      expect(revalidateSiteSettings).not.toHaveBeenCalled();

      // Valid public setting updates and triggers revalidation
      const resOk = await PUT(
        new Request("https://blog.example.com/api/admin/settings", {
          method: "PUT",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            settings: { "site.title": "Folio Updated" },
          }),
        }),
      );
      expect(resOk.status).toBe(200);
      expect(revalidateSiteSettings).toHaveBeenCalledTimes(1);

      const resGet = await GET(
        new Request("https://blog.example.com/api/admin/settings", {
          headers: { host: "blog.example.com" },
        }),
      );
      expect(resGet.status).toBe(200);
      const body = (await resGet.json()) as {
        items: Array<{ key: string; value: unknown }>;
      };
      expect(
        body.items.find((i) => i.key === "site.title")?.value,
      ).toBe("Folio Updated");
    } finally {
      sqlite.close();
    }
  });
});
