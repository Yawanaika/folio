import type { z } from "zod";
import { errors } from "./errors";

const DEFAULT_MAX_JSON_BYTES = 2 * 1024 * 1024; // 2MB

export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
  maxBytes = DEFAULT_MAX_JSON_BYTES,
): Promise<z.infer<T>> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw errors.payloadTooLarge();
    }
  }

  let rawText: string;
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw errors.payloadTooLarge();
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AppError") {
        throw err;
      }
      throw errors.badRequest("无法读取请求体");
    } finally {
      reader.releaseLock();
    }
    rawText = Buffer.concat(chunks, totalBytes).toString("utf8");
  } else {
    try {
      rawText = await request.text();
    } catch {
      throw errors.badRequest("无法读取请求体");
    }
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      throw errors.payloadTooLarge();
    }
  }

  let parsed: unknown;
  try {
    parsed = rawText.trim() ? JSON.parse(rawText) : {};
  } catch {
    throw errors.badRequest("请求体不是有效的 JSON");
  }

  return schema.parse(parsed);
}

export function parseSearchParams<T extends z.ZodType>(
  request: Request,
  schema: T,
): z.infer<T> {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    raw[key] = value;
  }
  return schema.parse(raw);
}
