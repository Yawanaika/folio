import { requireAdmin } from "@/server/auth/guard";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getMediaService } from "@/server/modules/media";
import { MAX_MEDIA_BYTES } from "@/server/storage/image";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.upload);
      await requireAdmin();

      const contentType = request.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("multipart/form-data")) {
        throw errors.badRequest("请使用 multipart/form-data 上传媒体文件");
      }

      const contentLength = request.headers.get("content-length");
      if (contentLength) {
        const declared = Number(contentLength);
        if (
          Number.isFinite(declared) &&
          declared > MAX_MEDIA_BYTES + 2 * 1024 * 1024
        ) {
          throw errors.payloadTooLarge("媒体文件大小不能超过 50MB");
        }
      }

      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        throw errors.badRequest("无法解析上传表单");
      }

      const file = form.get("file");
      if (!(file instanceof File)) {
        throw errors.badRequest("缺少 file 字段");
      }
      if (file.size <= 0) {
        throw errors.badRequest("上传文件为空");
      }
      if (file.size > MAX_MEDIA_BYTES) {
        throw errors.payloadTooLarge("媒体文件大小不能超过 50MB");
      }

      const rawBlur = form.get("isBlurred");
      const isBlurred =
        typeof rawBlur === "string" && rawBlur.trim() !== ""
          ? rawBlur === "1" || rawBlur === "true"
          : undefined;

      const buffer = Buffer.from(await file.arrayBuffer());
      const created = await getMediaService().uploadMedia(buffer, {
        isBlurred,
      });
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
