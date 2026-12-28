import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  makeUnlockGrantKey,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createAlbumsService } from "@/server/modules/albums/service";
import { createCommentsService } from "@/server/modules/comments/service";
import { extractSafeExif } from "@/server/storage/exif";
import { inspectAndSanitizeImage } from "@/server/storage/image";

/**
 * Builds a minimal valid Little-Endian TIFF/EXIF buffer containing Camera Make,
 * Model, LensModel, FocalLength, FNumber, ExposureTime, ISO, DateTimeOriginal,
 * AND a dummy GPS IFD pointer (0x8825) to verify GPS is strictly ignored.
 */
function buildSyntheticExifBuffer(): Buffer {
  const strings: Array<{ tag: number; value: string; sub: boolean }> = [
    { tag: 0x010f, value: "FUJIFILM\0", sub: false },
    { tag: 0x0110, value: "X100VI\0", sub: false },
    { tag: 0x9003, value: "2026:10:18 17:35:00\0", sub: true },
    { tag: 0xa434, value: "Fujinon 23mm F2\0", sub: true },
  ];

  // Layout inside TIFF (after 6-byte "Exif\0\0" header):
  // 0..7: TIFF header (II, 42, IFD0=8)
  // 8..71: IFD0 (4 entries: Make, Model, ExifIFDPtr, GPSIFDPtr) -> 2 + 4*12 + 4 = 54 bytes
  // 80..179: ExifIFD (6 entries: ExposureTime, FNumber, ISO, DateTimeOriginal, FocalLength, LensModel) -> 2 + 6*12 + 4 = 78 bytes
  // 200+: data area (strings + rationals)
  const buf = Buffer.alloc(512, 0);
  buf.write("Exif\0\0", 0, "ascii");
  const t0 = 6;
  buf.write("II", t0, "ascii");
  buf.writeUInt16LE(42, t0 + 2);
  buf.writeUInt32LE(8, t0 + 4);

  let dataPtr = 200;
  const writeAscii = (val: string) => {
    const start = dataPtr;
    buf.write(val, t0 + start, "ascii");
    dataPtr += val.length + (val.length % 2);
    return { offset: start, len: val.length };
  };
  const writeRational = (num: number, den: number) => {
    const start = dataPtr;
    buf.writeUInt32LE(num, t0 + start);
    buf.writeUInt32LE(den, t0 + start + 4);
    dataPtr += 8;
    return start;
  };

  const makeLoc = writeAscii(strings[0]!.value);
  const modelLoc = writeAscii(strings[1]!.value);
  const dateLoc = writeAscii(strings[2]!.value);
  const lensLoc = writeAscii(strings[3]!.value);
  const expLoc = writeRational(1, 250);
  const fnumLoc = writeRational(20, 10);
  const focalLoc = writeRational(23, 1);

  const writeEntry = (
    base: number,
    idx: number,
    tag: number,
    type: number,
    count: number,
    val: number,
  ) => {
    const off = t0 + base + 2 + idx * 12;
    buf.writeUInt16LE(tag, off);
    buf.writeUInt16LE(type, off + 2);
    buf.writeUInt32LE(count, off + 4);
    buf.writeUInt32LE(val, off + 8);
  };

  // IFD0 at 8
  buf.writeUInt16LE(4, t0 + 8);
  writeEntry(8, 0, 0x010f, 2, makeLoc.len, makeLoc.offset);
  writeEntry(8, 1, 0x0110, 2, modelLoc.len, modelLoc.offset);
  writeEntry(8, 2, 0x8769, 4, 1, 80); // ExifIFD
  writeEntry(8, 3, 0x8825, 4, 1, 400); // GPS IFD (must be ignored)

  // ExifIFD at 80
  buf.writeUInt16LE(6, t0 + 80);
  writeEntry(80, 0, 0x829a, 5, 1, expLoc);
  writeEntry(80, 1, 0x829d, 5, 1, fnumLoc);
  writeEntry(80, 2, 0x8827, 3, 1, 400); // ISO 400
  writeEntry(80, 3, 0x9003, 2, dateLoc.len, dateLoc.offset);
  writeEntry(80, 4, 0x920a, 5, 1, focalLoc);
  writeEntry(80, 5, 0xa434, 2, lensLoc.len, lensLoc.offset);

  return buf;
}

