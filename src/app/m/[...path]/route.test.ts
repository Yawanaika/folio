import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { media } from "@/server/db/schema";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("GET /m/[...path] media proxy route", () => {
  it("blocks traversal, sensitive prefixes, and unauthenticated blurred media (including percent-encoded paths)", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      db.insert(media)
        .values([
          {
            storage: "imagebed",
            remotePath: "folio/secret.png",
            url: "/m/folio/secret.png",
            mime: "image/png",
            isBlurred: true,
          },
          {
            storage: "imagebed",
            remotePath: "folio/encoded%20secret.png",
            url: "/m/folio/encoded%2520secret.png",
            mime: "image/png",
            isBlurred: true,
          },
        ])
        .run();

      vi.doMock("@/server/db/client", () => ({
        getDb: () => db,
      }));
      vi.doMock("@/server/auth/guard", () => ({
        getAdminSession: async () => null,
      }));
      vi.doMock("@/server/modules/oauth", () => ({
        getOAuthService: () => ({
          userFromRequest: async () => null,
        }),
      }));

      const { GET } = await import("./route");

      const traversal = await GET(
        new Request("https://blog.example.com/m/..%2Fsecret"),
        { params: Promise.resolve({ path: ["..", "secret"] }) },
      );
      expect(traversal.status).toBe(403);

      const apiPrefix = await GET(
        new Request("https://blog.example.com/m/api/manage/list"),
        { params: Promise.resolve({ path: ["api", "manage", "list"] }) },
      );
      expect(apiPrefix.status).toBe(403);

      const blurredRes = await GET(
        new Request("https://blog.example.com/m/folio/secret.png"),
        { params: Promise.resolve({ path: ["folio", "secret.png"] }) },
      );
      expect(blurredRes.status).toBe(401);
      expect(blurredRes.headers.get("cache-control")).toBe("no-store");
      expect(blurredRes.headers.get("vary")).toBe("Cookie");

      // Literal %20 in stored remotePath must still be gated (no double-decode bypass)
      const doubleEncodedRes = await GET(
        new Request("https://blog.example.com/m/folio/encoded%2520secret.png"),
        { params: Promise.resolve({ path: ["folio", "encoded%20secret.png"] }) },
      );
      expect(doubleEncodedRes.status).toBe(401);
    } finally {
      sqlite.close();
    }
  });
});
