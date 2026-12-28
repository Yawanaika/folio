import "server-only";
import { and, desc, eq, inArray, like, sql, type SQL } from "drizzle-orm";
import { invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { media } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import {
  buildPublicMediaUrl,
  createImagebedService,
  createPublicMediaRewriter,
  deleteFromImagebed,
  listFromImagebedWithMeta,
  uploadToImagebed,
  type ImagebedDeleteResult,
  type ImagebedListOptions,
  type ImagebedListResult,
  type ImagebedRemoteFile,
  type ImagebedRuntimeConfig,
  type ImagebedUploadResult,
} from "@/server/modules/imagebed";
import {
  inspectAndSanitizeImage,
  inspectAndSanitizeMedia,
  type InspectedImage,
} from "@/server/storage/image";
import { invalidateBlurredPreviewCache } from "./blur";
import {
  scanMediaReferences,
  type MediaReferenceDto,
} from "./references";
import {
  batchMediaInput,
  syncMediaInput,
  updateMediaInput,
  type BatchMediaInput,
  type MediaBatchResult,
  type MediaDto,
  type MediaSyncResult,
  type PaginatedMediaDto,
  type SyncMediaInput,
  type UpdateMediaInput,
} from "./contracts";

export interface MediaServiceDeps {
  upload?: (
    config: ImagebedRuntimeConfig,
    input: { filename: string; buffer: Buffer; contentType: string },
  ) => Promise<ImagebedUploadResult>;
  deleteRemote?: (
    config: ImagebedRuntimeConfig,
    remotePath: string,
  ) => Promise<ImagebedDeleteResult>;
  listRemote?: (
    config: ImagebedRuntimeConfig,
    options?: ImagebedListOptions,
  ) => Promise<ImagebedRemoteFile[] | ImagebedListResult>;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function isImageMime(mime: string): boolean {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  return base.startsWith("image/");
}

function isSupportedSyncedMedia(file: ImagebedRemoteFile): boolean {
  const mime = file.mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime === "image/svg+xml") return false;
  return mime.startsWith("image/") || mime.startsWith("video/");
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
    isBlurred: row.isBlurred,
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
  const listRemoteFn = deps.listRemote ?? listFromImagebedWithMeta;

  async function persistUploaded(
    inspected: InspectedImage,
    options: { isBlurred?: boolean } = {},
  ): Promise<MediaDto> {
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
    const shouldBlur = isImageMime(inspected.mime)
      ? Boolean(options.isBlurred ?? config.defaultBlur ?? false)
      : false;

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
        isBlurred: shouldBlur,
      })
      .onConflictDoUpdate({
        target: media.remotePath,
        set: {
          url: publicUrl,
          mime: inspected.mime,
          width: inspected.width,
          height: inspected.height,
          sizeBytes: inspected.sizeBytes,
          isBlurred: shouldBlur,
        },
      })
      .returning()
      .get();

    if (!created) throw errors.internal("保存媒体记录失败");
    invalidateDbCache(db, ["media"]);
    invalidateBlurredPreviewCache(created.id);
    const dto = toDto(created, createPublicMediaRewriter(db));
    return inspected.exif ? { ...dto, exif: inspected.exif } : dto;
  }

  return {
    list(query: {
      page: number;
      size: number;
      type?: "all" | "image" | "video";
      blurred?: "all" | "blurred" | "normal";
      q?: string;
    }): PaginatedMediaDto {
      const filterType = query.type ?? "all";
      const filterBlurred = query.blurred ?? "all";
      const search = (query.q ?? "").trim();

      const conditions: SQL[] = [];
      if (filterType === "video") {
        conditions.push(like(media.mime, "video/%"));
      } else if (filterType === "image") {
        conditions.push(like(media.mime, "image/%"));
      }

      if (filterBlurred === "blurred") {
        conditions.push(eq(media.isBlurred, true));
      } else if (filterBlurred === "normal") {
        conditions.push(eq(media.isBlurred, false));
      }

      if (search) {
        const pat = `%${escapeLikePattern(search)}%`;
        conditions.push(
          sql`(${media.remotePath} LIKE ${pat} ESCAPE '\\' OR ${media.uploadFolder} LIKE ${pat} ESCAPE '\\')`,
        );
      }

      const whereClause =
        conditions.length > 0 ? and(...conditions) : undefined;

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

    getById(id: number): MediaDto | null {
      const row = db.select().from(media).where(eq(media.id, id)).get();
      if (!row) return null;
      return toDto(row, createPublicMediaRewriter(db));
    },

    async uploadImage(
      rawBuffer: Buffer,
      options: { isBlurred?: boolean } = {},
    ): Promise<MediaDto> {
      const cfg = imagebed.getSettings();
      const inspected = await inspectAndSanitizeImage(rawBuffer, {
        convertFormat: cfg.convertFormat,
        convertQuality: cfg.convertQuality,
      });
      return persistUploaded(inspected, options);
    },

    async uploadMedia(
      rawBuffer: Buffer,
      options: { isBlurred?: boolean } = {},
    ): Promise<MediaDto> {
      const cfg = imagebed.getSettings();
      const inspected = await inspectAndSanitizeMedia(rawBuffer, {
        convertFormat: cfg.convertFormat,
        convertQuality: cfg.convertQuality,
      });
      return persistUploaded(inspected, options);
    },

    update(id: number, rawInput: UpdateMediaInput): MediaDto {
      const input = updateMediaInput.parse(rawInput);
      const existing = db.select().from(media).where(eq(media.id, id)).get();
      if (!existing) throw errors.notFound("媒体记录不存在");

      if (input.isBlurred && !isImageMime(existing.mime)) {
        throw errors.validation("目前仅支持为图片资源开启模糊保护");
      }

      const updated = db
        .update(media)
        .set({ isBlurred: input.isBlurred })
        .where(eq(media.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("媒体记录不存在");

      invalidateDbCache(db, ["media"]);
      invalidateBlurredPreviewCache(id);
      return toDto(updated, createPublicMediaRewriter(db));
    },

    async batch(rawInput: BatchMediaInput): Promise<MediaBatchResult> {
      const input = batchMediaInput.parse(rawInput);
      const uniqueIds = [...new Set(input.ids)];
      const rows = db
        .select()
        .from(media)
        .where(inArray(media.id, uniqueIds))
        .all();

      if (input.action === "blur" || input.action === "unblur") {
        const targetBlur = input.action === "blur";
        const eligibleIds = rows
          .filter((r) => !targetBlur || isImageMime(r.mime))
          .map((r) => r.id);
        const skipped = uniqueIds.length - eligibleIds.length;

        if (eligibleIds.length > 0) {
          for (let i = 0; i < eligibleIds.length; i += 500) {
            db.update(media)
              .set({ isBlurred: targetBlur })
              .where(inArray(media.id, eligibleIds.slice(i, i + 500)))
              .run();
          }
          invalidateDbCache(db, ["media"]);
          invalidateBlurredPreviewCache();
        }

        return {
          action: input.action,
          affected: eligibleIds.length,
          skipped,
          remoteDeleted: 0,
        };
      }

      // action === "delete"
      if (!input.force) {
        const refMap = scanMediaReferences(db, rows);
        const referenced = rows.filter(
          (row) => (refMap.get(row.id)?.length ?? 0) > 0,
        );
        if (referenced.length > 0) {
          const sample = referenced
            .slice(0, 3)
            .map((row) => {
              const refs = refMap.get(row.id) ?? [];
              return `${row.remotePath}（被 ${refs[0]?.label ?? "站内内容"} 等 ${refs.length} 处引用）`;
            })
            .join("；");
          throw errors.conflict(
            `选中的 ${referenced.length} 项媒体正在被站内内容引用：${sample}。如需强制删除请再次确认。`,
          );
        }
      }

      const config = input.deleteRemote ? imagebed.getRuntimeConfig() : null;
      let remoteDeleted = 0;
      const deletedIds: number[] = [];
      let firstError: unknown = null;

      // Bounded parallel remote deletion (5 at a time) to avoid serial network latency.
      // Always persist SQLite deletions for already-deleted remote objects even if a later item fails.
      const CONCURRENCY = 5;
      try {
        for (let i = 0; i < rows.length; i += CONCURRENCY) {
          const slice = rows.slice(i, i + CONCURRENCY);
          const settled = await Promise.allSettled(
            slice.map(async (row) => {
              let remoteWasDeleted = false;
              if (input.deleteRemote && config && row.storage === "imagebed") {
                const res = await deleteRemoteFn(config, row.remotePath);
                remoteWasDeleted = res.deleted;
              }
              return { id: row.id, remoteWasDeleted };
            }),
          );
          for (const outcome of settled) {
            if (outcome.status === "fulfilled") {
              if (outcome.value.remoteWasDeleted) remoteDeleted += 1;
              deletedIds.push(outcome.value.id);
            } else if (!firstError) {
              firstError = outcome.reason;
            }
          }
          if (firstError) break;
        }
      } finally {
        if (deletedIds.length > 0) {
          db.transaction(
            (tx) => {
              for (let i = 0; i < deletedIds.length; i += 500) {
                tx.delete(media)
                  .where(inArray(media.id, deletedIds.slice(i, i + 500)))
                  .run();
              }
            },
            { behavior: "immediate" },
          );
          invalidateDbCache(db, ["media"]);
          invalidateBlurredPreviewCache();
        }
      }

      if (firstError) {
        throw firstError;
      }

      return {
        action: "delete",
        affected: deletedIds.length,
        skipped: uniqueIds.length - deletedIds.length,
        remoteDeleted,
      };
    },

    async syncFromImagebed(
      rawInput: SyncMediaInput = {},
    ): Promise<MediaSyncResult> {
      const input = syncMediaInput.parse(rawInput);
      const config = imagebed.getRuntimeConfig();
      const folderPrefix = input.folder
        .replace(/^\/+/, "")
        .replace(/\/+$/, "");

      const rawList = await listRemoteFn(config, {
        dir: folderPrefix,
      });
      const remoteFiles = Array.isArray(rawList) ? rawList : rawList.files;
      const remoteTruncated = Array.isArray(rawList) ? false : rawList.truncated;

      const defaultBlurNew = Boolean(
        input.defaultBlur ?? config.defaultBlur ?? false,
      );
      const publicBase = config.publicBaseUrl ?? "";

      const summary = db.transaction((tx) => {
        const existingRows = tx
          .select()
          .from(media)
          .where(eq(media.storage, "imagebed"))
          .all();
        const existingByPath = new Map<string, typeof media.$inferSelect>();
        for (const row of existingRows) {
          existingByPath.set(row.remotePath, row);
        }

        const seenPaths = new Set<string>();
        let inserted = 0;
        let updated = 0;
        let skipped = 0;

        for (const remote of remoteFiles) {
          // Record remotePath before skipping unsupported MIME so `pruneMissing`
          // cannot drop existing protected records just because upstream omitted MIME.
          seenPaths.add(remote.remotePath);
          if (!isSupportedSyncedMedia(remote)) {
            skipped += 1;
            continue;
          }
          const publicUrl = buildPublicMediaUrl(
            remote.remotePath,
            remote.url,
            publicBase,
          );
          const existing = existingByPath.get(remote.remotePath);

          if (existing) {
            const nextMime =
              existing.mime && existing.mime !== "application/octet-stream"
                ? existing.mime
                : remote.mime;
            const nextWidth = existing.width > 0 ? existing.width : remote.width;
            const nextHeight =
              existing.height > 0 ? existing.height : remote.height;
            const nextSize =
              existing.sizeBytes > 0 ? existing.sizeBytes : remote.sizeBytes;
            const nextChannel =
              remote.uploadChannel !== "default"
                ? remote.uploadChannel
                : existing.uploadChannel;
            const nextFolder = remote.uploadFolder || existing.uploadFolder;

            const changed =
              existing.url !== publicUrl ||
              existing.mime !== nextMime ||
              existing.width !== nextWidth ||
              existing.height !== nextHeight ||
              existing.sizeBytes !== nextSize ||
              existing.uploadChannel !== nextChannel ||
              existing.uploadFolder !== nextFolder;

            if (changed) {
              tx.update(media)
                .set({
                  url: publicUrl,
                  mime: nextMime,
                  width: nextWidth,
                  height: nextHeight,
                  sizeBytes: nextSize,
                  uploadChannel: nextChannel,
                  uploadFolder: nextFolder,
                })
                .where(eq(media.id, existing.id))
                .run();
              updated += 1;
            }
          } else {
            tx.insert(media)
              .values({
                storage: "imagebed",
                remotePath: remote.remotePath,
                url: publicUrl,
                uploadChannel: remote.uploadChannel,
                uploadFolder: remote.uploadFolder,
                mime: remote.mime,
                width: remote.width,
                height: remote.height,
                sizeBytes: remote.sizeBytes,
                isBlurred: isImageMime(remote.mime) ? defaultBlurNew : false,
                createdAt: remote.createdAt,
              })
              .run();
            inserted += 1;
          }
        }

        let pruned = 0;
        if (input.pruneMissing && !remoteTruncated) {
          const scopePrefix = folderPrefix ? `${folderPrefix}/` : "";
          const toDeleteIds: number[] = [];
          for (const row of existingRows) {
            if (scopePrefix && !row.remotePath.startsWith(scopePrefix)) {
              continue;
            }
            // Never silently prune blur-protected media records during bulk sync.
            if (row.isBlurred) {
              continue;
            }
            if (!seenPaths.has(row.remotePath)) {
              toDeleteIds.push(row.id);
            }
          }
          if (toDeleteIds.length > 0) {
            for (let i = 0; i < toDeleteIds.length; i += 500) {
              tx.delete(media)
                .where(inArray(media.id, toDeleteIds.slice(i, i + 500)))
                .run();
            }
            pruned = toDeleteIds.length;
          }
        }

        return {
          scanned: remoteFiles.length,
          inserted,
          updated,
          pruned,
          skipped,
        };
      }, { behavior: "immediate" });

      if (summary.inserted > 0 || summary.updated > 0 || summary.pruned > 0) {
        invalidateDbCache(db, ["media"]);
        invalidateBlurredPreviewCache();
      }

      return summary;
    },

    countAll(): number {
      const row = db.select({ count: sql<number>`count(*)` }).from(media).get();
      return Number(row?.count ?? 0);
    },

    getReferences(id: number): MediaReferenceDto[] {
      const existing = db.select().from(media).where(eq(media.id, id)).get();
      if (!existing) throw errors.notFound("媒体记录不存在");
      return scanMediaReferences(db, [existing]).get(id) ?? [];
    },

    listOrphans(): MediaDto[] {
      const allRows = db
        .select()
        .from(media)
        .orderBy(desc(media.createdAt), desc(media.id))
        .all();
      const refMap = scanMediaReferences(db, allRows);
      const rewriteUrl = createPublicMediaRewriter(db);
      return allRows
        .filter((row) => (refMap.get(row.id)?.length ?? 0) === 0)
        .map((row) => toDto(row, rewriteUrl));
    },

    async delete(
      id: number,
      options: { deleteRemote?: boolean; force?: boolean } = {},
    ): Promise<{ id: number; remoteDeleted: boolean }> {
      const existing = db.select().from(media).where(eq(media.id, id)).get();
      if (!existing) throw errors.notFound("媒体记录不存在");

      if (!options.force) {
        const refs = scanMediaReferences(db, [existing]).get(id) ?? [];
        if (refs.length > 0) {
          const labels = refs
            .slice(0, 3)
            .map((r) => r.label)
            .join("、");
          throw errors.conflict(
            `该媒体正在被站内内容引用（共 ${refs.length} 处：${labels}），删除将导致断图。如需强制删除请确认。`,
          );
        }
      }

      let remoteDeleted = false;
      if (options.deleteRemote && existing.storage === "imagebed") {
        const config = imagebed.getRuntimeConfig();
        const result = await deleteRemoteFn(config, existing.remotePath);
        remoteDeleted = result.deleted;
      }

      db.delete(media).where(eq(media.id, id)).run();
      invalidateDbCache(db, ["media"]);
      invalidateBlurredPreviewCache(id);
      return { id, remoteDeleted };
    },
  };
}