describe("Epic 3 EXIF extraction, WebP/AVIF transcoding, and locked albums", () => {
  it("extracts privacy-safe camera/lens/exposure/date EXIF without GPS", () => {
    const exif = extractSafeExif(buildSyntheticExifBuffer());
    expect(exif).not.toBeNull();
    expect(exif?.camera).toBe("FUJIFILM X100VI");
    expect(exif?.lens).toBe("Fujinon 23mm F2");
    expect(exif?.params).toBe("23mm · f/2 · 1/250s · ISO 400");
    expect(exif?.takenAt).toBe("2026.10.18");
    expect(exif?.cameraSummary).toContain("FUJIFILM X100VI");
  });

  it("transcodes raster images to WebP and strips EXIF metadata cleanly", async () => {
    const pngBuf = await sharp({
      create: {
        width: 48,
        height: 32,
        channels: 3,
        background: { r: 184, g: 67, b: 46 },
      },
    })
      .png()
      .toBuffer();

    const converted = await inspectAndSanitizeImage(pngBuf, {
      convertFormat: "webp",
      convertQuality: 80,
    });
    expect(converted.mime).toBe("image/webp");
    expect(converted.ext).toBe("webp");
    expect(converted.width).toBe(48);
    expect(converted.height).toBe(32);
    const meta = await sharp(converted.buffer).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("isolates password-protected albums and photo comments until unlocked", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const albums = createAlbumsService(db);
      const lockedAlb = albums.createAlbum({
        title: "亲友私密影集",
        slug: "family-secret",
        description: "绝密影集简介",
        cover: "/m/secret-cover.jpg",
        sortOrder: 0,
        isPublic: true,
        visibility: "password",
        accessPassword: "family-pass",
        accessHint: "家庭暗语",
      });
      const photoRow = albums.addPhoto({
        albumId: lockedAlb.id,
        title: "私密合影",
        caption: "",
        url: "/m/secret-photo.jpg",
        remotePath: "secret-photo.jpg",
        width: 800,
        height: 600,
        sizeBytes: 12345,
        mime: "image/jpeg",
        location: "",
        camera: "",
        takenAt: "",
        sortOrder: 0,
      });

      // Unauthenticated public gallery must hide cover, description, and photos
      const pubList = albums.listPublicAlbums();
      expect(pubList[0]?.locked).toBe(true);
      expect(pubList[0]?.cover).toBe("");
      expect(pubList[0]?.description).toBe("");
      expect(albums.listPublicPhotos()).toHaveLength(0);

      const lockedDetail = albums.getPublicAlbumBySlug("family-secret");
      expect(lockedDetail?.locked).toBe(true);
      expect(lockedDetail?.photos).toHaveLength(0);

      // Photo comments must also be blocked when album is locked
      const comments = createCommentsService(db);
      expect(() =>
        comments.createPublic(
          {
            targetType: "photo",
            targetId: photoRow.id,
            authorName: "访客",
            authorEmail: "",
            authorUrl: "",
            content: "试图绕过相册锁评论",
            parentId: null,
            honeypot: "",
          },
          { visitorKey: "v1" },
        ),
      ).toThrow();

      // With valid unlock grant, album detail unlocks cleanly
      const meta = comments.getTargetAccessMeta("photo", photoRow.id);
      const grantKey = makeUnlockGrantKey(
        "album",
        lockedAlb.id,
        meta.accessPasswordHash,
      );
      const unlockedCtx: ContentAccessContext = {
        isAdmin: false,
        isVisitorAuthenticated: false,
        unlockGrants: new Set([grantKey]),
      };
      const unlockedDetail = albums.getPublicAlbumBySlug(
        "family-secret",
        unlockedCtx,
      );
      expect(unlockedDetail?.locked).toBe(false);
      expect(unlockedDetail?.photos).toHaveLength(1);
      expect(unlockedDetail?.album.description).toBe("绝密影集简介");
    } finally {
      sqlite.close();
    }
  });
});
