import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { friendLink } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import type {
  CreateFriendInput,
  FriendLinkDto,
  UpdateFriendInput,
} from "./contracts";

export function createFriendsService(db: AppDatabase) {
  function toDto(
    row: typeof friendLink.$inferSelect,
    rw = createPublicMediaRewriter(db),
  ): FriendLinkDto {
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      avatar: row.avatar ? rw(row.avatar) : "",
      description: row.description,
      category: row.category,
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  return {
    listPublic(): FriendLinkDto[] {
      const rw = createSiteMediaRewriter(db).rewrite;
      return db
        .select()
        .from(friendLink)
        .where(eq(friendLink.isVisible, true))
        .orderBy(asc(friendLink.sortOrder), asc(friendLink.id))
        .all()
        .map((row) => toDto(row, rw));
    },

    listAdmin(): FriendLinkDto[] {
      const rw = createPublicMediaRewriter(db);
      return db
        .select()
        .from(friendLink)
        .orderBy(asc(friendLink.sortOrder), desc(friendLink.createdAt))
        .all()
        .map((row) => toDto(row, rw));
    },

    create(input: CreateFriendInput): FriendLinkDto {
      const now = new Date();
      const created = db
        .insert(friendLink)
        .values({
          name: input.name,
          url: input.url,
          avatar: input.avatar,
          description: input.description,
          category: input.category,
          sortOrder: input.sortOrder,
          isVisible: input.isVisible,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("创建友链失败");
      return toDto(created);
    },

    update(id: number, input: UpdateFriendInput): FriendLinkDto {
      const existing = db
        .select()
        .from(friendLink)
        .where(eq(friendLink.id, id))
        .get();
      if (!existing) throw errors.notFound("友链不存在");

      const updated = db
        .update(friendLink)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.avatar !== undefined ? { avatar: input.avatar } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isVisible !== undefined
            ? { isVisible: input.isVisible }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(friendLink.id, id))
        .returning()
        .get();
      if (!updated) throw errors.notFound("友链不存在");
      return toDto(updated);
    },

    delete(id: number): void {
      const res = db.delete(friendLink).where(eq(friendLink.id, id)).run();
      if (res.changes === 0) throw errors.notFound("友链不存在");
    },
  };
}
