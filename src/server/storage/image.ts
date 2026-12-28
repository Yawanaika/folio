import "server-only";
import crypto from "node:crypto";
import sharp, { type Metadata } from "sharp";
import { errors } from "@/server/http/errors";
import { extractSafeExif, type SafeExifMetadata } from "./exif";

export type { SafeExifMetadata };
export type ImageTranscodeFormat = "original" | "webp" | "avif";

export interface ImageSanitizeOptions {
  convertFormat?: ImageTranscodeFormat;
  convertQuality?: number;
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50MB
export const MAX_MEDIA_BYTES = MAX_VIDEO_BYTES;

const ALLOWED_FORMATS = new Map<
  string,
  { mime: string; ext: string; animatedCapable: boolean }
>([
  ["jpeg", { mime: "image/jpeg", ext: "jpg", animatedCapable: false }],
  ["png", { mime: "image/png", ext: "png", animatedCapable: false }],
  ["webp", { mime: "image/webp", ext: "webp", animatedCapable: true }],
  ["gif", { mime: "image/gif", ext: "gif", animatedCapable: true }],
  ["avif", { mime: "image/avif", ext: "avif", animatedCapable: false }],
]);

const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "avc1",
  "M4V ",
  "M4VH",
  "M4VP",
  "dash",
  "msdh",
  "msix",
  "3gp4",
  "3gp5",
  "3gp6",
  "f4v ",
  "mp71",
]);

const IMAGE_ISOBMFF_BRANDS = new Set([
  "avif",
  "avis",
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
]);

export interface InspectedImage {
  kind?: "image" | "video";
  buffer: Buffer;
  filename: string;
  mime: string;
  ext: string;
  width: number;
  height: number;
  sizeBytes: number;
  exif?: SafeExifMetadata | null;
}

export interface InspectedMedia extends InspectedImage {
  kind: "image" | "video";
}

/**
 * Inspects container magic bytes for MP4 / MOV / WebM / Ogg video files.
 * Explicitly excludes ISO-BMFF image brands (AVIF / HEIC) so they continue
 * through sharp validation.
 */
export function detectVideoFormat(
  rawBuffer: Buffer,
): { mime: string; ext: string } | null {
  if (rawBuffer.length < 12) return null;

  // ISO Base Media File Format: [4..7] === "ftyp"
  if (
    rawBuffer[4] === 0x66 &&
    rawBuffer[5] === 0x74 &&
    rawBuffer[6] === 0x79 &&
    rawBuffer[7] === 0x70
  ) {
    const majorBrand = rawBuffer.subarray(8, 12).toString("ascii");
    if (IMAGE_ISOBMFF_BRANDS.has(majorBrand)) {
      return null;
    }
    if (majorBrand === "qt  ") {
      return { mime: "video/quicktime", ext: "mov" };
    }
    if (MP4_BRANDS.has(majorBrand)) {
      return { mime: "video/mp4", ext: "mp4" };
    }
    // Check compatible brands list inside the ftyp box (bytes 16..min(boxSize, 64))
    const boxSize = Math.min(rawBuffer.readUInt32BE(0), rawBuffer.length, 64);
    for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
      const brand = rawBuffer.subarray(offset, offset + 4).toString("ascii");
      if (IMAGE_ISOBMFF_BRANDS.has(brand)) return null;
      if (brand === "qt  ") return { mime: "video/quicktime", ext: "mov" };
      if (MP4_BRANDS.has(brand)) return { mime: "video/mp4", ext: "mp4" };
    }
  }

  // WebM (EBML header 0x1A 0x45 0xDF 0xA3 + DocType "webm")
  if (
    rawBuffer[0] === 0x1a &&
    rawBuffer[1] === 0x45 &&
    rawBuffer[2] === 0xdf &&
    rawBuffer[3] === 0xa3
  ) {
    const headerAscii = rawBuffer
      .subarray(0, Math.min(rawBuffer.length, 64))
      .toString("latin1")
      .toLowerCase();
    if (headerAscii.includes("webm")) {
      return { mime: "video/webm", ext: "webm" };
    }
  }

  // Ogg container ("OggS")
  if (
    rawBuffer[0] === 0x4f &&
    rawBuffer[1] === 0x67 &&
    rawBuffer[2] === 0x67 &&
    rawBuffer[3] === 0x53
  ) {
    return { mime: "video/ogg", ext: "ogv" };
  }

  return null;
}

function buildUploadFilename(ext: string): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(8).toString("hex");
  return `folio-${stamp}-${suffix}.${ext}`;
}

/**
 * Validates raw bytes via sharp (ignoring untrusted client Content-Type),
 * rejects SVG and unsupported formats, and strips EXIF metadata from static
 * raster images while preserving dimensions.
 */
