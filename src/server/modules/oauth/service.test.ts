import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/server/auth/password";
import { verifyAdminToken, verifyOAuthToken } from "@/server/auth/session";
import { generateTotpCode } from "@/server/auth/totp";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { user as userTable } from "@/server/db/schema";
import { createAuthService } from "@/server/modules/auth";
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
      if (ldAdminRes.intent !== "admin" || ldAdminRes.requiresTotp) {
        throw new Error("unexpected");
      }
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

      // Telegram public provider info exposes numeric bot_id (not secret)
      const enabledList = oauth.listEnabledProviders();
      const tgPublic = enabledList.find((p) => p.provider === "telegram");
      expect(tgPublic?.telegramBotId).toBe("123456");

      // 5. Steam OpenID 2.0 + Steam Web API profile fetch + admin binding
      const steamFetch: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url === "https://steamcommunity.com/openid/login") {
          expect(init?.method).toBe("POST");
          const body = String(init?.body ?? "");
          expect(body).toContain("openid.mode=check_authentication");
          return new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n", {
            status: 200,
            headers: { "Content-Type": "text/plain" },
          });
        }
        if (
          url.startsWith(
            "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/",
          )
        ) {
          return new Response(
            JSON.stringify({
              response: {
                players: [
                  {
                    steamid: "76561198012345678",
                    personaname: "TennoOperator",
                    avatarfull: "https://avatars.steamstatic.com/tenno_full.jpg",
                    profileurl: "https://steamcommunity.com/id/tenno_op/",
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        throw new Error(`Unexpected Steam fetch: ${url}`);
      };

      const steamOAuth = createOAuthService(db, {
        siteUrl: "https://blog.example.com",
        fetchImpl: steamFetch,
      });

      const steamSaved = steamOAuth.saveProviderSettings("steam", {
        enabled: true,
        clientId: "",
        clientSecret: "AABBCCDDEEFF00112233445566778899",
        clearClientSecret: false,
        callbackUrl: "",
      });
      expect(steamSaved.enabled).toBe(true);
      expect(steamSaved.secretConfigured).toBe(true);

      const steamStart = await steamOAuth.createAuthorizationRequest({
        provider: "steam",
        intent: "bind_admin",
        returnTo: "/admin/settings#oauth",
      });
      const steamAuthUrl = new URL(steamStart.authorizeUrl);
      expect(steamAuthUrl.origin).toBe("https://steamcommunity.com");
      expect(steamAuthUrl.searchParams.get("openid.mode")).toBe("checkid_setup");
      const steamReturnTo = new URL(
        steamAuthUrl.searchParams.get("openid.return_to")!,
      );
      const steamNonce = steamReturnTo.searchParams.get("state")!;
      expect(steamNonce).toBeTruthy();

      const steamNonceValue = `${new Date().toISOString().slice(0, 19)}Ztest-nonce-1`;
      const steamCallbackParams = new URLSearchParams({
        state: steamNonce,
        "openid.ns": "http://specs.openid.net/auth/2.0",
        "openid.mode": "id_res",
        "openid.op_endpoint": "https://steamcommunity.com/openid/login",
        "openid.claimed_id":
          "https://steamcommunity.com/openid/id/76561198012345678",
        "openid.identity":
          "https://steamcommunity.com/openid/id/76561198012345678",
        "openid.return_to": steamReturnTo.toString(),
        "openid.response_nonce": steamNonceValue,
        "openid.assoc_handle": "1234567890",
        "openid.signed":
          "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
        "openid.sig": "mock-sig",
      });

      const steamBindOutcome = await steamOAuth.completeSteamOpenIdCallback({
        queryParams: steamCallbackParams,
        stateCookieToken: steamStart.stateToken,
        currentAdminId: admin.id,
      });
      expect(steamBindOutcome.intent).toBe("bind_admin");
      if (steamBindOutcome.intent !== "bind_admin") throw new Error("unexpected");
      expect(steamBindOutcome.user.provider).toBe("steam");
      expect(steamBindOutcome.user.username).toBe("tenno_op");

      // Replaying the same response_nonce must be rejected
      await expect(
        steamOAuth.completeSteamOpenIdCallback({
          queryParams: steamCallbackParams,
          stateCookieToken: steamStart.stateToken,
          currentAdminId: admin.id,
        }),
      ).rejects.toThrow(/已被使用/);

      // HTTP Parameter Pollution on openid.claimed_id must be rejected
      const hppParams = new URLSearchParams(steamCallbackParams);
      hppParams.set(
        "openid.response_nonce",
        `${new Date().toISOString().slice(0, 19)}Ztest-nonce-2`,
      );
      hppParams.append(
        "openid.claimed_id",
        "https://steamcommunity.com/openid/id/76561198999999999",
      );
      await expect(
        steamOAuth.completeSteamOpenIdCallback({
          queryParams: hppParams,
          stateCookieToken: steamStart.stateToken,
          currentAdminId: admin.id,
        }),
      ).rejects.toThrow(/重复参数/);
      expect(steamBindOutcome.user.displayName).toBe("TennoOperator");
      expect(steamBindOutcome.user.profileUrl).toBe(
        "https://steamcommunity.com/id/tenno_op/",
      );
    } finally {
      sqlite.close();
    }
  });

  it("requires TOTP 2FA and respects lockout when logging into admin via OAuth or Telegram", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const passwordHash = await hashPassword("SuperSecret123!");
      const admin = db
        .insert(userTable)
        .values({
          username: "admin",
          passwordHash,
          displayName: "站长",
          isAdmin: true,
        })
        .returning()
        .get()!;

      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url === "https://connect.linux.do/oauth2/token") {
          return new Response(
            JSON.stringify({ access_token: "ld-token-2fa" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://connect.linux.do/api/user") {
          return new Response(
            JSON.stringify({
              id: 7788,
              username: "owner_ld",
              name: "Owner LD",
              email: "owner@linux.do",
              avatar_template: "/user_avatar/linux.do/owner_ld/{size}/1.png",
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
      const auth = createAuthService(db);

      const botToken = "654321:TEST_TELEGRAM_2FA_TOKEN";
      oauth.saveProviderSettings("linuxdo", {
        enabled: true,
        clientId: "ld-client-id",
        clientSecret: "ld-client-secret",
        clearClientSecret: false,
        callbackUrl: "",
      });
      oauth.saveProviderSettings("telegram", {
        enabled: true,
        clientId: "@folio_2fa_bot",
        clientSecret: botToken,
        clearClientSecret: false,
        callbackUrl: "",
      });

      // Bind LINUX DO and Telegram to admin
      const bindStart = await oauth.createAuthorizationRequest({
        provider: "linuxdo",
        intent: "bind_admin",
        returnTo: "/admin/settings#oauth",
      });
      const bindNonce = new URL(bindStart.authorizeUrl).searchParams.get("state")!;
      await oauth.completeOAuthCallback({
        provider: "linuxdo",
        code: "code-bind",
        state: bindNonce,
        stateCookieToken: bindStart.stateToken,
        currentAdminId: admin.id,
      });

      const nowSec = Math.floor(Date.now() / 1000);
      const validTg = signTelegramPayload(
        {
          id: 989898,
          first_name: "OwnerTG",
          username: "owner_tg",
          auth_date: nowSec,
        },
        botToken,
      );
      await oauth.completeTelegramAuth({
        payload: validTg as never,
        intent: "bind_admin",
        returnTo: "/admin/settings#oauth",
        currentAdminId: admin.id,
        nowSeconds: nowSec,
      });

      // Enable TOTP 2FA on admin
      const setup = auth.beginTotpSetup(admin.id, "Folio");
      const nowMs = Date.now();
      const enableCode = generateTotpCode(setup.secret, nowMs);
      await auth.enableTotp(
        admin.id,
        {
          secret: setup.secret,
          code: enableCode,
          currentPassword: "SuperSecret123!",
        },
        nowMs,
      );

      // OAuth admin login must require TOTP challenge instead of issuing adminToken
      const ldStart = await oauth.createAuthorizationRequest({
        provider: "linuxdo",
        intent: "admin",
        returnTo: "/admin/posts",
      });
      const ldNonce = new URL(ldStart.authorizeUrl).searchParams.get("state")!;
      const ldOutcome = await oauth.completeOAuthCallback({
        provider: "linuxdo",
        code: "code-login",
        state: ldNonce,
        stateCookieToken: ldStart.stateToken,
      });
      expect(ldOutcome.intent).toBe("admin");
      if (ldOutcome.intent !== "admin" || !ldOutcome.requiresTotp) {
        throw new Error("expected requiresTotp=true");
      }
      expect(ldOutcome.provider).toBe("linuxdo");
      expect(ldOutcome.returnTo).toBe("/admin/posts");
      expect("adminToken" in ldOutcome).toBe(false);

      // Inspect pending challenge
      const pending = await auth.inspectTotpChallenge(ldOutcome.challengeToken, nowMs);
      expect(pending).toEqual({
        username: "admin",
        provider: "linuxdo",
        returnTo: "/admin/posts",
      });

      // Completing 2FA with valid TOTP code issues admin token and preserves returnTo
      const completed = await auth.login(
        {
          challengeToken: ldOutcome.challengeToken,
          totpCode: generateTotpCode(setup.secret, nowMs),
        },
        nowMs,
      );
      expect(completed.requiresTotp).toBe(false);
      if (completed.requiresTotp) throw new Error("unexpected");
      expect(completed.returnTo).toBe("/admin/posts");
      const verified = await verifyAdminToken(completed.token);
      expect(verified?.username).toBe("admin");

      // Telegram admin login must also require TOTP challenge
      const tgOutcome = await oauth.completeTelegramAuth({
        payload: validTg as never,
        intent: "admin",
        returnTo: "/admin/settings",
        nowSeconds: nowSec,
      });
      expect(tgOutcome.intent).toBe("admin");
      if (tgOutcome.intent !== "admin" || !tgOutcome.requiresTotp) {
        throw new Error("expected Telegram admin login to require TOTP");
      }
      expect(tgOutcome.provider).toBe("telegram");
      expect(tgOutcome.returnTo).toBe("/admin/settings");

      // Locked admin account cannot bypass lockout via OAuth
      db.update(userTable)
        .set({ lockedUntil: new Date(Date.now() + 10 * 60_000) })
        .where(eq(userTable.id, admin.id))
        .run();

      await expect(
        oauth.completeTelegramAuth({
          payload: validTg as never,
          intent: "admin",
          returnTo: "/admin",
          nowSeconds: nowSec,
        }),
      ).rejects.toThrow(/账号已临时锁定/);
    } finally {
      sqlite.close();
    }
  });
});
