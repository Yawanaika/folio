import "server-only";
import { desc, eq, like, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { media } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import {
  buildPublicMediaUrl,
  createImagebedService,
  createPublicMediaRewriter,
  deleteFromImagebed,
  uploadToImagebed,
  type ImagebedDeleteResult,
  type ImagebedRuntimeConfig,
  type ImagebedUploadResult,
} from "@/server/modules/imagebed";
import {
  inspectAndSanitizeImage,
  inspectAndSanitizeMedia,
  type InspectedImage,
} from "@/server/storage/image";
import type { MediaDto, PaginatedMediaDto } from "./contracts";

export interface MediaServiceDeps {
  upload?: (
    config: ImagebedRuntimeConfig,
    input: { filename: string; buffer: Buffer; contentType: string },
  ) => Promise<ImagebedUploadResult>;
  deleteRemote?: (
    config: ImagebedRuntimeConfig,
    remotePath: string,
  ) => Promise<ImagebedDeleteResult>;
}

function toDto(
  row: typeof media.$inferSelect,
  rewriteUrl: (url: string) => string,
): MediaDto {
  return {
    id: row.id,
    storage: row.storage,
    remotePath: row.remotePath,
    url: rewriteUrl(row.url),
    uploadChannel: row.uploadChannel,
    uploadFolder: row.uploadFolder,
    mime: row.mime,
    width: row.width,
    height: row.height,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createMediaService(
  db: AppDatabase,
  deps: MediaServiceDeps = {},
) {
  const imagebed = createImagebedService(db);
  const uploadFn = deps.upload ?? uploadToImagebed;
  const deleteRemoteFn = deps.deleteRemote ?? deleteFromImagebed;

  async function persistUploaded(inspected: InspectedImage): Promise<MediaDto> {
    const config = imagebed.getRuntimeConfig();

    const uploaded = await uploadFn(config, {
      filename: inspected.filename,
      buffer: inspected.buffer,
      contentType: inspected.mime,
    });
    const publicUrl = buildPublicMediaUrl(
      uploaded.remotePath,
      uploaded.url,
      config.publicBaseUrl ?? "",
    );

    const created = db
      .insert(media)
      .values({
        storage: "imagebed",
        remotePath: uploaded.remotePath,
        url: publicUrl,
        uploadChannel: config.uploadChannel,
        uploadFolder: config.uploadFolder,
        mime: inspected.mime,
        width: inspected.width,
        height: inspected.height,
        sizeBytes: inspected.sizeBytes,
      })
      .onConflictDoUpdate({
        target: media.remotePath,
        set: {
          url: publicUrl,
          mime: inspected.mime,
          width: inspected.width,
          height: inspected.height,
          sizeBytes: inspected.sizeBytes,
        },
      })
      .returning()
      .get();

    if (!created) throw errors.internal("保存媒体记录失败");
    return toDto(created, createPublicMediaRewriter(db));
  }

  return {
    list(query: { page: number; size: number; type?: "all" | "image" | "video" }): PaginatedMediaDto {
      const filterType = query.type ?? "all";
      const whereClause =
        filterType === "video"
          ? like(media.mime, "video/%")
          : filterType === "image"
            ? like(media.mime, "image/%")
            : undefined;

      const countRow = whereClause
        ? db
            .select({ count: sql<number>`count(*)` })
            .from(media)
            .where(whereClause)
            .get()
        : db.select({ count: sql<number>`count(*)` }).from(media).get();
      const total = Number(countRow?.count ?? 0);
      const offset = (query.page - 1) * query.size;

      const baseQuery = db.select().from(media);
      const rows = (whereClause ? baseQuery.where(whereClause) : baseQuery)
        .orderBy(desc(media.createdAt), desc(media.id))
        .limit(query.size)
        .offset(offset)
        .all();

      const rewriteUrl = createPublicMediaRewriter(db);
      return {
        items: rows.map((row) => toDto(row, rewriteUrl)),
        total,
        page: query.page,
        size: query.size,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.size),
      };
    },

    async uploadImage(rawBuffer: Buffer): Promise<MediaDto> {
      const inspected = await inspectAndSanitizeImage(rawBuffer);
      return persistUploaded(inspected);
    },

    async uploadMedia(rawBuffer: Buffer): Promise<MediaDto> {
      const inspected = await inspectAndSanitizeMedia(rawBuffer);
      return persistUploaded(inspected);
    },

    async delete(
      id: number,
      options: { deleteRemote?: boolean } = {},
    ): Promise<{ id: number; remoteDeleted: boolean }> {
      const existing = db.select().from(media).where(eq(media.id, id)).get();
      if (!existing) throw errors.notFound("媒体记录不存在");

      let remoteDeleted = false;
      if (options.deleteRemote && existing.storage === "imagebed") {
        const config = imagebed.getRuntimeConfig();
        const result = await deleteRemoteFn(config, existing.remotePath);
        remoteDeleted = result.deleted;
      }

      db.delete(media).where(eq(media.id, id)).run();
      return { id, remoteDeleted };
    },
  };
}