export async function inspectAndSanitizeImage(
  rawBuffer: Buffer,
  options: ImageSanitizeOptions = {},
): Promise<InspectedImage> {
  if (rawBuffer.length === 0) {
    throw errors.badRequest("上传文件为空");
  }
  if (rawBuffer.length > MAX_IMAGE_BYTES) {
    throw errors.payloadTooLarge("图片大小不能超过 10MB");
  }

  // Fast reject obvious SVG XML payloads before invoking native decoders.
  const head = rawBuffer.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
  if (head.startsWith("<svg") || head.includes("<svg")) {
    throw errors.validation("出于安全考虑，不允许上传 SVG 图片");
  }

const MAX_IMAGE_PIXELS = 25_000_000;
const MAX_IMAGE_DIMENSION = 8192;

  let metadata: Metadata;
  try {
    metadata = await sharp(rawBuffer, {
      animated: true,
      limitInputPixels: MAX_IMAGE_PIXELS,
    }).metadata();
  } catch {
    throw errors.validation("无法识别图片格式，仅支持 PNG/JPEG/WebP/GIF/AVIF");
  }

  const formatInfo = metadata.format ? ALLOWED_FORMATS.get(metadata.format) : undefined;
  if (!formatInfo) {
    throw errors.validation("不支持的图片格式，仅支持 PNG/JPEG/WebP/GIF/AVIF");
  }

  // Extract privacy-safe photographic EXIF (camera/lens/exposure/date only; never GPS)
  // BEFORE `.rotate()` strips all EXIF/GPS metadata from the uploaded bytes.
  const safeExif = extractSafeExif(metadata.exif);

  const isAnimated = Boolean(metadata.pages && metadata.pages > 1);
  let outputBuffer = rawBuffer;
  const width = metadata.width ?? 0;
  // For animated GIF/WebP sharp reports stacked total height in `metadata.height`;
  // `pageHeight` reflects the actual per-frame height.
  const height = (isAnimated ? metadata.pageHeight : undefined) ?? metadata.height ?? 0;

  if (
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_PIXELS
  ) {
    throw errors.validation("图片分辨率过高，请压缩后再上传");
  }

  let finalWidth = width;
  let finalHeight = height;
  let finalMime = formatInfo.mime;
  let finalExt = formatInfo.ext;

  if (!isAnimated && formatInfo.ext !== "gif") {
    try {
      // `.rotate()` applies EXIF orientation and strips EXIF/GPS metadata by default.
      let pipeline = sharp(rawBuffer, {
        limitInputPixels: MAX_IMAGE_PIXELS,
      }).rotate();

      const quality = Math.min(
        100,
        Math.max(40, Math.round(options.convertQuality ?? 82)),
      );
      if (options.convertFormat === "webp") {
        pipeline = pipeline.webp({ quality });
        finalMime = "image/webp";
        finalExt = "webp";
      } else if (options.convertFormat === "avif") {
        pipeline = pipeline.avif({ quality });
        finalMime = "image/avif";
        finalExt = "avif";
      }

      const processed = await pipeline.toBuffer({ resolveWithObject: true });
      outputBuffer = processed.data;
      finalWidth = processed.info.width;
      finalHeight = processed.info.height;
    } catch {
      throw errors.validation("图片处理失败，请检查文件是否损坏");
    }
  }

  if (finalWidth <= 0 || finalHeight <= 0) {
    throw errors.validation("无法读取图片尺寸");
  }

  return {
    kind: "image",
    buffer: outputBuffer,
    filename: buildUploadFilename(finalExt),
    mime: finalMime,
    ext: finalExt,
    width: finalWidth,
    height: finalHeight,
    sizeBytes: outputBuffer.length,
    exif: safeExif,
  };
}

/**
 * Validates either a raster image (PNG/JPEG/WebP/GIF/AVIF, <= 10MB, EXIF stripped)
 * or a container-verified video (MP4/WebM/MOV/Ogg, <= 50MB).
 */
export async function inspectAndSanitizeMedia(
  rawBuffer: Buffer,
  options: ImageSanitizeOptions = {},
): Promise<InspectedMedia> {
  if (rawBuffer.length === 0) {
    throw errors.badRequest("上传文件为空");
  }

  const head = rawBuffer
    .subarray(0, 256)
    .toString("utf8")
    .trimStart()
    .toLowerCase();
  if (head.startsWith("<svg") || head.includes("<svg")) {
    throw errors.validation("出于安全考虑，不允许上传 SVG 文件");
  }

  const video = detectVideoFormat(rawBuffer);
  if (video) {
    if (rawBuffer.length > MAX_VIDEO_BYTES) {
      throw errors.payloadTooLarge("视频大小不能超过 50MB");
    }
    return {
      kind: "video",
      buffer: rawBuffer,
      filename: buildUploadFilename(video.ext),
      mime: video.mime,
      ext: video.ext,
      width: 0,
      height: 0,
      sizeBytes: rawBuffer.length,
    };
  }

  const inspectedImage = await inspectAndSanitizeImage(rawBuffer, options);
  return {
    ...inspectedImage,
    kind: "image",
  };
}
