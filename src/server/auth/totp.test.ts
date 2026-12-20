import { describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/password";
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from "@/server/auth/totp";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { user } from "@/server/db/schema";
import { createAuthService } from "@/server/modules/auth/service";

describe("TOTP 2FA and persistent brute-force lockout", () => {
  it("generates and verifies RFC 6238 TOTP codes and recovery codes", () => {
    const secret = generateTotpSecret();
    const now = Date.UTC(2026, 11, 20, 12, 0, 0);
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 30_000)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now + 999_000)).toBe(false);

    const uri = buildOtpAuthUri({
      issuer: "Folio",
      accountName: "admin",
      secret,
    });
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain(`secret=${secret}`);

    const recovery = generateRecoveryCodes(8);
    expect(recovery.plain).toHaveLength(8);
    const first = consumeRecoveryCode(recovery.plain[0]!, recovery.hashes);
    expect(first.matched).toBe(true);
    expect(first.remainingHashes).toHaveLength(7);
    const replay = consumeRecoveryCode(recovery.plain[0]!, first.remainingHashes);
    expect(replay.matched).toBe(false);
  });

  it("enforces persistent lockout after 5 failed password attempts and supports 2FA login challenge", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const auth = createAuthService(db);

      const passwordHash = await hashPassword("super-secret-password-123");
      const inserted = db
        .insert(user)
        .values({
          username: "admin",
          passwordHash,
          displayName: "Owner",
          isAdmin: true,
        })
        .returning()
        .get();
      const now = Date.UTC(2026, 11, 20, 12, 0, 0);

      // 5 failed attempts lock the account persistently
      for (let i = 0; i < 5; i += 1) {
        await expect(
          auth.login({ username: "admin", password: "wrong-password" }, now + i * 1000),
        ).rejects.toThrow(/用户名或密码错误/);
      }

      // Even correct password is rejected during lockout window
      await expect(
        auth.login(
          { username: "admin", password: "super-secret-password-123" },
          now + 10_000,
        ),
      ).rejects.toThrow(/临时锁定/);

      // After 15 minutes lockout expires and login succeeds
      const afterLock = now + 16 * 60_000;
      const loginOk = await auth.login(
        { username: "admin", password: "super-secret-password-123" },
        afterLock,
      );
      expect(loginOk.requiresTotp).toBe(false);

      // Enable TOTP 2FA
      const setup = auth.beginTotpSetup(inserted.id, "Folio");
      const validCode = generateTotpCode(setup.secret, afterLock);
      const enabled = await auth.enableTotp(
        inserted.id,
        {
          secret: setup.secret,
          code: validCode,
          currentPassword: "super-secret-password-123",
        },
        afterLock,
      );
      expect(enabled.recoveryCodes).toHaveLength(8);
      expect(auth.getTotpStatus(inserted.id).enabled).toBe(true);

      // Next login without code returns challenge token
      const challenge = await auth.login(
        { username: "admin", password: "super-secret-password-123" },
        afterLock,
      );
      expect(challenge.requiresTotp).toBe(true);
      if (!challenge.requiresTotp) throw new Error("expected challenge");

      // Completing challenge with recovery code succeeds and consumes it
      const verified = await auth.login(
        {
          challengeToken: challenge.challengeToken,
          totpCode: enabled.recoveryCodes[0]!,
        },
        afterLock,
      );
      expect(verified.requiresTotp).toBe(false);
      expect(auth.getTotpStatus(inserted.id).recoveryCodesRemaining).toBe(7);
    } finally {
      sqlite.close();
    }
  });
});
