import "server-only";
import crypto from "node:crypto";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  album,
  comment,
  memo,
  oauthAccount,
  photo,
  post,
  siteSetting,
  type CommentStatus,
  type CommentTargetType,
  type OAuthProviderKey,
} from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import type { GithubPublicUser } from "@/server/modules/github-auth/contracts";
import type { OAuthPublicUser } from "@/server/modules/oauth/contracts";
import {
  commentModerationSettingsSchema,
  type AdminCommentDto,
  type AdminCommentListResult,
  type CommentListResult,
  type CommentModerationSettings,
  type CreateCommentInput,
  type PublicCommentDto,
} from "./contracts";

const COMMENT_SETTINGS_KEY = "comment.moderation";

function hashEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!clean) return "";
  return crypto.createHash("sha256").update(clean).digest("hex").slice(0, 16);
}

function normalizeProvider(raw: string): OAuthProviderKey | "" {
  if (
    raw === "github" ||
    raw === "google" ||
    raw === "x" ||
    raw === "telegram" ||
    raw === "linuxdo" ||
    raw === "steam"
  ) {
    return raw;
  }
  return "";
}

export function createCommentsService(db: AppDatabase) {
  function syncMemoCommentCount(memoId: number): void {
    const totalRow = db
      .select({ total: count() })
      .from(comment)
      .where(
        and(
          eq(comment.targetType, "memo"),
          eq(comment.targetId, memoId),
          eq(comment.status, "approved"),
        ),
      )
      .get();
    db.update(memo)
      .set({ commentCount: totalRow?.total ?? 0 })
      .where(eq(memo.id, memoId))
      .run();
  }

  function assertTargetExists(
    targetType: CommentTargetType,
    targetId: number,
  ): void {
    if (targetType === "guestbook") {
      return;
    }
    if (targetId <= 0) {
      throw errors.badRequest("评论目标 ID 无效");
    }
    if (targetType === "post") {
      const found = db
        .select({ id: post.id })
        .from(post)
        .where(and(eq(post.id, targetId), eq(post.status, "published")))
        .get();
      if (!found) throw errors.notFound("目标文章不存在或未发布");
      return;
    }
    if (targetType === "memo") {
      const found = db
        .select({ id: memo.id })
        .from(memo)
        .where(and(eq(memo.id, targetId), eq(memo.isPublic, true)))
        .get();
      if (!found) throw errors.notFound("目标碎碎念不存在");
      return;
    }
    if (targetType === "photo") {
      const found = db
        .select({ id: photo.id })
        .from(photo)
        .innerJoin(album, eq(photo.albumId, album.id))
        .where(and(eq(photo.id, targetId), eq(album.isPublic, true)))
        .get();
      if (!found) throw errors.notFound("目标照片不存在");
    }
  }

  return {
    getModerationSettings(): CommentModerationSettings {
      const row = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, COMMENT_SETTINGS_KEY))
        .get();
      if (!row) return { requireApproval: false, allowGuestComments: true };
      const parsed = commentModerationSettingsSchema.safeParse(row.valueJson);
      return parsed.success
        ? parsed.data
        : { requireApproval: false, allowGuestComments: true };
    },

    saveModerationSettings(
      input: Partial<CommentModerationSettings>,
    ): CommentModerationSettings {
      const current = this.getModerationSettings();
      const parsed = commentModerationSettingsSchema.parse({
        ...current,
        ...input,
      });
      const now = new Date();
      db.insert(siteSetting)
        .values({ key: COMMENT_SETTINGS_KEY, valueJson: parsed, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: parsed, updatedAt: now },
        })
        .run();
      return parsed;
    },

    listPublic(
      targetType: CommentTargetType,
      targetId = 0,
    ): CommentListResult {
      const normalizedTargetId = targetType === "guestbook" ? 0 : targetId;
      const rows = db
        .select()
        .from(comment)
        .where(
          and(
            eq(comment.targetType, targetType),
            eq(comment.targetId, normalizedTargetId),
            eq(comment.status, "approved"),
          ),
        )
        .orderBy(asc(comment.createdAt), asc(comment.id))
        .all();

      const byId = new Map<number, PublicCommentDto>();
      const roots: PublicCommentDto[] = [];

      for (const row of rows) {
        byId.set(row.id, {
          id: row.id,
          targetType: row.targetType,
          targetId: row.targetId,
          parentId: row.parentId ?? null,
          authorName: row.authorName,
          authorUrl: row.authorUrl,
          authorAvatar: row.authorAvatar,
          authorProvider: normalizeProvider(row.authorProvider),
          authorProfileUrl: row.authorProfileUrl,
          avatarHash: row.avatarHash,
          content: row.content,
          isAdmin: row.isAdmin,
          createdAt: row.createdAt.toISOString(),
          replies: [],
        });
      }

      for (const dto of byId.values()) {
        if (dto.parentId && byId.has(dto.parentId)) {
          byId.get(dto.parentId)!.replies.push(dto);
        } else {
          roots.push(dto);
        }
      }

      // Guestbook shows newest top-level greetings first; inline discussions show chronological order
      if (targetType === "guestbook") {
        roots.reverse();
      }

      return {
        items: roots,
        total: rows.length,
      };
    },

    createPublic(
      input: CreateCommentInput,
      context: {
        visitorKey: string;
        isAdmin?: boolean;
        adminName?: string;
        oauthUser?: OAuthPublicUser | null;
        githubUser?: GithubPublicUser | null;
        requireOAuthAuth?: boolean;
        requireGithubAuth?: boolean;
      },
    ): { comment: PublicCommentDto; status: CommentStatus } {
      const normalizedTargetId =
        input.targetType === "guestbook" ? 0 : input.targetId;
      assertTargetExists(input.targetType, normalizedTargetId);

      // Resolve commenter identity: Unified OAuth user > Legacy GitHub user > Admin > Guest
      let authorName = "";
      let authorEmail = "";
      let authorUrl = "";
      let authorAvatar = "";
      let authorProvider: OAuthProviderKey | "" = "";
      let authorProfileUrl = "";
      let githubUserId: number | null = null;
      let oauthAccountId: number | null = null;

      if (context.oauthUser) {
        authorName = (
          context.oauthUser.displayName ||
          context.oauthUser.username ||
          "访客"
        ).slice(0, 40);
        authorProfileUrl = context.oauthUser.profileUrl;
        authorUrl = input.authorUrl || context.oauthUser.profileUrl;
        authorAvatar = context.oauthUser.avatar;
        authorProvider = context.oauthUser.provider;
        const accountRow =
          context.oauthUser.id > 0
            ? db
                .select({ id: oauthAccount.id, email: oauthAccount.email })
                .from(oauthAccount)
                .where(
                  and(
                    eq(oauthAccount.id, context.oauthUser.id),
                    eq(oauthAccount.provider, context.oauthUser.provider),
                    eq(
                      oauthAccount.providerUserId,
                      context.oauthUser.providerUserId,
                    ),
                  ),
                )
                .get()
            : undefined;
        if (accountRow) {
          oauthAccountId = accountRow.id;
          authorEmail = accountRow.email || input.authorEmail;
        } else {
          authorEmail = input.authorEmail;
        }
      } else if (context.githubUser) {
        authorName = (
          context.githubUser.name ||
          context.githubUser.login
        ).slice(0, 40);
        authorUrl = context.githubUser.profileUrl;
        authorAvatar = context.githubUser.avatar;
        authorProvider = "github";
        authorProfileUrl = context.githubUser.profileUrl;
        githubUserId = context.githubUser.id;
      } else if (context.isAdmin) {
        authorName = (
          input.authorName.trim() ||
          context.adminName?.trim() ||
          "博主"
        ).slice(0, 40);
        authorEmail = input.authorEmail;
        authorUrl = input.authorUrl;
      } else {
        if (context.requireOAuthAuth) {
          throw errors.unauthorized("请先使用第三方账号登录后再发表评论");
        }
        if (context.requireGithubAuth) {
          throw errors.unauthorized("请先使用 GitHub 登录后再发表评论");
        }
        authorName = input.authorName.trim();
        if (!authorName) {
          throw errors.validation("请填写昵称");
        }
        authorEmail = input.authorEmail;
        authorUrl = input.authorUrl;
      }

      // Honeypot filled by bot -> silently mark as spam
      const isBotHoneypot = Boolean(input.honeypot?.trim());

      let parentId: number | null = null;
      if (input.parentId) {
        const parentRow = db
          .select()
          .from(comment)
          .where(eq(comment.id, input.parentId))
          .get();
        if (
          !parentRow ||
          parentRow.targetType !== input.targetType ||
          parentRow.targetId !== normalizedTargetId
        ) {
          throw errors.badRequest("被回复的评论不存在");
        }
        // Keep thread nesting flat at 2 levels by attaching reply-to-reply to its root
        parentId = parentRow.parentId ?? parentRow.id;
      }

      const settings = this.getModerationSettings();
      const status: CommentStatus = isBotHoneypot
        ? "spam"
        : context.isAdmin
          ? "approved"
          : settings.requireApproval
            ? "pending"
            : "approved";

      const now = new Date();
      const created = db
        .insert(comment)
        .values({
          targetType: input.targetType,
          targetId: normalizedTargetId,
          parentId,
          githubUserId,
          oauthAccountId,
          authorProvider,
          authorProfileUrl,
          authorName,
          authorEmail,
          authorUrl,
          authorAvatar,
          avatarHash: hashEmail(authorEmail),
          content: input.content,
          status,
          isAdmin: Boolean(context.isAdmin),
          visitorKey: context.visitorKey,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("提交评论失败");

      if (input.targetType === "memo" && status === "approved") {
        syncMemoCommentCount(normalizedTargetId);
      }

      return {
        status,
        comment: {
          id: created.id,
          targetType: created.targetType,
          targetId: created.targetId,
          parentId: created.parentId ?? null,
          authorName: created.authorName,
          authorUrl: created.authorUrl,
          authorAvatar: created.authorAvatar,
          authorProvider: normalizeProvider(created.authorProvider),
          authorProfileUrl: created.authorProfileUrl,
          avatarHash: created.avatarHash,
          content: created.content,
          isAdmin: created.isAdmin,
          createdAt: created.createdAt.toISOString(),
          replies: [],
        },
      };
    },

    listAdmin(params: {
      status?: CommentStatus;
      targetType?: CommentTargetType;
      limit?: number;
    } = {}): AdminCommentListResult {
      const limit = Math.min(200, Math.max(1, params.limit ?? 100));
      const conditions = [];
      if (params.status) conditions.push(eq(comment.status, params.status));
      if (params.targetType) {
        conditions.push(eq(comment.targetType, params.targetType));
      }

      const rows = (
        conditions.length > 0
          ? db
              .select()
              .from(comment)
              .where(and(...conditions))
          : db.select().from(comment)
      )
        .orderBy(desc(comment.createdAt), desc(comment.id))
        .limit(limit)
        .all();

      const pendingRow = db
        .select({ total: count() })
        .from(comment)
        .where(eq(comment.status, "pending"))
        .get();

      // Batch resolve target titles/links for admin clarity
      const postIds = [
        ...new Set(
          rows.filter((r) => r.targetType === "post").map((r) => r.targetId),
        ),
      ];
      const memoIds = [
        ...new Set(
          rows.filter((r) => r.targetType === "memo").map((r) => r.targetId),
        ),
      ];
      const photoIds = [
        ...new Set(
          rows.filter((r) => r.targetType === "photo").map((r) => r.targetId),
        ),
      ];

      const postMap = new Map(
        postIds.length > 0
          ? db
              .select({
                id: post.id,
                title: post.title,
                slug: post.slug,
                kind: post.kind,
              })
              .from(post)
              .where(inArray(post.id, postIds))
              .all()
              .map((p) => [p.id, p])
          : [],
      );

      const memoMap = new Map(
        memoIds.length > 0
          ? db
              .select({ id: memo.id, content: memo.content })
              .from(memo)
              .where(inArray(memo.id, memoIds))
              .all()
              .map((m) => [m.id, m])
          : [],
      );

      const photoMap = new Map(
        photoIds.length > 0
          ? db
              .select({
                id: photo.id,
                title: photo.title,
                albumSlug: album.slug,
              })
              .from(photo)
              .innerJoin(album, eq(photo.albumId, album.id))
              .where(inArray(photo.id, photoIds))
              .all()
              .map((ph) => [ph.id, ph])
          : [],
      );

      const items: AdminCommentDto[] = rows.map((row) => {
        let targetLabel = "留言板";
        let targetHref = "/guestbook";
        if (row.targetType === "post") {
          const p = postMap.get(row.targetId);
          targetLabel = p ? p.title : `文章 #${row.targetId}`;
          targetHref = p
            ? `${p.kind === "note" ? "/notes/" : "/posts/"}${encodeURIComponent(p.slug)}`
            : "/posts";
        } else if (row.targetType === "memo") {
          const m = memoMap.get(row.targetId);
          targetLabel = m
            ? `碎碎念：${m.content.slice(0, 28)}${m.content.length > 28 ? "…" : ""}`
            : `碎碎念 #${row.targetId}`;
          targetHref = `/memos#memo-${row.targetId}`;
        } else if (row.targetType === "photo") {
          const ph = photoMap.get(row.targetId);
          targetLabel = ph
            ? `照片：${ph.title || `#${ph.id}`}`
            : `照片 #${row.targetId}`;
          targetHref = ph
            ? `/photos?album=${encodeURIComponent(ph.albumSlug)}`
            : "/photos";
        }

        return {
          id: row.id,
          targetType: row.targetType,
          targetId: row.targetId,
          targetLabel,
          targetHref,
          parentId: row.parentId ?? null,
          authorName: row.authorName,
          authorEmail: row.authorEmail,
          authorUrl: row.authorUrl,
          authorProvider: normalizeProvider(row.authorProvider),
          authorProfileUrl: row.authorProfileUrl,
          content: row.content,
          status: row.status,
          isAdmin: row.isAdmin,
          createdAt: row.createdAt.toISOString(),
        };
      });

      return {
        items,
        total: items.length,
        pendingCount: pendingRow?.total ?? 0,
        settings: this.getModerationSettings(),
      };
    },

    updateStatus(id: number, status: CommentStatus): void {
      const existing = db
        .select()
        .from(comment)
        .where(eq(comment.id, id))
        .get();
      if (!existing) throw errors.notFound("评论不存在");

      db.update(comment)
        .set({ status, updatedAt: new Date() })
        .where(eq(comment.id, id))
        .run();

      if (existing.targetType === "memo") {
        syncMemoCommentCount(existing.targetId);
      }
    },

    replyAsAdmin(
      parentId: number,
      content: string,
      adminName: string,
    ): PublicCommentDto {
      const parentRow = db
        .select()
        .from(comment)
        .where(eq(comment.id, parentId))
        .get();
      if (!parentRow) throw errors.notFound("被回复的评论不存在");

      // Also approve parent if replying to a pending comment
      if (parentRow.status === "pending") {
        db.update(comment)
          .set({ status: "approved", updatedAt: new Date() })
          .where(eq(comment.id, parentRow.id))
          .run();
      }

      const rootParentId = parentRow.parentId ?? parentRow.id;
      const now = new Date();
      const created = db
        .insert(comment)
        .values({
          targetType: parentRow.targetType,
          targetId: parentRow.targetId,
          parentId: rootParentId,
          authorName: adminName.trim() || "博主",
          authorEmail: "",
          authorUrl: "",
          avatarHash: "",
          content: content.trim(),
          status: "approved",
          isAdmin: true,
          visitorKey: "admin",
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (!created) throw errors.internal("回复失败");

      if (parentRow.targetType === "memo") {
        syncMemoCommentCount(parentRow.targetId);
      }

      return {
        id: created.id,
        targetType: created.targetType,
        targetId: created.targetId,
        parentId: created.parentId ?? null,
        authorName: created.authorName,
        authorUrl: created.authorUrl,
        authorAvatar: created.authorAvatar,
        authorProvider: "",
        authorProfileUrl: "",
        avatarHash: created.avatarHash,
        content: created.content,
        isAdmin: created.isAdmin,
        createdAt: created.createdAt.toISOString(),
        replies: [],
      };
    },

    delete(id: number): void {
      const existing = db
        .select()
        .from(comment)
        .where(eq(comment.id, id))
        .get();
      if (!existing) throw errors.notFound("评论不存在");

      db.delete(comment).where(eq(comment.id, id)).run();

      if (existing.targetType === "memo") {
        syncMemoCommentCount(existing.targetId);
      }
    },
  };
}
