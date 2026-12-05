import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createImagebedService } from "@/server/modules/imagebed";
import { createMediaService } from "./service";

describe("media service + sharp image validation", () => {
  it("validates PNG via sharp, uploads via imagebed, rejects SVG, and supports remote delete", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const imagebed = createImagebedService(db);
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "token-abc",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
      });

      const deletedPaths: string[] = [];
      const mediaService = createMediaService(db, {
        upload: async (_config, input) => ({
          url: `https://img.example.com/file/folio/${input.filename}`,
          remotePath: `folio/${input.filename}`,
        }),
        deleteRemote: async (_config, remotePath) => {
          deletedPaths.push(remotePath);
          return { deleted: true, alreadyGone: false };
        },
      });

      const pngBuffer = await sharp({
        create: {
          width: 4,
          height: 3,
          channels: 4,
          background: { r: 20, g: 40, b: 80, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const uploaded = await mediaService.uploadImage(pngBuffer);
      expect(uploaded.mime).toBe("image/png");
      expect(uploaded.width).toBe(4);
      expect(uploaded.height).toBe(3);
      expect(uploaded.url).toMatch(/^https:\/\/img\.example\.com\/file\/folio\//);

      const list = mediaService.list({ page: 1, size: 10 });
      expect(list.total).toBe(1);

      const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      await expect(mediaService.uploadImage(svgPayload)).rejects.toThrow(/SVG/);

      const removed = await mediaService.delete(uploaded.id, {
        deleteRemote: true,
      });
      expect(removed.remoteDeleted).toBe(true);
      expect(deletedPaths).toEqual([uploaded.remotePath]);
      expect(mediaService.list({ page: 1, size: 10 }).total).toBe(0);
    } finally {
      sqlite.close();
    }
  });
});
