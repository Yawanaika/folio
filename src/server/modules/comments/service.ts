import "server-only";
import crypto from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import {
  hasContentAccess,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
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
  type ContentVisibility,
  type OAuthProviderKey,
} from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";
import { createSiteMediaRewriter } from "@/server/modules/media/blur";
import type { OAuthPublicUser } from "@/server/modules/oauth/contracts";
import { createSettingsService } from "@/server/modules/settings/service";
import {
  batchCommentActionInput,
  commentModerationSettingsSchema,
  type AdminCommentDto,
  type AdminCommentListResult,
  type BatchCommentActionInput,
  type BatchCommentResult,
  type CommentListResult,
  type CommentModerationSettings,
  type CommentParentSummary,
  type CommentTargetDetail,
  type CommentWebhookPayload,
  type CreateCommentInput,
  type PublicCommentDto,
} from "./contracts";

const COMMENT_SETTINGS_KEY = "private.comment.moderation";
const LEGACY_COMMENT_SETTINGS_KEY = "comment.moderation";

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

function truncateExcerpt(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen)}…`;
}

export function createCommentsService(db: AppDatabase) {
  function resolveOwnerProfile(): {
    name: string;
    avatar: string;
    hasExplicitSiteAuthor: boolean;
  } {
    return getDbCache(db).getOrCompute(
      ["settings", "media"],
      "comments:ownerProfile",
      () => {
        const publicSettings = createSettingsService(db).getPublic();
        const explicitAuthorRow = db
          .select({ valueJson: siteSetting.valueJson })
          .from(siteSetting)
          .where(eq(siteSetting.key, "site.author"))
          .get();
        const hasExplicitSiteAuthor =
          typeof explicitAuthorRow?.valueJson === "string" &&
          explicitAuthorRow.valueJson.trim().length > 0;
        return {
          name: publicSettings.author.trim(),
          avatar: publicSettings.hero.avatar.trim(),
          hasExplicitSiteAuthor,
        };
      },
    );
  }

  function isTargetPublic(
    targetType: CommentTargetType,
    targetId: number,
  ): boolean {
    if (targetType === "guestbook") {
      return true;
    }
    if (targetId <= 0) {
      return false;
    }
    if (targetType === "post") {
      const found = db
        .select({ id: post.id })
        .from(post)
        .where(and(eq(post.id, targetId), eq(post.status, "published")))
        .get();
      return Boolean(found);
    }
    if (targetType === "memo") {
      const found = db
        .select({ id: memo.id })
        .from(memo)
        .where(and(eq(memo.id, targetId), eq(memo.isPublic, true)))
        .get();
      return Boolean(found);
    }
    if (targetType === "photo") {
      const found = db
        .select({ id: photo.id })
        .from(photo)
        .innerJoin(album, eq(photo.albumId, album.id))
        .where(and(eq(photo.id, targetId), eq(album.isPublic, true)))
        .get();
      return Boolean(found);
    }
    return false;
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

  function getTargetAccessMeta(
    targetType: CommentTargetType,
    targetId: number,
  ): {
    exists: boolean;
    visibility: ContentVisibility;
    accessPasswordHash: string;
    accessTargetId?: number;
  } {
    if (targetType === "guestbook") {
      return { exists: true, visibility: "public", accessPasswordHash: "" };
    }
    if (targetId <= 0) {
      return { exists: false, visibility: "public", accessPasswordHash: "" };
    }
    if (targetType === "post") {
      const found = db
        .select({
          id: post.id,
          visibility: post.visibility,
          accessPasswordHash: post.accessPasswordHash,
        })
        .from(post)
        .where(and(eq(post.id, targetId), eq(post.status, "published")))
        .get();
      if (!found) {
        return { exists: false, visibility: "public", accessPasswordHash: "" };
      }
      return {
        exists: true,
        visibility: found.visibility,
        accessPasswordHash: found.accessPasswordHash,
      };
    }
    if (targetType === "memo") {
      const found = db
        .select({
          id: memo.id,
          visibility: memo.visibility,
          accessPasswordHash: memo.accessPasswordHash,
        })
        .from(memo)
        .where(and(eq(memo.id, targetId), eq(memo.isPublic, true)))
        .get();
      if (!found) {
        return { exists: false, visibility: "public", accessPasswordHash: "" };
      }
      return {
        exists: true,
        visibility: found.visibility,
        accessPasswordHash: found.accessPasswordHash,
      };
    }
    if (targetType === "photo") {
      const found = db
        .select({
          id: photo.id,
          albumId: album.id,
          visibility: album.visibility,
          accessPasswordHash: album.accessPasswordHash,
        })
        .from(photo)
        .innerJoin(album, eq(photo.albumId, album.id))
        .where(and(eq(photo.id, targetId), eq(album.isPublic, true)))
        .get();
      if (!found) {
        return { exists: false, visibility: "public" as const, accessPasswordHash: "" };
      }
      return {
        exists: true,
        visibility: found.visibility,
        accessPasswordHash: found.accessPasswordHash,
        accessTargetId: found.albumId,
      };
    }
    return { exists: false, visibility: "public", accessPasswordHash: "" };
  }

  return {
    getTargetAccessMeta,

    getModerationSettings(): CommentModerationSettings {
      const row =
        db
          .select()
          .from(siteSetting)
          .where(eq(siteSetting.key, COMMENT_SETTINGS_KEY))
          .get() ??
        db
          .select()
          .from(siteSetting)
          .where(eq(siteSetting.key, LEGACY_COMMENT_SETTINGS_KEY))
          .get();
      if (!row) return commentModerationSettingsSchema.parse({});
      const parsed = commentModerationSettingsSchema.safeParse(row.valueJson);
      return parsed.success
        ? parsed.data
        : commentModerationSettingsSchema.parse({});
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
      db.transaction(
        (tx) => {
          tx.insert(siteSetting)
            .values({
              key: COMMENT_SETTINGS_KEY,
              valueJson: parsed,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: siteSetting.key,
              set: { valueJson: parsed, updatedAt: now },
            })
            .run();
          tx.delete(siteSetting)
            .where(eq(siteSetting.key, LEGACY_COMMENT_SETTINGS_KEY))
            .run();
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["comments"]);
      return parsed;
    },

    listPublic(
      targetType: CommentTargetType,
      targetId = 0,
    ): CommentListResult {
      const normalizedTargetId = targetType === "guestbook" ? 0 : targetId;
      const cacheKey = `comments:public:${targetType}:${normalizedTargetId}`;

      return getDbCache(db).getOrCompute(
        ["comments", "settings", "media", "posts", "memos", "albums"],
        cacheKey,
        () => {
          if (!isTargetPublic(targetType, normalizedTargetId)) {
            return { items: [], total: 0 };
          }

          const owner = resolveOwnerProfile();
          const rewriteMedia = createSiteMediaRewriter(db).rewrite;

          const toPublicDto = (
            row: typeof comment.$inferSelect,
          ): PublicCommentDto => {
            const provider = normalizeProvider(row.authorProvider);
            const isPureAdmin = row.isAdmin && !provider;
            const resolvedName =
              isPureAdmin && owner.hasExplicitSiteAuthor && owner.name
                ? owner.name
                : row.authorName;
            const resolvedAvatar = isPureAdmin
              ? owner.avatar ||
                (row.authorAvatar ? rewriteMedia(row.authorAvatar) : "")
              : row.authorAvatar
                ? rewriteMedia(row.authorAvatar)
                : "";

            return {
              id: row.id,
              targetType: row.targetType,
              targetId: row.targetId,
              parentId: row.parentId ?? null,
              authorName: resolvedName,
              authorUrl: row.authorUrl,
              authorAvatar: resolvedAvatar,
              authorProvider: provider,
              authorProfileUrl: row.authorProfileUrl,
              avatarHash: row.avatarHash,
              content: row.content,
              isAdmin: row.isAdmin,
              createdAt: row.createdAt.toISOString(),
              replies: [],
            };
          };

          // Guestbook displays newest top-level greetings first: query newest 500
          // roots directly so entries beyond #500 are never silently truncated.
          if (targetType === "guestbook") {
            const rootRows = db
              .select()
              .from(comment)
              .where(
                and(
                  eq(comment.targetType, "guestbook"),
                  eq(comment.targetId, 0),
                  eq(comment.status, "approved"),
                  isNull(comment.parentId),
                ),
              )
              .orderBy(desc(comment.createdAt), desc(comment.id))
              .limit(500)
              .all();

            const roots: PublicCommentDto[] = [];
            const rootById = new Map<number, PublicCommentDto>();
            for (const row of rootRows) {
              const dto = toPublicDto(row);
              roots.push(dto);
              rootById.set(dto.id, dto);
            }

            let visibleCount = roots.length;
            const rootIds = roots.map((r) => r.id);
            for (let i = 0; i < rootIds.length; i += 500) {
              const replyRows = db
                .select()
                .from(comment)
                .where(
                  and(
                    eq(comment.targetType, "guestbook"),
                    eq(comment.targetId, 0),
                    eq(comment.status, "approved"),
                    inArray(comment.parentId, rootIds.slice(i, i + 500)),
                  ),
                )
                .orderBy(asc(comment.createdAt), asc(comment.id))
                .all();
              for (const replyRow of replyRows) {
                const parentDto = replyRow.parentId
                  ? rootById.get(replyRow.parentId)
                  : undefined;
                if (parentDto) {
                  parentDto.replies.push(toPublicDto(replyRow));
                  visibleCount += 1;
                }
              }
            }

            return {
              items: roots,
              total: visibleCount,
            };
          }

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
            .limit(500)
            .all();

          const byId = new Map<number, PublicCommentDto>();
          const roots: PublicCommentDto[] = [];
          for (const row of rows) {
            byId.set(row.id, toPublicDto(row));
          }

          let visibleCount = 0;
          for (const dto of byId.values()) {
            if (dto.parentId) {
              const parentDto = byId.get(dto.parentId);
              if (parentDto) {
                parentDto.replies.push(dto);
                visibleCount += 1;
              }
              // Skip orphaned replies whose parent is pending/spam/deleted.
            } else {
              roots.push(dto);
              visibleCount += 1;
            }
          }

          return {
            items: roots,
            total: visibleCount,
          };
        },
      );
    },

    createPublic(
      input: CreateCommentInput,
      context: {
        visitorKey: string;
        isAdmin?: boolean;
        adminName?: string;
        oauthUser?: OAuthPublicUser | null;
        requireOAuthAuth?: boolean;
        contentAccess?: ContentAccessContext;
      },
    ): { comment: PublicCommentDto; status: CommentStatus } {
      const normalizedTargetId =
        input.targetType === "guestbook" ? 0 : input.targetId;
      assertTargetExists(input.targetType, normalizedTargetId);

      if (
        input.targetType === "post" ||
        input.targetType === "memo" ||
        input.targetType === "photo"
      ) {
        const accessMeta = getTargetAccessMeta(
          input.targetType,
          normalizedTargetId,
        );
        if (accessMeta.exists && accessMeta.visibility !== "public") {
          const accessCtx: ContentAccessContext = context.contentAccess ?? {
            isAdmin: Boolean(context.isAdmin),
            isVisitorAuthenticated: Boolean(context.oauthUser),
            unlockGrants: new Set<string>(),
          };
          const unlockType =
            input.targetType === "photo" ? "album" : input.targetType;
          const unlockId =
            input.targetType === "photo"
              ? (accessMeta.accessTargetId ?? normalizedTargetId)
              : normalizedTargetId;
          const allowed = hasContentAccess({
            targetType: unlockType,
            id: unlockId,
            visibility: accessMeta.visibility,
            accessPasswordHash: accessMeta.accessPasswordHash,
            context: accessCtx,
          });
          if (!allowed) {
            throw errors.forbidden("请先解锁内容后再发表评论");
          }
        }
      }

      // Resolve commenter identity: Unified OAuth user > Admin > Guest
      let authorName = "";
      let authorEmail = "";
      let authorUrl = "";
      let authorAvatar = "";
      let authorProvider: OAuthProviderKey | "" = "";
      let authorProfileUrl = "";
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
      } else if (context.isAdmin) {
        const owner = resolveOwnerProfile();
        authorName = (
          input.authorName.trim() ||
          (owner.hasExplicitSiteAuthor ? owner.name : "") ||
          context.adminName?.trim() ||
          owner.name ||
          "博主"
        ).slice(0, 40);
        authorAvatar = owner.avatar;
        authorEmail = input.authorEmail;
        authorUrl = input.authorUrl;
      } else {
        if (context.requireOAuthAuth) {
          throw errors.unauthorized("请先使用第三方账号登录后再发表评论");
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
          parentRow.targetId !== normalizedTargetId ||
          (!context.isAdmin && parentRow.status !== "approved")
        ) {
          throw errors.badRequest("被回复的评论不存在");
        }
        // Keep thread nesting flat at 2 levels by attaching reply-to-reply to its root
        parentId = parentRow.parentId ?? parentRow.id;
      }

      const settings = this.getModerationSettings();
      const lowerContent = `${authorName}\n${input.content}`.toLowerCase();
      const hitBlockedKeyword =
        !context.isAdmin &&
        settings.blockedKeywords.some((kw) => {
          const clean = kw.trim().toLowerCase();
          return clean.length > 0 && lowerContent.includes(clean);
        });
      const linkMatches = input.content.match(/https?:\/\/\S+/gi) ?? [];
      const exceededLinks =
        !context.isAdmin &&
        settings.maxLinks > 0 &&
        linkMatches.length > settings.maxLinks;

      const status: CommentStatus = isBotHoneypot || hitBlockedKeyword
        ? "spam"
        : context.isAdmin
          ? "approved"
          : settings.requireApproval || exceededLinks
            ? "pending"
            : "approved";

      const now = new Date();
      const created = db.transaction(
        (tx) => {
          const row = tx
            .insert(comment)
            .values({
              targetType: input.targetType,
              targetId: normalizedTargetId,
              parentId,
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
          if (!row) throw errors.internal("提交评论失败");

          if (input.targetType === "memo" && status === "approved") {
            const totalRow = tx
              .select({ total: count() })
              .from(comment)
              .where(
                and(
                  eq(comment.targetType, "memo"),
                  eq(comment.targetId, normalizedTargetId),
                  eq(comment.status, "approved"),
                ),
              )
              .get();
            tx.update(memo)
              .set({ commentCount: totalRow?.total ?? 0 })
              .where(eq(memo.id, normalizedTargetId))
              .run();
          }

          return row;
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(
        db,
        input.targetType === "memo" ? ["comments", "memos"] : ["comments"],
      );
      const rewriteMedia = createSiteMediaRewriter(db).rewrite;

      return {
        status,
        comment: {
          id: created.id,
          targetType: created.targetType,
          targetId: created.targetId,
          parentId: created.parentId ?? null,
          authorName: created.authorName,
          authorUrl: created.authorUrl,
          authorAvatar: created.authorAvatar
            ? rewriteMedia(created.authorAvatar)
            : "",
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
      afterId?: number;
      excludeAdmin?: boolean;
      excludeSpam?: boolean;
      limit?: number;
    } = {}): AdminCommentListResult {
      const limit = Math.min(200, Math.max(1, params.limit ?? 100));
      const conditions = [];
      if (params.status) conditions.push(eq(comment.status, params.status));
      if (params.targetType) {
        conditions.push(eq(comment.targetType, params.targetType));
      }
      if (params.afterId !== undefined && params.afterId >= 0) {
        conditions.push(gt(comment.id, params.afterId));
      }
      if (params.excludeAdmin) {
        conditions.push(eq(comment.isAdmin, false));
      }
      if (params.excludeSpam) {
        conditions.push(ne(comment.status, "spam"));
      }

      const ordered =
        params.afterId !== undefined
          ? [asc(comment.id)]
          : [desc(comment.createdAt), desc(comment.id)];

      const rows = (
        conditions.length > 0
          ? db
              .select()
              .from(comment)
              .where(and(...conditions))
          : db.select().from(comment)
      )
        .orderBy(...ordered)
        .limit(limit)
        .all();

      const totalRow = (
        conditions.length > 0
          ? db
              .select({ total: count() })
              .from(comment)
              .where(and(...conditions))
          : db.select({ total: count() }).from(comment)
      ).get();

      const pendingRow = db
        .select({ total: count() })
        .from(comment)
        .where(eq(comment.status, "pending"))
        .get();

      const rewriteMedia = createPublicMediaRewriter(db);

      // Batch resolve target titles/links and parent summaries for admin & bot clarity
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
      const parentIds = [
        ...new Set(
          rows
            .map((r) => r.parentId)
            .filter((id): id is number => typeof id === "number" && id > 0),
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
                url: photo.url,
                albumTitle: album.title,
                albumSlug: album.slug,
              })
              .from(photo)
              .innerJoin(album, eq(photo.albumId, album.id))
              .where(inArray(photo.id, photoIds))
              .all()
              .map((ph) => [ph.id, ph])
          : [],
      );

      const parentMap = new Map<number, CommentParentSummary>(
        parentIds.length > 0
          ? db
              .select({
                id: comment.id,
                authorName: comment.authorName,
                content: comment.content,
              })
              .from(comment)
              .where(inArray(comment.id, parentIds))
              .all()
              .map((p) => [
                p.id,
                {
                  id: p.id,
                  authorName: p.authorName,
                  excerpt: truncateExcerpt(p.content, 80),
                },
              ])
          : [],
      );

      const owner = resolveOwnerProfile();
      const items: AdminCommentDto[] = rows.map((row) => {
        let targetDetail: CommentTargetDetail = {
          type: "guestbook",
          id: 0,
          label: "留言板",
          title: "留言板",
          excerpt: "",
          postKind: "",
          albumTitle: "",
          albumSlug: "",
          href: `/guestbook#comment-${row.id}`,
          thumbnailUrl: "",
        };
        let targetLabel = "留言板";
        let targetHref = "/guestbook";

        if (row.targetType === "post") {
          const p = postMap.get(row.targetId);
          const prefix = p?.kind === "note" ? "笔记" : "文章";
          targetLabel = p ? p.title : `文章 #${row.targetId}`;
          targetHref = p
            ? `${p.kind === "note" ? "/notes/" : "/posts/"}${encodeURIComponent(p.slug)}`
            : "/posts";
          targetDetail = {
            type: "post",
            id: row.targetId,
            label: p ? `${prefix}《${p.title}》` : `文章 #${row.targetId}`,
            title: p ? p.title : `文章 #${row.targetId}`,
            excerpt: "",
            postKind: p?.kind ?? "",
            albumTitle: "",
            albumSlug: "",
            href: p ? `${targetHref}#comment-${row.id}` : "/posts",
            thumbnailUrl: "",
          };
        } else if (row.targetType === "memo") {
          const m = memoMap.get(row.targetId);
          const shortSnippet = m ? truncateExcerpt(m.content, 28) : "";
          const webhookSnippet = m ? truncateExcerpt(m.content, 40) : "";
          targetLabel = m
            ? `碎碎念：${shortSnippet}`
            : `碎碎念 #${row.targetId}`;
          targetHref = `/memos#memo-${row.targetId}`;
          targetDetail = {
            type: "memo",
            id: row.targetId,
            label: m
              ? `动态 #${row.targetId}：「${webhookSnippet}」`
              : `动态 #${row.targetId}`,
            title: `动态 #${row.targetId}`,
            excerpt: m ? truncateExcerpt(m.content, 80) : "",
            postKind: "",
            albumTitle: "",
            albumSlug: "",
            href: targetHref,
            thumbnailUrl: "",
          };
        } else if (row.targetType === "photo") {
          const ph = photoMap.get(row.targetId);
          const photoName = ph ? ph.title || `#${ph.id}` : `#${row.targetId}`;
          targetLabel = ph ? `照片：${photoName}` : `照片 #${row.targetId}`;
          targetHref = ph
            ? `/photos?album=${encodeURIComponent(ph.albumSlug)}`
            : "/photos";
          targetDetail = {
            type: "photo",
            id: row.targetId,
            label: ph
              ? `相册《${ph.albumTitle}》· 照片「${photoName}」`
              : `照片 #${row.targetId}`,
            title: photoName,
            excerpt: "",
            postKind: "",
            albumTitle: ph?.albumTitle ?? "",
            albumSlug: ph?.albumSlug ?? "",
            href: targetHref,
            thumbnailUrl: ph?.url ? rewriteMedia(ph.url) : "",
          };
        }

        const parent =
          row.parentId && parentMap.has(row.parentId)
            ? parentMap.get(row.parentId)!
            : null;

        const provider = normalizeProvider(row.authorProvider);
        const resolvedAuthorName =
          row.isAdmin && !provider && owner.hasExplicitSiteAuthor && owner.name
            ? owner.name
            : row.authorName;

        return {
          id: row.id,
          targetType: row.targetType,
          targetId: row.targetId,
          targetLabel,
          targetHref,
          targetDetail,
          parent,
          parentId: row.parentId ?? null,
          authorName: resolvedAuthorName,
          authorEmail: row.authorEmail,
          authorUrl: row.authorUrl,
          authorProvider: provider,
          authorProfileUrl: row.authorProfileUrl,
          content: row.content,
          status: row.status,
          isAdmin: row.isAdmin,
          createdAt: row.createdAt.toISOString(),
        };
      });

      return {
        items,
        total: totalRow?.total ?? items.length,
        pendingCount: pendingRow?.total ?? 0,
        settings: this.getModerationSettings(),
      };
    },

    buildNotificationPayload(
      commentId: number,
      siteUrl: string,
      options: { allowAdmin?: boolean } = {},
    ): CommentWebhookPayload | null {
      const row = db
        .select()
        .from(comment)
        .where(eq(comment.id, commentId))
        .get();
      if (!row || row.status === "spam" || (row.isAdmin && !options.allowAdmin)) {
        return null;
      }

      const rewriteMedia = createPublicMediaRewriter(db);
      const baseSiteUrl = siteUrl.replace(/\/+$/, "");

      let target: CommentTargetDetail = {
        type: "guestbook",
        id: 0,
        label: "留言板",
        title: "留言板",
        excerpt: "",
        postKind: "",
        albumTitle: "",
        albumSlug: "",
        href: `/guestbook#comment-${row.id}`,
        thumbnailUrl: "",
      };

      if (row.targetType === "post") {
        const p = db
          .select({
            id: post.id,
            title: post.title,
            slug: post.slug,
            kind: post.kind,
          })
          .from(post)
          .where(eq(post.id, row.targetId))
          .get();
        const prefix = p?.kind === "note" ? "笔记" : "文章";
        const pathPrefix = p?.kind === "note" ? "/notes/" : "/posts/";
        target = {
          type: "post",
          id: row.targetId,
          label: p ? `${prefix}《${p.title}》` : `文章 #${row.targetId}`,
          title: p ? p.title : `文章 #${row.targetId}`,
          excerpt: "",
          postKind: p?.kind ?? "",
          albumTitle: "",
          albumSlug: "",
          href: p
            ? `${pathPrefix}${encodeURIComponent(p.slug)}#comment-${row.id}`
            : "/posts",
          thumbnailUrl: "",
        };
      } else if (row.targetType === "memo") {
        const m = db
          .select({ id: memo.id, content: memo.content })
          .from(memo)
          .where(eq(memo.id, row.targetId))
          .get();
        target = {
          type: "memo",
          id: row.targetId,
          label: m
            ? `动态 #${row.targetId}：「${truncateExcerpt(m.content, 40)}」`
            : `动态 #${row.targetId}`,
          title: `动态 #${row.targetId}`,
          excerpt: m ? truncateExcerpt(m.content, 80) : "",
          postKind: "",
          albumTitle: "",
          albumSlug: "",
          href: `/memos#memo-${row.targetId}`,
          thumbnailUrl: "",
        };
      } else if (row.targetType === "photo") {
        const ph = db
          .select({
            id: photo.id,
            title: photo.title,
            url: photo.url,
            albumTitle: album.title,
            albumSlug: album.slug,
          })
          .from(photo)
          .innerJoin(album, eq(photo.albumId, album.id))
          .where(eq(photo.id, row.targetId))
          .get();
        const photoName = ph ? ph.title || `#${ph.id}` : `#${row.targetId}`;
        target = {
          type: "photo",
          id: row.targetId,
          label: ph
            ? `相册《${ph.albumTitle}》· 照片「${photoName}」`
            : `照片 #${row.targetId}`,
          title: photoName,
          excerpt: "",
          postKind: "",
          albumTitle: ph?.albumTitle ?? "",
          albumSlug: ph?.albumSlug ?? "",
          href: ph
            ? `/photos?album=${encodeURIComponent(ph.albumSlug)}`
            : "/photos",
          thumbnailUrl: ph?.url ? rewriteMedia(ph.url) : "",
        };
      }

      let parent: CommentParentSummary | null = null;
      if (row.parentId) {
        const parentRow = db
          .select({
            id: comment.id,
            authorName: comment.authorName,
            content: comment.content,
          })
          .from(comment)
          .where(eq(comment.id, row.parentId))
          .get();
        if (parentRow) {
          parent = {
            id: parentRow.id,
            authorName: parentRow.authorName,
            excerpt: truncateExcerpt(parentRow.content, 80),
          };
        }
      }

      const fullUrl = target.href.startsWith("http")
        ? target.href
        : `${baseSiteUrl}${target.href}`;

      return {
        event: "comment.created",
        deliveryId: crypto.randomUUID(),
        occurredAt: row.createdAt.toISOString(),
        comment: {
          id: row.id,
          status: row.status,
          content: row.content,
          createdAt: row.createdAt.toISOString(),
          author: {
            name: row.authorName,
            email: row.authorEmail,
            url: row.authorUrl,
            provider: normalizeProvider(row.authorProvider),
            profileUrl: row.authorProfileUrl,
            isAdmin: row.isAdmin,
          },
          target: {
            ...target,
            url: fullUrl,
          },
          parent,
        },
      };
    },

    updateStatus(id: number, status: CommentStatus): void {
      db.transaction(
        (tx) => {
          const existing = tx
            .select()
            .from(comment)
            .where(eq(comment.id, id))
            .get();
          if (!existing) throw errors.notFound("评论不存在");

          tx.update(comment)
            .set({ status, updatedAt: new Date() })
            .where(eq(comment.id, id))
            .run();

          if (existing.targetType === "memo") {
            const totalRow = tx
              .select({ total: count() })
              .from(comment)
              .where(
                and(
                  eq(comment.targetType, "memo"),
                  eq(comment.targetId, existing.targetId),
                  eq(comment.status, "approved"),
                ),
              )
              .get();
            tx.update(memo)
              .set({ commentCount: totalRow?.total ?? 0 })
              .where(eq(memo.id, existing.targetId))
              .run();
          }
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["comments", "memos"]);
    },

    replyAsAdmin(
      parentId: number,
      content: string,
      adminName?: string,
    ): PublicCommentDto {
      const owner = resolveOwnerProfile();
      const resolvedAuthorName = (
        (owner.hasExplicitSiteAuthor ? owner.name : "") ||
        adminName?.trim() ||
        owner.name ||
        "博主"
      ).slice(0, 40);
      const resolvedAuthorAvatar = owner.avatar;

      const created = db.transaction(
        (tx) => {
          const parentRow = tx
            .select()
            .from(comment)
            .where(eq(comment.id, parentId))
            .get();
          if (!parentRow) throw errors.notFound("被回复的评论不存在");

          const rootParentId = parentRow.parentId ?? parentRow.id;
          const now = new Date();

          // Ensure both the replied comment and its root parent are approved so
          // the admin reply is never orphaned/hidden in public views.
          const idsToApprove =
            rootParentId !== parentRow.id
              ? [parentRow.id, rootParentId]
              : [parentRow.id];
          tx.update(comment)
            .set({ status: "approved", updatedAt: now })
            .where(
              and(
                inArray(comment.id, idsToApprove),
                ne(comment.status, "approved"),
              ),
            )
            .run();

          const row = tx
            .insert(comment)
            .values({
              targetType: parentRow.targetType,
              targetId: parentRow.targetId,
              parentId: rootParentId,
              authorName: resolvedAuthorName,
              authorEmail: "",
              authorUrl: "",
              authorAvatar: resolvedAuthorAvatar,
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
          if (!row) throw errors.internal("回复失败");

          if (parentRow.targetType === "memo") {
            const totalRow = tx
              .select({ total: count() })
              .from(comment)
              .where(
                and(
                  eq(comment.targetType, "memo"),
                  eq(comment.targetId, parentRow.targetId),
                  eq(comment.status, "approved"),
                ),
              )
              .get();
            tx.update(memo)
              .set({ commentCount: totalRow?.total ?? 0 })
              .where(eq(memo.id, parentRow.targetId))
              .run();
          }
          return row;
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(db, ["comments", "memos"]);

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
      db.transaction(
        (tx) => {
          const existing = tx
            .select()
            .from(comment)
            .where(eq(comment.id, id))
            .get();
          if (!existing) throw errors.notFound("评论不存在");

          tx.delete(comment).where(eq(comment.id, id)).run();

          if (existing.targetType === "memo") {
            const totalRow = tx
              .select({ total: count() })
              .from(comment)
              .where(
                and(
                  eq(comment.targetType, "memo"),
                  eq(comment.targetId, existing.targetId),
                  eq(comment.status, "approved"),
                ),
              )
              .get();
            tx.update(memo)
              .set({ commentCount: totalRow?.total ?? 0 })
              .where(eq(memo.id, existing.targetId))
              .run();
          }
        },
        { behavior: "immediate" },
      );
      invalidateDbCache(db, ["comments", "memos"]);
    },

    batchAction(rawInput: BatchCommentActionInput): BatchCommentResult {
      const input = batchCommentActionInput.parse(rawInput);

      const res = db.transaction(
        (tx) => {
          if (input.action === "purge_spam") {
            const affectedMemos = tx
              .selectDistinct({ targetId: comment.targetId })
              .from(comment)
              .where(
                and(
                  eq(comment.status, "spam"),
                  eq(comment.targetType, "memo"),
                  gt(comment.targetId, 0),
                ),
              )
              .all();
            const deleted = tx
              .delete(comment)
              .where(eq(comment.status, "spam"))
              .run();
            for (const row of affectedMemos) {
              const totalRow = tx
                .select({ total: count() })
                .from(comment)
                .where(
                  and(
                    eq(comment.targetType, "memo"),
                    eq(comment.targetId, row.targetId),
                    eq(comment.status, "approved"),
                  ),
                )
                .get();
              tx.update(memo)
                .set({ commentCount: totalRow?.total ?? 0 })
                .where(eq(memo.id, row.targetId))
                .run();
            }
            return { action: input.action, affected: deleted.changes };
          }

          const uniqueIds = [...new Set(input.ids)];
          const targets: Array<{
            id: number;
            targetType: CommentTargetType;
            targetId: number;
          }> = [];
          for (let i = 0; i < uniqueIds.length; i += 500) {
            const chunk = tx
              .select({
                id: comment.id,
                targetType: comment.targetType,
                targetId: comment.targetId,
              })
              .from(comment)
              .where(inArray(comment.id, uniqueIds.slice(i, i + 500)))
              .all();
            targets.push(...chunk);
          }

          if (targets.length === 0) {
            return { action: input.action, affected: 0 };
          }

          const targetIds = targets.map((t) => t.id);
          const memoIds = new Set(
            targets
              .filter((t) => t.targetType === "memo" && t.targetId > 0)
              .map((t) => t.targetId),
          );

          if (input.action === "delete") {
            for (let i = 0; i < targetIds.length; i += 500) {
              tx.delete(comment)
                .where(inArray(comment.id, targetIds.slice(i, i + 500)))
                .run();
            }
          } else {
            const nextStatus: CommentStatus =
              input.action === "approve" ? "approved" : input.action;
            const now = new Date();
            for (let i = 0; i < targetIds.length; i += 500) {
              tx.update(comment)
                .set({ status: nextStatus, updatedAt: now })
                .where(inArray(comment.id, targetIds.slice(i, i + 500)))
                .run();
            }
          }

          for (const memoId of memoIds) {
            const totalRow = tx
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
            tx.update(memo)
              .set({ commentCount: totalRow?.total ?? 0 })
              .where(eq(memo.id, memoId))
              .run();
          }

          return { action: input.action, affected: targets.length };
        },
        { behavior: "immediate" },
      );

      invalidateDbCache(db, ["comments", "memos"]);
      return res;
    },
  };
}
