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
  it("gates blurred originals behind auth and rejects ?variant=blur for videos", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      db.update(imagebedSetting)
        .set({ enabled: true, baseUrl: "https://img.example.com" })
        .run();

      const imgRow = db
        .insert(media)
        .values({
          storage: "imagebed",
          remotePath: "folio/private.png",
          url: "/m/folio/private.png",
          mime: "image/png",
          isBlurred: true,
        })
        .returning()
        .get()!;

      const videoRow = db
        .insert(media)
        .values({
          storage: "imagebed",
          remotePath: "folio/clip.mp4",
          url: "/m/folio/clip.mp4",
          mime: "video/mp4",
          isBlurred: false,
        })
        .returning()
        .get()!;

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

      // Unauthenticated request for original blurred image must be 401
      const unauthOrig = await GET(
        new Request(`https://blog.example.com/api/media/file/${imgRow.id}`),
        { params: Promise.resolve({ id: String(imgRow.id) }) },
      );
      expect(unauthOrig.status).toBe(401);
      expect(unauthOrig.headers.get("cache-control")).toBe("no-store");

      // Requesting ?variant=blur against a video must fail fast with 400 (no 10MB upstream fetch)
      const videoBlur = await GET(
        new Request(
          `https://blog.example.com/api/media/file/${videoRow.id}?variant=blur`,
        ),
        { params: Promise.resolve({ id: String(videoRow.id) }) },
      );
      expect(videoBlur.status).toBe(400);
    } finally {
      sqlite.close();
    }
  });
});
