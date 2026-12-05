import "server-only";
import crypto from "node:crypto";
import sharp from "sharp";
import { errors } from "@/server/http/errors";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB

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

export interface InspectedImage {
  buffer: Buffer;
  filename: string;
  mime: string;
  ext: string;
  width: number;
  height: number;
  sizeBytes: number;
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

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(rawBuffer, { animated: true }).metadata();
  } catch {
    throw errors.validation("无法识别图片格式，仅支持 PNG/JPEG/WebP/GIF/AVIF");
  }

  const formatInfo = metadata.format ? ALLOWED_FORMATS.get(metadata.format) : undefined;
  if (!formatInfo) {
    throw errors.validation("不支持的图片格式，仅支持 PNG/JPEG/WebP/GIF/AVIF");
  }

  const isAnimated = Boolean(metadata.pages && metadata.pages > 1);
  let outputBuffer = rawBuffer;
  let width = metadata.width ?? 0;
  let height = metadata.height ?? 0;

  if (!isAnimated && formatInfo.ext !== "gif") {
    try {
      // `.rotate()` applies EXIF orientation and strips EXIF/GPS metadata by default.
      const processed = await sharp(rawBuffer)
        .rotate()
        .toBuffer({ resolveWithObject: true });
      outputBuffer = processed.data;
      width = processed.info.width;
      height = processed.info.height;
    } catch {
      throw errors.validation("图片处理失败，请检查文件是否损坏");
    }
  }

  if (width <= 0 || height <= 0) {
    throw errors.validation("无法读取图片尺寸");
  }

  return {
    buffer: outputBuffer,
    filename: buildUploadFilename(formatInfo.ext),
    mime: formatInfo.mime,
    ext: formatInfo.ext,
    width,
    height,
    sizeBytes: outputBuffer.length,
  };
}
