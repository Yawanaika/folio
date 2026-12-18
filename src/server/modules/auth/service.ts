import "server-only";
import { eq } from "drizzle-orm";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { signAdminToken } from "@/server/auth/session";
import type { AppDatabase } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { errors } from "@/server/http/errors";
import type {
  AdminProfileDto,
  ChangePasswordInput,
  LoginInput,
} from "./contracts";

// Precomputed dummy scrypt hash to equalize login timing when username is not found.
const DUMMY_PASSWORD_HASH =
  "scrypt$16384$8$1$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

function toProfile(row: typeof user.$inferSelect): AdminProfileDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatar: row.avatar,
  };
}

export function createAuthService(db: AppDatabase) {
  return {
    async login(
      input: LoginInput,
    ): Promise<{ user: AdminProfileDto; token: string }> {
      const account = db
        .select()
        .from(user)
        .where(eq(user.username, input.username))
        .get();

      if (!account || !account.isAdmin) {
        await verifyPassword(input.password, DUMMY_PASSWORD_HASH).catch(() => {});
        throw errors.unauthorized("用户名或密码错误");
      }

      const valid = await verifyPassword(input.password, account.passwordHash);
      if (!valid) {
        throw errors.unauthorized("用户名或密码错误");
      }

      const token = await signAdminToken({
        userId: account.id,
        username: account.username,
        tokenVersion: account.tokenVersion,
      });

      return { user: toProfile(account), token };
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
      const nextVersion = account.tokenVersion + 1;
      db.update(user)
        .set({
          passwordHash: nextHash,
          tokenVersion: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(user.id, userId))
        .run();

      const token = await signAdminToken({
        userId: account.id,
        username: account.username,
        tokenVersion: nextVersion,
      });
      return { token };
    },

    revokeSessions(userId: number): void {
      const account = db
        .select({ id: user.id, tokenVersion: user.tokenVersion })
        .from(user)
        .where(eq(user.id, userId))
        .get();
      if (!account) return;
      db.update(user)
        .set({
          tokenVersion: account.tokenVersion + 1,
          updatedAt: new Date(),
        })
        .where(eq(user.id, userId))
        .run();
    },
  };
}
