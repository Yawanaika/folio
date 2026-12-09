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

  it("validates MP4 and WebM video uploads via magic bytes and filters media by type", async () => {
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

      const mediaService = createMediaService(db, {
        upload: async (_config, input) => ({
          url: `https://img.example.com/file/folio/${input.filename}`,
          remotePath: `folio/${input.filename}`,
        }),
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

      const mp4Buffer = Buffer.from([
        0x00, 0x00, 0x00, 0x18, // box size 24
        0x66, 0x74, 0x79, 0x70, // "ftyp"
        0x69, 0x73, 0x6f, 0x6d, // "isom"
        0x00, 0x00, 0x02, 0x00,
        0x69, 0x73, 0x6f, 0x6d,
        0x6d, 0x70, 0x34, 0x31,
      ]);

      const webmBuffer = Buffer.concat([
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]),
        Buffer.from("webm"),
        Buffer.alloc(16),
      ]);

      const uploadedImg = await mediaService.uploadMedia(pngBuffer);
      const uploadedMp4 = await mediaService.uploadMedia(mp4Buffer);
      const uploadedWebm = await mediaService.uploadMedia(webmBuffer);

      expect(uploadedImg.mime).toBe("image/png");
      expect(uploadedMp4.mime).toBe("video/mp4");
      expect(uploadedMp4.url).toMatch(/\.mp4$/);
      expect(uploadedWebm.mime).toBe("video/webm");
      expect(uploadedWebm.url).toMatch(/\.webm$/);

      expect(mediaService.list({ page: 1, size: 10, type: "all" }).total).toBe(3);
      expect(mediaService.list({ page: 1, size: 10, type: "image" }).total).toBe(1);
      expect(mediaService.list({ page: 1, size: 10, type: "video" }).total).toBe(2);

      await expect(
        mediaService.uploadMedia(Buffer.from("not a valid media file")),
      ).rejects.toThrow();

      // Same-origin publicBaseUrl ("/m") rewrites newly uploaded & existing media URLs
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        publicBaseUrl: "/m",
        authMode: "token",
        apiSecret: "",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
      });
      const rewrittenList = mediaService.list({ page: 1, size: 10 });
      expect(rewrittenList.items.every((item) => item.url.startsWith("/m/folio/"))).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
