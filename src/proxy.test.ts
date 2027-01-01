import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { env } from "@/server/env";
import { createRedirectsService } from "@/server/modules/redirects/service";

const originalReadOnly = env.SITE_READ_ONLY;

afterEach(() => {
  env.SITE_READ_ONLY = originalReadOnly;
  vi.resetModules();
  vi.clearAllMocks();
});

function setupTestDb() {
  const sqlite = openDatabase(":memory:");
  runMigrations(sqlite);
  const db = createDb(sqlite);
  const service = createRedirectsService(db);
  return { db, sqlite, service };
}

describe("Next.js proxy redirect interceptor", () => {
  it("passes through non-GET/HEAD requests and reserved system prefixes without querying DB", async () => {
    const resolve = vi.fn();
    const recordHit = vi.fn();
    vi.doMock("@/server/modules/redirects", () => ({
      getRedirectsService: () => ({ resolve, recordHit }),
    }));

    const { proxy } = await import("./proxy");

    const skippedRequests = [
      new NextRequest("https://blog.example.com/old-post", { method: "POST" }),
      new NextRequest("https://blog.example.com/"),
      new NextRequest("https://blog.example.com/admin/posts"),
      new NextRequest("https://blog.example.com/api/posts"),
      new NextRequest("https://blog.example.com/_next/static/chunk.js"),
      new NextRequest("https://blog.example.com/m/demo.png"),
    ];

    for (const req of skippedRequests) {
      const res = proxy(req);
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    }

    expect(resolve).not.toHaveBeenCalled();
    expect(recordHit).not.toHaveBeenCalled();
  });

  it("redirects matched internal and external rules, records hits, and skips writes in read-only mode", async () => {
    const { sqlite, service } = setupTestDb();
    try {
      const internalRule = service.create({
        sourcePath: "/old-article",
        targetUrl: "/posts/new-article",
        statusCode: 301,
        isEnabled: true,
        note: "",
      });
      const externalRule = service.create({
        sourcePath: "/go/github",
        targetUrl: "https://github.com/example/folio",
        statusCode: 302,
        isEnabled: true,
        note: "",
      });
      service.create({
        sourcePath: "/disabled-link",
        targetUrl: "/posts/disabled",
        statusCode: 301,
        isEnabled: false,
        note: "",
      });
      // Inject a tampered/dirty open-redirect row directly into SQLite to verify defense-in-depth
      const now = Date.now();
      sqlite
        .prepare(
          `INSERT INTO "redirect_rule" ("source_path", "target_url", "status_code", "hit_count", "is_enabled", "note", "created_at", "updated_at")
           VALUES ('/dirty-open', '//evil.example.com/phish', 302, 0, 1, '', ?, ?)`,
        )
        .run(now, now);

      vi.doMock("@/server/modules/redirects", () => ({
        getRedirectsService: () => service,
      }));
      const { proxy } = await import("./proxy");

      // Internal 301 redirect (case-insensitive & trailing slash normalized)
      const resInternal = proxy(
        new NextRequest("https://blog.example.com/Old-Article/"),
      );
      expect(resInternal.status).toBe(301);
      expect(resInternal.headers.get("location")).toBe(
        "https://blog.example.com/posts/new-article",
      );

      // External 302 redirect via HEAD
      const resExternal = proxy(
        new NextRequest("https://blog.example.com/go/github", {
          method: "HEAD",
        }),
      );
      expect(resExternal.status).toBe(302);
      expect(resExternal.headers.get("location")).toBe(
        "https://github.com/example/folio",
      );

      // Disabled rule passes through
      const resDisabled = proxy(
        new NextRequest("https://blog.example.com/disabled-link"),
      );
      expect(resDisabled.headers.get("location")).toBeNull();

      // Dirty open-redirect row is filtered out (no redirect)
      const resDirty = proxy(
        new NextRequest("https://blog.example.com/dirty-open"),
      );
      expect(resDirty.headers.get("location")).toBeNull();

      const rulesAfterNormal = service.listAdmin();
      expect(
        rulesAfterNormal.find((r) => r.id === internalRule.id)?.hitCount,
      ).toBe(1);
      expect(
        rulesAfterNormal.find((r) => r.id === externalRule.id)?.hitCount,
      ).toBe(1);

      // Under SITE_READ_ONLY=true, redirects still work without incrementing hit_count
      env.SITE_READ_ONLY = true;
      const resReadOnly = proxy(
        new NextRequest("https://blog.example.com/old-article"),
      );
      expect(resReadOnly.status).toBe(301);
      expect(
        service.listAdmin().find((r) => r.id === internalRule.id)?.hitCount,
      ).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("fails open when redirect service throws during startup/DB outage", async () => {
    vi.doMock("@/server/modules/redirects", () => ({
      getRedirectsService: () => {
        throw new Error("SQLITE_CANTOPEN");
      },
    }));

    const { proxy, config } = await import("./proxy");
    const res = proxy(new NextRequest("https://blog.example.com/any-path"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(config.matcher).toHaveLength(1);
    expect(config.matcher[0]).toContain("api|_next/static");
  });
});
