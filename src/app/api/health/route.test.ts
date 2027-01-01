import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/server/auth/constants";
import { signAdminToken } from "@/server/auth/session";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";

const tempDirs: string[] = [];

afterEach(() => {
  vi.resetModules();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("GET /api/health", () => {
  it("returns minimal probe for anonymous requests and full diagnostics for admin sessions", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-health-"));
    tempDirs.push(dir);
    const dbFile = path.join(dir, "folio.db");

    const sqlite = openDatabase(dbFile);
    const { applied } = runMigrations(sqlite);

    vi.doMock("@/server/db/client", () => ({
      getSqlite: () => sqlite,
    }));

    try {
      const { GET } = await import("./route");

      // Anonymous probe returns minimal health payload without internal diagnostics
      const anonRes = await GET(new Request("http://localhost:3000/api/health"));
      expect(anonRes.status).toBe(200);
      expect(anonRes.headers.get("cache-control")).toBe("no-store");
      expect(anonRes.headers.get("x-request-id")).toBeTruthy();

      const anonBody = (await anonRes.json()) as Record<string, unknown>;
      expect(anonBody.ok).toBe(true);
      expect(anonBody.db).toBe("ok");
      expect("migration" in anonBody).toBe(false);
      expect("dbSizeBytes" in anonBody).toBe(false);
      expect("gitSha" in anonBody).toBe(false);

      // Authenticated admin session receives full operational diagnostics
      const token = await signAdminToken({
        userId: 1,
        username: "admin",
        tokenVersion: 1,
      });
      const adminRes = await GET(
        new Request("http://localhost:3000/api/health", {
          headers: { cookie: `${ADMIN_COOKIE}=${token}` },
        }),
      );
      expect(adminRes.status).toBe(200);
      const adminBody = (await adminRes.json()) as Record<string, unknown>;
      expect(adminBody.ok).toBe(true);
      expect(adminBody.db).toBe("ok");
      expect(adminBody.migration).toBe(applied[applied.length - 1]);
      expect(adminBody.auth).toBe("ok");
    } finally {
      sqlite.close();
    }
  });
});
