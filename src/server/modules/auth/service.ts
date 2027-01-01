import "server-only";
import { eq, sql } from "drizzle-orm";
import { acknowledgeDbWrite } from "@/server/cache/runtime-cache";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import {
  signAdminToken,
  signTotpChallengeToken,
  verifyTotpChallengeToken,
} from "@/server/auth/session";
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyAndConsumeTotpCode,
  verifyTotpCode,
} from "@/server/auth/totp";
import type { AppDatabase } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import { sanitizeReturnTo } from "@/server/modules/oauth/contracts";
import type {
  AdminProfileDto,
  ChangePasswordInput,
  LoginInput,
  LoginResult,
  PendingTotpChallengeInfo,
  TotpSetupDto,
  TotpStatusDto,
} from "./contracts";

// Precomputed dummy scrypt hash to equalize login timing when username is not found.
const DUMMY_PASSWORD_HASH =
  "scrypt$16384$8$1$00000000000000000000000000000000$000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 15 * 60_000;

function toProfile(row: typeof user.$inferSelect): AdminProfileDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatar: row.avatar,
  };
}

function parseRecoveryHashes(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

export function createAuthService(db: AppDatabase) {
  function recordFailedAttempt(account: typeof user.$inferSelect, nowMs: number) {
    if (env.SITE_READ_ONLY) return;
    db.transaction(
      (tx) => {
        const fresh = tx
          .select({
            failedLoginCount: user.failedLoginCount,
            lockedUntil: user.lockedUntil,
          })
          .from(user)
          .where(eq(user.id, account.id))
          .get();
        if (!fresh) return;
        // If a previous lockout has already expired, start a fresh failure window at 1.
        const lockExpired =
          fresh.lockedUntil !== null && fresh.lockedUntil.getTime() <= nowMs;
        const nextCount = lockExpired ? 1 : (fresh.failedLoginCount ?? 0) + 1;
        const lockedUntil =
          nextCount >= MAX_FAILED_LOGIN_ATTEMPTS
            ? new Date(nowMs + LOGIN_LOCKOUT_MS)
            : null;
        tx.update(user)
          .set({
            failedLoginCount: nextCount,
            lockedUntil,
            updatedAt: new Date(nowMs),
          })
          .where(eq(user.id, account.id))
          .run();
      },
      { behavior: "immediate" },
    );
    acknowledgeDbWrite(db);
  }

  function clearFailedAttempts(userId: number, nowMs: number) {
    if (env.SITE_READ_ONLY) return;
    db.update(user)
      .set({
        failedLoginCount: 0,
        lockedUntil: null,
        updatedAt: new Date(nowMs),
      })
      .where(eq(user.id, userId))
      .run();
    acknowledgeDbWrite(db);
  }

  function assertNotLocked(account: typeof user.$inferSelect, nowMs: number) {
    const lockedUntilMs = account.lockedUntil?.getTime() ?? 0;
    if (lockedUntilMs > nowMs) {
      const retryAfterMs = lockedUntilMs - nowMs;
      const mins = Math.max(1, Math.ceil(retryAfterMs / 60_000));
      throw errors.rateLimited(
        `连续登录失败次数过多，账号已临时锁定，请约 ${mins} 分钟后重试`,
        retryAfterMs,
      );
    }
  }

  function verifyTotpOrRecovery(
    account: typeof user.$inferSelect,
    code: string,
    nowMs: number,
  ): boolean {
    if (!account.totpSecretEnc) return false;
    const secret = decryptTotpSecret(account.totpSecretEnc);
    if (
      verifyAndConsumeTotpCode({
        userId: account.id,
        secretBase32: secret,
        rawCode: code,
        timestampMs: nowMs,
        scopeKey: db,
      })
    ) {
      return true;
    }
    // Atomically verify & consume one-time recovery code inside an immediate tx
    // so concurrent requests cannot double-spend the same recovery code.
    const consumed = db.transaction(
      (tx) => {
        const fresh = tx
          .select({ totpRecoveryHashesJson: user.totpRecoveryHashesJson })
          .from(user)
          .where(eq(user.id, account.id))
          .get();
        if (!fresh) return false;
        const storedHashes = parseRecoveryHashes(fresh.totpRecoveryHashesJson);
        const { matched, remainingHashes } = consumeRecoveryCode(
          code,
          storedHashes,
        );
        if (!matched) return false;
        if (!env.SITE_READ_ONLY) {
          tx.update(user)
            .set({
              totpRecoveryHashesJson: JSON.stringify(remainingHashes),
              updatedAt: new Date(nowMs),
            })
            .where(eq(user.id, account.id))
            .run();
        }
        return true;
      },
      { behavior: "immediate" },
    );
    if (consumed && !env.SITE_READ_ONLY) {
      acknowledgeDbWrite(db);
    }
    return consumed;
  }

  return {
    async login(input: LoginInput, nowMs = Date.now()): Promise<LoginResult> {
      if ("challengeToken" in input) {
        const claims = await verifyTotpChallengeToken(input.challengeToken);
        if (!claims) {
          throw errors.unauthorized("两步验证会话已过期，请重新登录");
        }
        const userId = Number(claims.sub);
        const account = Number.isSafeInteger(userId)
          ? db.select().from(user).where(eq(user.id, userId)).get()
          : undefined;
        if (
          !account ||
          !account.isAdmin ||
          account.tokenVersion !== claims.ver
        ) {
          throw errors.unauthorized("两步验证会话无效，请重新登录");
        }
        assertNotLocked(account, nowMs);

        if (!account.totpEnabled || !verifyTotpOrRecovery(account, input.totpCode, nowMs)) {
          recordFailedAttempt(account, nowMs);
          throw errors.unauthorized("两步验证码或恢复码错误");
        }

        clearFailedAttempts(account.id, nowMs);
        const token = await signAdminToken({
          userId: account.id,
          username: account.username,
          tokenVersion: account.tokenVersion,
        });
        return {
          requiresTotp: false,
          user: toProfile(account),
          token,
          returnTo: sanitizeReturnTo(claims.returnTo, "/admin"),
        };
      }

      const account = db
        .select()
        .from(user)
        .where(eq(user.username, input.username))
        .get();

      if (!account || !account.isAdmin) {
        await verifyPassword(input.password, DUMMY_PASSWORD_HASH).catch(() => {});
        throw errors.unauthorized("用户名或密码错误");
      }

      assertNotLocked(account, nowMs);

      const valid = await verifyPassword(input.password, account.passwordHash);
      if (!valid) {
        recordFailedAttempt(account, nowMs);
        throw errors.unauthorized("用户名或密码错误");
      }

      if (account.totpEnabled) {
        if (!input.totpCode) {
          const challengeToken = await signTotpChallengeToken({
            userId: account.id,
            username: account.username,
            tokenVersion: account.tokenVersion,
          });
          return { requiresTotp: true, challengeToken };
        }
        if (!verifyTotpOrRecovery(account, input.totpCode, nowMs)) {
          recordFailedAttempt(account, nowMs);
          throw errors.unauthorized("两步验证码或恢复码错误");
        }
      }

      clearFailedAttempts(account.id, nowMs);
      const token = await signAdminToken({
        userId: account.id,
        username: account.username,
        tokenVersion: account.tokenVersion,
      });

      return { requiresTotp: false, user: toProfile(account), token };
    },

    getTotpStatus(userId: number): TotpStatusDto {
      const account = db
        .select({
          totpEnabled: user.totpEnabled,
          totpRecoveryHashesJson: user.totpRecoveryHashesJson,
        })
        .from(user)
        .where(eq(user.id, userId))
        .get();
      if (!account) {
        throw errors.unauthorized();
      }
      return {
        enabled: Boolean(account.totpEnabled),
        recoveryCodesRemaining: parseRecoveryHashes(
          account.totpRecoveryHashesJson,
        ).length,
      };
    },

    beginTotpSetup(userId: number, issuer = "Folio"): TotpSetupDto {
      const account = db
        .select({ id: user.id, username: user.username, isAdmin: user.isAdmin })
        .from(user)
        .where(eq(user.id, userId))
        .get();
      if (!account || !account.isAdmin) {
        throw errors.unauthorized();
      }
      const secret = generateTotpSecret();
      return {
        secret,
        otpAuthUri: buildOtpAuthUri({
          issuer,
          accountName: account.username,
          secret,
        }),
        issuer,
        accountName: account.username,
      };
    },

    async enableTotp(
      userId: number,
      input: { secret: string; code: string; currentPassword: string },
      nowMs = Date.now(),
    ): Promise<{ recoveryCodes: string[]; token: string }> {
      const account = db.select().from(user).where(eq(user.id, userId)).get();
      if (!account || !account.isAdmin) {
        throw errors.unauthorized();
      }
      const passwordOk = await verifyPassword(
        input.currentPassword,
        account.passwordHash,
      );
      if (!passwordOk) {
        throw errors.validation("当前密码不正确");
      }

      let codeOk = false;
      try {
        codeOk = verifyTotpCode(input.secret, input.code, nowMs);
      } catch {
        codeOk = false;
      }
      if (!codeOk) {
        throw errors.validation("动态验证码校验失败，请确认密钥与设备时间");
      }

      const encrypted = encryptTotpSecret(input.secret.toUpperCase().replace(/\s+/g, ""));
      const recovery = generateRecoveryCodes(8);

      const updated = db
        .update(user)
        .set({
          totpSecretEnc: encrypted,
          totpEnabled: true,
          totpRecoveryHashesJson: JSON.stringify(recovery.hashes),
          tokenVersion: sql`${user.tokenVersion} + 1`,
          updatedAt: new Date(nowMs),
        })
        .where(eq(user.id, userId))
        .returning({ tokenVersion: user.tokenVersion })
        .get();
      acknowledgeDbWrite(db);

      const nextVersion = updated?.tokenVersion ?? account.tokenVersion + 1;
      const token = await signAdminToken({
        userId: account.id,
        username: account.username,
        tokenVersion: nextVersion,
      });

      return { recoveryCodes: recovery.plain, token };
    },

    async disableTotp(
      userId: number,
      input: { currentPassword: string; code: string },
      nowMs = Date.now(),
    ): Promise<{ token: string }> {
      const account = db.select().from(user).where(eq(user.id, userId)).get();
      if (!account || !account.isAdmin) {
        throw errors.unauthorized();
      }
      const passwordOk = await verifyPassword(
        input.currentPassword,
        account.passwordHash,
      );
      if (!passwordOk) {
        throw errors.validation("当前密码不正确");
      }
      if (!account.totpEnabled) {
        throw errors.badRequest("当前未开启两步验证");
      }
      if (!verifyTotpOrRecovery(account, input.code, nowMs)) {
        throw errors.validation("两步验证码或恢复码不正确");
      }

      const updated = db
        .update(user)
        .set({
          totpSecretEnc: "",
          totpEnabled: false,
          totpRecoveryHashesJson: "[]",
          tokenVersion: sql`${user.tokenVersion} + 1`,
          updatedAt: new Date(nowMs),
        })
        .where(eq(user.id, userId))
        .returning({ tokenVersion: user.tokenVersion })
        .get();
      acknowledgeDbWrite(db);

      const nextVersion = updated?.tokenVersion ?? account.tokenVersion + 1;
      const token = await signAdminToken({
        userId: account.id,
        username: account.username,
        tokenVersion: nextVersion,
      });
      return { token };
    },

    async regenerateRecoveryCodes(
      userId: number,
      input: { currentPassword: string; code: string },
      nowMs = Date.now(),
    ): Promise<{ recoveryCodes: string[] }> {
      const account = db.select().from(user).where(eq(user.id, userId)).get();
      if (!account || !account.isAdmin) {
        throw errors.unauthorized();
      }
      const passwordOk = await verifyPassword(
        input.currentPassword,
        account.passwordHash,
      );
      if (!passwordOk) {
        throw errors.validation("当前密码不正确");
      }
      if (!account.totpEnabled || !account.totpSecretEnc) {
        throw errors.badRequest("请先开启两步验证");
      }
      const secret = decryptTotpSecret(account.totpSecretEnc);
      if (
        !verifyAndConsumeTotpCode({
          userId: account.id,
          secretBase32: secret,
          rawCode: input.code,
          timestampMs: nowMs,
          scopeKey: db,
        })
      ) {
        throw errors.validation("当前 6 位动态验证码不正确");
      }

      const recovery = generateRecoveryCodes(8);
      db.update(user)
        .set({
          totpRecoveryHashesJson: JSON.stringify(recovery.hashes),
          updatedAt: new Date(nowMs),
        })
        .where(eq(user.id, userId))
        .run();
      acknowledgeDbWrite(db);
      return { recoveryCodes: recovery.plain };
    },

    async changePassword(
      userId: number,
      input: ChangePasswordInput,
    ): Promise<{ token: string }> {
      const account = db
        .select()
        .from(user)
        .where(eq(user.id, userId))
        .get();
      if (!account || !account.isAdmin) {
        throw errors.unauthorized();
      }

      const valid = await verifyPassword(
        input.currentPassword,
        account.passwordHash,
      );
      if (!valid) {
        throw errors.validation("当前密码不正确");
      }

      const nextHash = await hashPassword(input.newPassword);
      const updated = db
        .update(user)
        .set({
          passwordHash: nextHash,
          tokenVersion: sql`${user.tokenVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(user.id, userId))
        .returning({ tokenVersion: user.tokenVersion })
        .get();
      acknowledgeDbWrite(db);

      const nextVersion = updated?.tokenVersion ?? account.tokenVersion + 1;
      const token = await signAdminToken({
        userId: account.id,
        username: account.username,
        tokenVersion: nextVersion,
      });
      return { token };
    },

    async inspectTotpChallenge(
      challengeToken: string | null | undefined,
      nowMs = Date.now(),
    ): Promise<PendingTotpChallengeInfo | null> {
      if (!challengeToken) return null;
      const claims = await verifyTotpChallengeToken(challengeToken);
      if (!claims) return null;
      const userId = Number(claims.sub);
      if (!Number.isSafeInteger(userId)) return null;
      const account = db.select().from(user).where(eq(user.id, userId)).get();
      if (
        !account ||
        !account.isAdmin ||
        !account.totpEnabled ||
        account.tokenVersion !== claims.ver
      ) {
        return null;
      }
      if ((account.lockedUntil?.getTime() ?? 0) > nowMs) {
        return null;
      }
      return {
        username: account.username,
        provider: claims.provider ?? null,
        returnTo: sanitizeReturnTo(claims.returnTo, "/admin"),
      };
    },

    revokeSessions(userId: number): void {
      db.update(user)
        .set({
          tokenVersion: sql`${user.tokenVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(user.id, userId))
        .run();
      acknowledgeDbWrite(db);
    },
  };
}
