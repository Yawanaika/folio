import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  it("returns 200 with db ok and latest migration", async () => {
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
      const response = await GET(new Request("http://localhost:3000/api/health"));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-request-id")).toBeTruthy();

      const body = (await response.json()) as Record<string, unknown>;
      expect(body.ok).toBe(true);
      expect(body.db).toBe("ok");
      expect(body.migration).toBe(applied[applied.length - 1]);
      expect(body.auth).toBe("ok");
    } finally {
      sqlite.close();
    }
  });
});
