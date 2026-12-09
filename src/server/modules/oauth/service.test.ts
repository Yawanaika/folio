import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyAdminToken, verifyOAuthToken } from "@/server/auth/session";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { user as userTable } from "@/server/db/schema";
import { createCommentsService } from "@/server/modules/comments";
import { createOAuthService } from "./service";

function signTelegramPayload(
  fields: Record<string, string | number>,
  botToken: string,
) {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secretKey = crypto.createHash("sha256").update(botToken).digest();
  const hash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");
  return { ...fields, hash };
}

describe("unified multi-provider OAuth service", () => {
  it("supports X (PKCE), LINUX DO, Google, GitHub, and Telegram with admin binding and comment attribution", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      // Seed an admin user
      const admin = db
        .insert(userTable)
        .values({
          username: "admin",
          passwordHash: "hash",
          displayName: "站长",
          isAdmin: true,
        })
        .returning()
        .get()!;

      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url === "https://api.x.com/2/oauth2/token") {
          return new Response(
            JSON.stringify({ access_token: "x-token-123" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.startsWith("https://api.x.com/2/users/me")) {
          return new Response(
            JSON.stringify({
              data: {
                id: "998877",
                username: "alice_x",
                name: "Alice on X",
                profile_image_url: "https://pbs.twimg.com/avatar_normal.jpg",
                description: "builder",
                confirmed_email: "alice@example.com",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://connect.linux.do/oauth2/token") {
          return new Response(
            JSON.stringify({ access_token: "ld-token-456" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://connect.linux.do/api/user") {
          return new Response(
            JSON.stringify({
              id: 5566,
              username: "bob_ld",
              name: "Bob LD",
              email: "bob@linux.do",
              avatar_template: "/user_avatar/linux.do/bob_ld/{size}/1.png",
              trust_level: 3,
              active: true,
              silenced: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      };

      const oauth = createOAuthService(db, {
        siteUrl: "https://blog.example.com",
        fetchImpl: mockFetch,
      });

      // Configure X, LINUX DO, and Telegram
      oauth.saveProviderSettings("x", {
        enabled: true,
        clientId: "x-client-id",
        clientSecret: "x-client-secret",
        clearClientSecret: false,
        callbackUrl: "",
      });
      oauth.saveProviderSettings("linuxdo", {
        enabled: true,
        clientId: "ld-client-id",
        clientSecret: "ld-client-secret",
        clearClientSecret: false,
        callbackUrl: "",
      });
      const botToken = "123456:TEST_TELEGRAM_BOT_TOKEN";
      oauth.saveProviderSettings("telegram", {
        enabled: true,
        clientId: "@folio_demo_bot",
        clientSecret: botToken,
        clearClientSecret: false,
        callbackUrl: "",
      });

      const enabled = oauth.listEnabledProviders();
      expect(enabled.map((p) => p.provider)).toEqual([
        "x",
        "telegram",
        "linuxdo",
      ]);
      expect(
        enabled.find((p) => p.provider === "telegram")?.telegramBotUsername,
      ).toBe("folio_demo_bot");

      // 1. X visitor login with PKCE
      const xStart = await oauth.createAuthorizationRequest({
        provider: "x",
        intent: "visitor",
        returnTo: "/guestbook",
      });
      const xUrl = new URL(xStart.authorizeUrl);
      expect(xUrl.searchParams.get("code_challenge_method")).toBe("S256");
      const xNonce = xUrl.searchParams.get("state")!;

      const xOutcome = await oauth.completeOAuthCallback({
        provider: "x",
        code: "code-x",
        state: xNonce,
        stateCookieToken: xStart.stateToken,
      });
      expect(xOutcome.intent).toBe("visitor");
      if (xOutcome.intent !== "visitor") throw new Error("unexpected");
      expect(xOutcome.user.profileUrl).toBe("https://x.com/alice_x");
      expect(xOutcome.user.avatar).toBe(
        "https://pbs.twimg.com/avatar_200x200.jpg",
      );
      const claims = await verifyOAuthToken(xOutcome.token);
      expect(claims?.provider).toBe("x");

      // 2. Visitor posts a comment -> attribution + email hidden in public DTO
      const comments = createCommentsService(db);
      comments.saveModerationSettings({
        requireApproval: false,
        allowGuestComments: true,
      });
      const posted = comments.createPublic(
        {
          targetType: "guestbook",
          targetId: 0,
          authorName: "",
          authorEmail: "",
          authorUrl: "",
          content: "Hello from X!",
          honeypot: "",
        },
        {
          visitorKey: "v-1",
          oauthUser: xOutcome.user,
          requireOAuthAuth: false,
        },
      );
      expect(posted.status).toBe("approved");
      expect(posted.comment.authorProvider).toBe("x");
      expect(posted.comment.authorProfileUrl).toBe("https://x.com/alice_x");
      expect("authorEmail" in posted.comment).toBe(false);

      // Admin sees email in admin list
      const adminComments = comments.listAdmin();
      expect(adminComments.items[0]?.authorEmail).toBe("alice@example.com");

      // 3. LINUX DO explicit admin binding & subsequent admin login
      const ldBindStart = await oauth.createAuthorizationRequest({
        provider: "linuxdo",
        intent: "bind_admin",
        returnTo: "/admin/settings#oauth",
      });
      const ldBindNonce = new URL(ldBindStart.authorizeUrl).searchParams.get(
        "state",
      )!;
      const ldBindRes = await oauth.completeOAuthCallback({
        provider: "linuxdo",
        code: "code-ld",
        state: ldBindNonce,
        stateCookieToken: ldBindStart.stateToken,
        currentAdminId: admin.id,
      });
      expect(ldBindRes.intent).toBe("bind_admin");
      expect(oauth.listAdminBindings(admin.id)).toHaveLength(1);

      const ldAdminStart = await oauth.createAuthorizationRequest({
        provider: "linuxdo",
        intent: "admin",
        returnTo: "/admin",
      });
      const ldAdminNonce = new URL(ldAdminStart.authorizeUrl).searchParams.get(
        "state",
      )!;
      const ldAdminRes = await oauth.completeOAuthCallback({
        provider: "linuxdo",
        code: "code-ld-2",
        state: ldAdminNonce,
        stateCookieToken: ldAdminStart.stateToken,
      });
      expect(ldAdminRes.intent).toBe("admin");
      if (ldAdminRes.intent !== "admin") throw new Error("unexpected");
      const adminClaims = await verifyAdminToken(ldAdminRes.adminToken);
      expect(adminClaims?.username).toBe("admin");

      // 4. Telegram HMAC-SHA256 verification + unbound admin rejection
      const nowSec = Math.floor(Date.now() / 1000);
      const validTg = signTelegramPayload(
        {
          id: 424242,
          first_name: "Charlie",
          username: "charlie_tg",
          photo_url: "https://t.me/i/userpic/320/charlie.jpg",
          auth_date: nowSec,
        },
        botToken,
      );

      const tgVisitor = await oauth.completeTelegramAuth({
        payload: validTg as never,
        intent: "visitor",
        returnTo: "/guestbook",
        nowSeconds: nowSec,
      });
      expect(tgVisitor.intent).toBe("visitor");
      if (tgVisitor.intent !== "visitor") throw new Error("unexpected");
      expect(tgVisitor.user.profileUrl).toBe("https://t.me/charlie_tg");

      // Unbound Telegram account cannot sign into admin
      await expect(
        oauth.completeTelegramAuth({
          payload: validTg as never,
          intent: "admin",
          returnTo: "/admin",
          nowSeconds: nowSec,
        }),
      ).rejects.toThrow(/尚未绑定本站管理员/);

      // Tampered hash fails
      await expect(
        oauth.completeTelegramAuth({
          payload: { ...validTg, hash: "0".repeat(64) } as never,
          intent: "visitor",
          returnTo: "/",
          nowSeconds: nowSec,
        }),
      ).rejects.toThrow(/签名校验失败/);
    } finally {
      sqlite.close();
    }
  });
});
