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

describe("/go/[...slug] shortlink fallback route", () => {
  it("redirects active single and nested shortlinks, increments hits, and respects read-only mode", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const service = createRedirectsService(db);

    try {
      const ruleExt = service.create({
        sourcePath: "/go/docs/v2",
        targetUrl: "https://example.org/docs/v2",
        statusCode: 302,
        isEnabled: true,
        note: "nested",
      });
      const ruleInt = service.create({
        sourcePath: "/go/about",
        targetUrl: "/about",
        statusCode: 301,
        isEnabled: true,
        note: "internal",
      });
      service.create({
        sourcePath: "/go/off",
        targetUrl: "/posts/off",
        statusCode: 302,
        isEnabled: false,
        note: "disabled",
      });

      // Dirty open-redirect row injected directly into DB
      const now = Date.now();
      sqlite
        .prepare(
          `INSERT INTO "redirect_rule" ("source_path", "target_url", "status_code", "hit_count", "is_enabled", "note", "created_at", "updated_at")
           VALUES ('/go/evil', '/\\evil.example.com', 302, 0, 1, '', ?, ?)`,
        )
        .run(now, now);

      vi.doMock("@/server/modules/redirects", () => ({
        getRedirectsService: () => service,
      }));
      const { GET } = await import("./route");

      const resExt = await GET(
        new Request("https://blog.example.com/go/docs/v2"),
        { params: Promise.resolve({ slug: ["docs", "v2"] }) },
      );
      expect(resExt.status).toBe(302);
      expect(resExt.headers.get("location")).toBe(
        "https://example.org/docs/v2",
      );

      const resInt = await GET(
        new Request("https://blog.example.com/go/about"),
        { params: Promise.resolve({ slug: ["about"] }) },
      );
      expect(resInt.status).toBe(301);
      expect(resInt.headers.get("location")).toBe(
        "https://blog.example.com/about",
      );

      // Missing, disabled, or unsafe-target shortlinks return 404 JSON
      for (const slug of [["missing"], ["off"], ["evil"]]) {
        const res404 = await GET(
          new Request(`https://blog.example.com/go/${slug.join("/")}`),
          { params: Promise.resolve({ slug }) },
        );
        expect(res404.status).toBe(404);
        const body = (await res404.json()) as {
          error: { code: string; message: string };
        };
        expect(body.error.code).toBe("NOT_FOUND");
      }

      expect(service.listAdmin().find((r) => r.id === ruleExt.id)?.hitCount).toBe(
        1,
      );
      expect(service.listAdmin().find((r) => r.id === ruleInt.id)?.hitCount).toBe(
        1,
      );

      // Read-only mode still redirects without mutating hit_count
      env.SITE_READ_ONLY = true;
      const resRo = await GET(
        new Request("https://blog.example.com/go/about"),
        { params: Promise.resolve({ slug: ["about"] }) },
      );
      expect(resRo.status).toBe(301);
      expect(service.listAdmin().find((r) => r.id === ruleInt.id)?.hitCount).toBe(
        1,
      );
    } finally {
      sqlite.close();
    }
  });
});
