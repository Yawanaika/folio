import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  hasContentAccess,
  hashContentPasswordSync,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { isSqliteUniqueError } from "@/server/db/errors";
import { album, comment, photo } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import type {
  AlbumDto,
  CreateAlbumInput,
  CreatePhotoInput,
  PhotoDto,
  UpdateAlbumInput,
  UpdatePhotoInput,
} from "./contracts";

export function createAlbumsService(db: AppDatabase) {
  function toAlbumDto(
    row: typeof album.$inferSelect,
    rw = createPublicMediaRewriter(db),
  ): AlbumDto {
    return {
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      cover: row.cover ? rw(row.cover) : "",
      photoCount: row.photoCount,
      sortOrder: row.sortOrder,
      isPublic: row.isPublic,
      visibility: row.visibility,
      accessHint: row.accessHint,
      hasPassword: Boolean(row.accessPasswordHash),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  function toPhotoDto(
    row: typeof photo.$inferSelect,
    albumInfo?: { title: string; slug: string },
    rw = createPublicMediaRewriter(db),
    hideRemotePath = false,
  ): PhotoDto {
    return {
      id: row.id,
      albumId: row.albumId,
      ...(albumInfo
        ? { albumTitle: albumInfo.title, albumSlug: albumInfo.slug }
        : {}),
      title: row.title,
      caption: row.caption,
      url: rw(row.url),
      remotePath: hideRemotePath ? "" : row.remotePath,
      width: row.width,
      height: row.height,
      sizeBytes: row.sizeBytes,
      mime: row.mime,
      location: row.location,
      camera: row.camera,
      takenAt: row.takenAt,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt.toISOString(),
    };
  }

  function syncAlbumCount(
    tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
    albumId: number,
  ) {
    const row = tx
      .select({ count: sql<number>`count(*)` })
      .from(photo)
      .where(eq(photo.albumId, albumId))
      .get();
    tx.update(album)
      .set({ photoCount: Number(row?.count ?? 0), updatedAt: new Date() })
      .where(eq(album.id, albumId))
      .run();
  }

  return {
    listPublicAlbums(accessCtx?: ContentAccessContext): AlbumDto[] {
      const base = getDbCache(db).getOrCompute(
        ["albums", "media"],
        "albums:public",
        () => {
          const rw = createSiteMediaRewriter(db).rewrite;
          return db
            .select()
            .from(album)
            .where(eq(album.isPublic, true))
            .orderBy(asc(album.sortOrder), desc(album.createdAt))
            .all()
            .map((row) => ({
              dto: toAlbumDto(row, rw),
              accessPasswordHash: row.accessPasswordHash,
            }));
        },
      );

      return base.map(({ dto, accessPasswordHash }) => {
        const vis = dto.visibility ?? "public";
        if (vis === "public") return { ...dto, locked: false };
        const allowed = accessCtx
          ? hasContentAccess({
              targetType: "album",
              id: dto.id,
              visibility: vis,
              accessPasswordHash,
              context: accessCtx,
            })
          : false;
        if (allowed) return { ...dto, locked: false };
        return {
          ...dto,
          description: "",
          cover: "",
          locked: true,
        };
      });
    },

    getPublicAlbumBySlug(
      slug: string,
      accessCtx?: ContentAccessContext,
    ): { album: AlbumDto; photos: PhotoDto[]; locked: boolean } | null {
      const clean = slug.trim().toLowerCase();
      if (!clean) return null;
      const found = db
        .select()
        .from(album)
        .where(and(eq(album.slug, clean), eq(album.isPublic, true)))
        .get();
      if (!found) return null;

      const rw = createSiteMediaRewriter(db).rewrite;
      const dto = toAlbumDto(found, rw);
      const vis = found.visibility ?? "public";
      const allowed =
        vis === "public" ||
        (accessCtx
          ? hasContentAccess({
              targetType: "album",
              id: found.id,
              visibility: vis,
              accessPasswordHash: found.accessPasswordHash,
              context: accessCtx,
            })
          : false);

      if (!allowed) {
        return {
          album: { ...dto, description: "", cover: "", locked: true },
          photos: [],
          locked: true,
        };
      }

      const photos = db
        .select()
        .from(photo)
        .where(eq(photo.albumId, found.id))
        .orderBy(asc(photo.sortOrder), desc(photo.createdAt), desc(photo.id))
        .all()
        .map((p) =>
          toPhotoDto(p, { title: found.title, slug: found.slug }, rw, true),
        );

      return {
        album: { ...dto, locked: false },
        photos,
        locked: false,
      };
    },

    listPublicPhotos(albumSlug?: string, limit?: number): PhotoDto[] {
      const normalizedLimit =
        typeof limit === "number" && Number.isFinite(limit) && limit > 0
          ? Math.trunc(limit)
          : undefined;
      const cacheKey = `albums:publicPhotos:${albumSlug ?? ""}:${normalizedLimit ?? "all"}`;

      return getDbCache(db).getOrCompute(["albums", "media"], cacheKey, () => {
        const conditions = [
          eq(album.isPublic, true),
          eq(album.visibility, "public"),
        ];
        if (albumSlug) {
          conditions.push(eq(album.slug, albumSlug));
        }
        const query = db
          .select({
            photo,
            albumTitle: album.title,
            albumSlug: album.slug,
          })
          .from(photo)
          .innerJoin(album, eq(photo.albumId, album.id))
          .where(and(...conditions))
          .orderBy(asc(photo.sortOrder), desc(photo.createdAt), desc(photo.id));

        const rows = normalizedLimit ? query.limit(normalizedLimit).all() : query.all();
        const rw = createSiteMediaRewriter(db).rewrite;
        return rows.map((r) =>
          toPhotoDto(
            r.photo,
            { title: r.albumTitle, slug: r.albumSlug },
            rw,
            true,
          ),
        );
      });
    },

    listAdminAlbums(): AlbumDto[] {
      const rw = createPublicMediaRewriter(db);
      return db
        .select()
        .from(album)
        .orderBy(asc(album.sortOrder), desc(album.createdAt))
        .all()
        .map((row) => toAlbumDto(row, rw));
    },

    getAdminAlbumById(id: number): { album: AlbumDto; photos: PhotoDto[] } {
      const found = db.select().from(album).where(eq(album.id, id)).get();
      if (!found) throw errors.notFound("相册不存在");

      const rw = createPublicMediaRewriter(db);
      const photos = db
        .select()
        .from(photo)
        .where(eq(photo.albumId, id))
        .orderBy(asc(photo.sortOrder), desc(photo.createdAt), desc(photo.id))
        .all()
        .map((p) => toPhotoDto(p, { title: found.title, slug: found.slug }, rw));

      return { album: toAlbumDto(found, rw), photos };
    },

    createAlbum(input: CreateAlbumInput): AlbumDto {
      const now = new Date();
      const visibility = input.visibility ?? "public";
      const accessPasswordHash =
        visibility === "password" && input.accessPassword?.trim()
          ? hashContentPasswordSync(input.accessPassword)
          : "";
      if (visibility === "password" && !accessPasswordHash) {
        throw errors.validation("暗号保护相册必须设置访问暗号");
      }
      let created: typeof album.$inferSelect | undefined;
      try {
        created = db
          .insert(album)
          .values({
            title: input.title,
            slug: input.slug,
            description: input.description,
            cover: input.cover,
            sortOrder: input.sortOrder,
            isPublic: input.isPublic,
            visibility,
            accessPasswordHash,
            accessHint: input.accessHint ?? "",
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict(`相册 Slug "${input.slug}" 已存在`);
        }
        throw error;
      }
      if (!created) throw errors.internal("创建相册失败");
      invalidateDbCache(db, ["albums"]);
      return toAlbumDto(created);
    },

    updateAlbum(id: number, input: UpdateAlbumInput): AlbumDto {
      const existing = db.select().from(album).where(eq(album.id, id)).get();
      if (!existing) throw errors.notFound("相册不存在");

      const nextVisibility = input.visibility ?? existing.visibility;
      let nextPasswordHash = existing.accessPasswordHash;
      if (input.clearAccessPassword || nextVisibility !== "password") {
        nextPasswordHash = "";
      }
      if (input.accessPassword && input.accessPassword.trim()) {
        nextPasswordHash = hashContentPasswordSync(input.accessPassword);
      }
      if (nextVisibility === "password" && !nextPasswordHash) {
        throw errors.validation("暗号保护相册必须设置访问暗号");
      }

      let updated: typeof album.$inferSelect | undefined;
      try {
        updated = db
          .update(album)
          .set({
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            ...(input.cover !== undefined ? { cover: input.cover } : {}),
            ...(input.sortOrder !== undefined
              ? { sortOrder: input.sortOrder }
              : {}),
            ...(input.isPublic !== undefined
              ? { isPublic: input.isPublic }
              : {}),
            visibility: nextVisibility,
            accessPasswordHash: nextPasswordHash,
            ...(input.accessHint !== undefined
              ? { accessHint: input.accessHint }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(album.id, id))
          .returning()
          .get();
      } catch (error) {
        if (isSqliteUniqueError(error)) {
          throw errors.conflict(`相册 Slug "${input.slug}" 已存在`);
        }
        throw error;
      }
      if (!updated) throw errors.notFound("相册不存在");
      invalidateDbCache(db, ["albums"]);
      return toAlbumDto(updated);
    },

    deleteAlbum(id: number): void {
      db.transaction(
        (tx) => {
          const existing = tx
            .select({ id: album.id })
            .from(album)
            .where(eq(album.id, id))
            .get();
          if (!existing) throw errors.notFound("相册不存在");

          const photoIds = tx
            .select({ id: photo.id })
            .from(photo)
            .where(eq(photo.albumId, id))
            .all()
            .map((p) => p.id);

          tx.delete(album).where(eq(album.id, id)).run();
          for (let i = 0; i < photoIds.length; i += 500) {
            tx.delete(comment)
              .where(
                and(
                  eq(comment.targetType, "photo"),
                  inArray(comment.targetId, photoIds.slice(i, i + 500)),
                ),
              )
              .run();
          }
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["albums", "comments"]);
    },

    addPhoto(input: CreatePhotoInput): PhotoDto {
      const dto = db.transaction(
        (tx) => {
          const targetAlbum = tx
            .select()
            .from(album)
            .where(eq(album.id, input.albumId))
            .get();
          if (!targetAlbum) throw errors.notFound("目标相册不存在");

          const created = tx
            .insert(photo)
            .values({
              albumId: input.albumId,
              title: input.title,
              caption: input.caption,
              url: input.url,
              remotePath: input.remotePath,
              width: input.width,
              height: input.height,
              sizeBytes: input.sizeBytes,
              mime: input.mime,
              location: input.location,
              camera: input.camera,
              takenAt: input.takenAt,
              sortOrder: input.sortOrder,
            })
            .returning()
            .get();

          if (!created) throw errors.internal("保存照片失败");

          if (!targetAlbum.cover) {
            tx.update(album)
              .set({ cover: created.url, updatedAt: new Date() })
              .where(eq(album.id, targetAlbum.id))
              .run();
          }
          syncAlbumCount(tx, targetAlbum.id);

          return toPhotoDto(created, {
            title: targetAlbum.title,
            slug: targetAlbum.slug,
          });
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["albums"]);
      return dto;
    },

    updatePhoto(id: number, input: UpdatePhotoInput): PhotoDto {
      const existing = db.select().from(photo).where(eq(photo.id, id)).get();
      if (!existing) throw errors.notFound("照片不存在");

      const updated = db
        .update(photo)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.caption !== undefined ? { caption: input.caption } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.camera !== undefined ? { camera: input.camera } : {}),
          ...(input.takenAt !== undefined ? { takenAt: input.takenAt } : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
        })
        .where(eq(photo.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("照片不存在");
      invalidateDbCache(db, ["albums"]);
      return toPhotoDto(updated);
    },

    deletePhoto(id: number): { id: number; albumId: number } {
      const deleted = db.transaction(
        (tx) => {
          const existing = tx
            .select({ id: photo.id, albumId: photo.albumId, url: photo.url })
            .from(photo)
            .where(eq(photo.id, id))
            .get();
          if (!existing) throw errors.notFound("照片不存在");

          tx.delete(photo).where(eq(photo.id, id)).run();
          tx.delete(comment)
            .where(
              and(eq(comment.targetType, "photo"), eq(comment.targetId, id)),
            )
            .run();

          // If the deleted photo was used as the album cover, promote the next remaining photo (or clear).
          const parentAlbum = tx
            .select({ id: album.id, cover: album.cover })
            .from(album)
            .where(eq(album.id, existing.albumId))
            .get();
          if (parentAlbum && parentAlbum.cover === existing.url) {
            const replacement = tx
              .select({ url: photo.url })
              .from(photo)
              .where(eq(photo.albumId, existing.albumId))
              .orderBy(asc(photo.sortOrder), desc(photo.createdAt), desc(photo.id))
              .limit(1)
              .get();
            tx.update(album)
              .set({ cover: replacement?.url ?? "", updatedAt: new Date() })
              .where(eq(album.id, existing.albumId))
              .run();
          }

          syncAlbumCount(tx, existing.albumId);
          return { id: existing.id, albumId: existing.albumId };
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["albums", "comments"]);
      return deleted;
    },
  };
}
