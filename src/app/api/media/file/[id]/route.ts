import crypto from "node:crypto";
import { getGlobalSingleton } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db/client";
import { getAdminSession } from "@/server/auth/guard";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { positiveIntParam } from "@/server/http/params";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  fetchImagebedFile,
  readPublicMediaRewriteConfig,
} from "@/server/modules/imagebed";
import {
  generateBlurredPreview,
  getCachedBlurredPreview,
  getMediaService,
  setCachedBlurredPreview,
} from "@/server/modules/media";
import { getOAuthService } from "@/server/modules/oauth";
import { MAX_IMAGE_BYTES } from "@/server/storage/image";

export const dynamic = "force-dynamic";

const SAFE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

function getInFlightBlurGenerations(): Map<string, Promise<Buffer>> {
  return getGlobalSingleton(
    "media.inFlightBlurGenerations",
    () => new Map<string, Promise<Buffer>>(),
  );
}

function resolveSafeImageMime(rawMime: string, fallbackMime: string): string {
  const first = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (SAFE_IMAGE_MIMES.has(first)) return first;
  const second = fallbackMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (SAFE_IMAGE_MIMES.has(second)) return second;
  return "application/octet-stream";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.mediaFile);

      const id = positiveIntParam.parse((await context.params).id);
      const mediaItem = getMediaService().getById(id);
      if (!mediaItem || mediaItem.storage !== "imagebed" || !mediaItem.remotePath) {
        throw errors.notFound("媒体文件不存在");
      }

      const reqUrl = new URL(request.url);
      const variant = reqUrl.searchParams.get("variant");
      const isBlurPreview = variant === "blur";

      // `/api/media/file/[id]` is exclusively a server-gated endpoint for blur-protected
      // media; block unauthenticated sequential ID enumeration of non-blurred assets.
      if (!mediaItem.isBlurred) {
        const admin = await getAdminSession();
        if (!admin) {
          throw errors.notFound("媒体文件不存在");
        }
      }

      // Strict authentication check before serving original bytes of a blur-protected image.
      if (!isBlurPreview && mediaItem.isBlurred) {
        const [oauthUser, admin] = await Promise.all([
          getOAuthService().userFromRequest(request),
          getAdminSession(),
        ]);
        if (!oauthUser && !admin) {
          return Response.json(
            {
              error: {
                code: "UNAUTHORIZED",
                message: "请先登录后查看受保护原图",
              },
            },
            {
              status: 401,
              headers: {
                "Cache-Control": "no-store",
                Vary: "Cookie",
              },
            },
          );
        }
      }

      const cfg = readPublicMediaRewriteConfig(getDb());
      if (!cfg.baseUrl) {
        throw errors.conflict("图床源地址未配置");
      }

      if (isBlurPreview) {
        if (!mediaItem.mime.trim().toLowerCase().startsWith("image/")) {
          throw errors.badRequest("仅图片资源支持模糊预览");
        }
        const cacheKey = `${mediaItem.id}:${mediaItem.remotePath}`;
        const blurEtag = `W/"blur-${crypto.createHash("sha1").update(cacheKey).digest("hex").slice(0, 16)}"`;
        if (request.headers.get("if-none-match") === blurEtag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: blurEtag,
              "Cache-Control": "public, max-age=86400",
              "X-Folio-Media-Variant": "blur",
            },
          });
        }

        let blurred = getCachedBlurredPreview(cacheKey);
        if (!blurred) {
          const inFlightBlurGenerations = getInFlightBlurGenerations();
          let task = inFlightBlurGenerations.get(cacheKey);
          if (!task) {
            task = (async () => {
              let fetched;
              try {
                fetched = await fetchImagebedFile(
                  { baseUrl: cfg.baseUrl },
                  mediaItem.remotePath,
                  { maxBytes: MAX_IMAGE_BYTES },
                );
              } catch {
                throw errors.upstream("无法从图床加载受保护图片");
              }
              if (fetched.status === 404) {
                throw errors.notFound("远端图片不存在");
              }
              if (fetched.status < 200 || fetched.status >= 300) {
                throw errors.upstream(
                  `图床返回异常状态码（HTTP ${fetched.status}）`,
                );
              }
              try {
                const generated = await generateBlurredPreview(fetched.buffer);
                setCachedBlurredPreview(cacheKey, generated);
                return generated;
              } catch {
                throw errors.upstream("生成模糊预览图失败");
              }
            })().finally(() => {
              inFlightBlurGenerations.delete(cacheKey);
            });
            inFlightBlurGenerations.set(cacheKey, task);
          }
          blurred = await task;
        }

        return new Response(new Uint8Array(blurred), {
          status: 200,
          headers: {
            "Content-Type": "image/webp",
            "Content-Length": String(blurred.length),
            ETag: blurEtag,
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            "X-Folio-Media-Variant": "blur",
          },
        });
      }

      let fetched;
      try {
        fetched = await fetchImagebedFile(
          { baseUrl: cfg.baseUrl },
          mediaItem.remotePath,
          { maxBytes: MAX_IMAGE_BYTES },
        );
      } catch {
        throw errors.upstream("无法从图床加载原图");
      }

      if (fetched.status === 404) {
        throw errors.notFound("远端图片不存在");
      }
      if (fetched.status < 200 || fetched.status >= 300) {
        throw errors.upstream(`图床返回异常状态码（HTTP ${fetched.status}）`);
      }

      const contentType = resolveSafeImageMime(
        fetched.contentType,
        mediaItem.mime,
      );
      const headers: Record<string, string> = {
        "Content-Type": contentType,
        "Content-Length": String(fetched.buffer.length),
        "X-Content-Type-Options": "nosniff",
        "X-Folio-Media-Variant": "original",
      };

      if (contentType === "application/octet-stream") {
        headers["Content-Disposition"] = "attachment";
        headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
      }

      headers["Cache-Control"] = "private, no-store";
      headers.Vary = "Cookie";

      return new Response(new Uint8Array(fetched.buffer), {
        status: 200,
        headers,
      });
    },
    { request },
  );
}
