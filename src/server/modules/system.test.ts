import { describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/server/auth/password";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { siteSetting, user } from "@/server/db/schema";
import { createAuditService } from "./audit";
import { createAuthService } from "./auth";
import { createSettingsService } from "./settings";

describe("settings, audit, auth, and admin route guard", () => {
  it("isolates private.* keys from generic settings list/upsert and public settings", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const settings = createSettingsService(db);

      // Direct DB-stored private.* keys must never leak through listAll() or getPublic()
      db.insert(siteSetting)
        .values({
          key: "private.internalNote",
          valueJson: "secret",
          updatedAt: new Date(),
        })
        .run();

      expect(() =>
        settings.upsertMany({
          settings: { "private.internalNote": "tampered" },
        }),
      ).toThrow(/系统内部配置键/);

      settings.upsertMany({
        settings: {
          "site.title": "My Digital Garden",
          "theme.accent": "ink",
        },
      });

      const all = settings.listAll();
      expect(all.some((item) => item.key.startsWith("private."))).toBe(false);

      const pub = settings.getPublic();
      expect(pub.title).toBe("My Digital Garden");
      expect(pub.extra["theme.accent"]).toBe("ink");
      expect("private.internalNote" in pub.extra).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("authenticates admin, changes password, and logs audit entries", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const hash = await hashPassword("initial-strong-pass-123");
      const admin = db
        .insert(user)
        .values({
          username: "admin",
          passwordHash: hash,
          displayName: "Admin",
          isAdmin: true,
        })
        .returning()
        .get()!;

      const auth = createAuthService(db);
      const loginOk = await auth.login({
        username: "admin",
        password: "initial-strong-pass-123",
      });
      expect(loginOk.requiresTotp).toBe(false);
      if (loginOk.requiresTotp) throw new Error("unexpected totp");
      expect(loginOk.user.username).toBe("admin");
      expect(loginOk.token.length).toBeGreaterThan(20);

      await expect(
        auth.login({ username: "admin", password: "wrong-password-123" }),
      ).rejects.toThrow();

      const rotated = await auth.changePassword(admin.id, {
        currentPassword: "initial-strong-pass-123",
        newPassword: "rotated-strong-pass-456",
      });
      expect(rotated.token.length).toBeGreaterThan(20);
      expect(rotated.token).not.toBe(loginOk.token);

      const relogin = await auth.login({
        username: "admin",
        password: "rotated-strong-pass-456",
      });
      expect(relogin.requiresTotp).toBe(false);
      if (relogin.requiresTotp) throw new Error("unexpected totp");
      expect(relogin.user.id).toBe(admin.id);

      const audit = createAuditService(db);
      audit.record({
        actorId: admin.id,
        action: "POST /api/admin/posts",
        resourceType: "posts",
        resourceId: "1",
      });
      const logs = audit.list({ page: 1, size: 10 });
      expect(logs.total).toBe(1);
      expect(logs.items[0]?.actorUsername).toBe("admin");
    } finally {
      sqlite.close();
    }
  });

  it("returns 401 when accessing admin route without session cookie", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({
        get: () => undefined,
      }),
    }));

    try {
      const { GET } = await import("@/app/api/admin/posts/route");
      const res = await GET(new Request("http://localhost:3000/api/admin/posts"));
      expect(res.status).toBe(401);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("UNAUTHORIZED");
    } finally {
      vi.resetModules();
    }
  });

  it("resets expired lockout counter instead of re-locking on first wrong attempt", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const hash = await hashPassword("initial-strong-pass-123");
      const admin = db
        .insert(user)
        .values({
          username: "admin",
          passwordHash: hash,
          displayName: "Admin",
          isAdmin: true,
        })
        .returning()
        .get()!;
      const auth = createAuthService(db);
      // Simulate an already-expired lockout with 5 failed attempts
      sqlite
        .prepare(
          "UPDATE user SET failed_login_count = 5, locked_until = ? WHERE id = ?",
        )
        .run(Date.now() - 60_000, admin.id);

      // One wrong attempt after lockout expires should reset counter to 1 (not re-lock!)
      await expect(
        auth.login({ username: "admin", password: "wrong-password-1" }),
      ).rejects.toThrow();

      const row = sqlite
        .prepare("SELECT failed_login_count, locked_until FROM user WHERE id = ?")
        .get(admin.id) as { failed_login_count: number; locked_until: number | null };
      expect(row.failed_login_count).toBe(1);
      expect(row.locked_until).toBeNull();
    } finally {
      sqlite.close();
    }
  });
});
