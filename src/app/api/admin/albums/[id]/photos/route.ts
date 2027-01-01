import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidatePhotos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { createPhotoInput, getAlbumsService } from "@/server/modules/albums";
import { getMediaService } from "@/server/modules/media";
import { MAX_MEDIA_BYTES } from "@/server/storage/image";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const albumId = positiveIntParam.parse((await context.params).id);
      const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

      if (contentType.includes("multipart/form-data")) {
        enforceRateLimit(request, rateLimits.upload);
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
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof File) || file.size <= 0) {
          throw errors.badRequest("请选择要上传的图片或视频文件");
        }
        if (file.size > MAX_MEDIA_BYTES) {
          throw errors.payloadTooLarge("媒体文件大小不能超过 50MB");
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const uploaded = await getMediaService().uploadMedia(buffer);

        const created = getAlbumsService().addPhoto(
          createPhotoInput.parse({
            albumId,
            title: String(form.get("title") ?? "").trim() || file.name.replace(/\.[^.]+$/, ""),
            caption: String(form.get("caption") ?? "").trim(),
            location: String(form.get("location") ?? "").trim(),
            camera:
              String(form.get("camera") ?? "").trim() ||
              uploaded.exif?.cameraSummary ||
              "",
            takenAt:
              String(form.get("takenAt") ?? "").trim() ||
              uploaded.exif?.takenAt ||
              "",
            url: uploaded.url,
            remotePath: uploaded.remotePath,
            width: uploaded.width,
            height: uploaded.height,
            sizeBytes: uploaded.sizeBytes,
            mime: uploaded.mime,
          }),
        );
        revalidatePhotos();
        return Response.json(created, { status: 201 });
      }

      const body = await parseJsonBody(
        request,
        createPhotoInput.omit({ albumId: true }),
      );
      const created = getAlbumsService().addPhoto({ ...body, albumId });
      revalidatePhotos();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
