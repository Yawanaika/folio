import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { imagebedSetting, media } from "@/server/db/schema";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("GET /api/media/file/[id]", () => {
  it("blocks unauthenticated ID enumeration of non-blurred media, gates blurred originals, and rejects ?variant=blur for videos", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      db.update(imagebedSetting)
        .set({ enabled: true, baseUrl: "https://img.example.com" })
        .run();

      const inserted = db
        .insert(media)
        .values([
          {
            storage: "imagebed",
            remotePath: "folio/draft-image.png",
            url: "/m/folio/draft-image.png",
            mime: "image/png",
            isBlurred: false,
          },
          {
            storage: "imagebed",
            remotePath: "folio/blurred-secret.png",
            url: "/m/folio/blurred-secret.png",
            mime: "image/png",
            isBlurred: true,
          },
          {
            storage: "imagebed",
            remotePath: "folio/clip.mp4",
            url: "/m/folio/clip.mp4",
            mime: "video/mp4",
            isBlurred: true,
          },
        ])
        .returning()
        .all();

      const plainItem = inserted[0]!;
      const blurredItem = inserted[1]!;
      const videoRow = inserted[2]!;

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

      // Unauthenticated requests for non-blurred media return 404 (prevents ID enumeration)
      const enumOriginal = await GET(
        new Request(
          `https://blog.example.com/api/media/file/${plainItem.id}`,
          { headers: { "x-real-ip": "198.51.100.41" } },
        ),
        { params: Promise.resolve({ id: String(plainItem.id) }) },
      );
      expect(enumOriginal.status).toBe(404);

      const enumBlur = await GET(
        new Request(
          `https://blog.example.com/api/media/file/${plainItem.id}?variant=blur`,
          { headers: { "x-real-ip": "198.51.100.42" } },
        ),
        { params: Promise.resolve({ id: String(plainItem.id) }) },
      );
      expect(enumBlur.status).toBe(404);

      // Unauthenticated request for original blurred image must be 401
      const blurredOriginal = await GET(
        new Request(
          `https://blog.example.com/api/media/file/${blurredItem.id}`,
          { headers: { "x-real-ip": "198.51.100.43" } },
        ),
        { params: Promise.resolve({ id: String(blurredItem.id) }) },
      );
      expect(blurredOriginal.status).toBe(401);
      expect(blurredOriginal.headers.get("cache-control")).toBe("no-store");
      expect(blurredOriginal.headers.get("vary")).toBe("Cookie");

      // Requesting ?variant=blur against a video must fail fast with 400 (no 10MB upstream fetch)
      const videoBlur = await GET(
        new Request(
          `https://blog.example.com/api/media/file/${videoRow.id}?variant=blur`,
          { headers: { "x-real-ip": "198.51.100.44" } },
        ),
        { params: Promise.resolve({ id: String(videoRow.id) }) },
      );
      expect(videoBlur.status).toBe(400);
    } finally {
      sqlite.close();
    }
  });
});
