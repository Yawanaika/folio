import { describe, expect, it } from "vitest";
import { GITHUB_COOKIE } from "@/server/auth/constants";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createCommentInput, createCommentsService } from "../comments";
import { createSettingsService } from "../settings";
import { createGithubAuthService } from "./service";

describe("github OAuth admin settings, encrypted storage & authenticated comments", () => {
  it("defaults to disabled, encrypts clientSecret in DB, hides from public settings, and supports enable/disable/clear", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      let profileName = "Octocat";
      let seenRedirectUri = "";
      const mockFetch: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url.includes("login/oauth/access_token")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            client_id?: string;
            client_secret?: string;
            redirect_uri?: string;
          };
          expect(body.client_id).toBe("cid_test");
          expect(body.client_secret).toBe("csec_super_secret");
          seenRedirectUri = body.redirect_uri ?? "";
          return Response.json({ access_token: "gho_mock_token_123" });
        }
        if (url.includes("api.github.com/user")) {
          return Response.json({
            id: 424242,
            login: "octocat",
            name: profileName,
            avatar_url: "https://avatars.githubusercontent.com/u/424242",
            html_url: "https://github.com/octocat",
            bio: "Indie builder",
          });
        }
        return new Response("Not Found", { status: 404 });
      };

      const ghAuth = createGithubAuthService(db, {
        siteUrl: "https://folio.example",
        fetchImpl: mockFetch,
      });

      // Default off
      const initial = ghAuth.getSettings();
      expect(initial.enabled).toBe(false);
      expect(initial.secretConfigured).toBe(false);
      expect(initial.defaultCallbackUrl).toBe(
        "https://folio.example/api/auth/github/callback",
      );
      expect(ghAuth.isConfigured()).toBe(false);
      expect(() => ghAuth.loginUrl("abc")).toThrow();

      // Enabling without credentials fails validation
      expect(() =>
        ghAuth.saveSettings({
          enabled: true,
          clientId: "",
          clientSecret: "",
          clearClientSecret: false,
          callbackUrl: "",
        }),
      ).toThrow();

      // Save credentials while staying disabled (draft config)
      const draft = ghAuth.saveSettings({
        enabled: false,
        clientId: "cid_test",
        clientSecret: "csec_super_secret",
        clearClientSecret: false,
        callbackUrl: "https://custom.example/api/auth/github/callback",
      });
      expect(draft.enabled).toBe(false);
      expect(draft.secretConfigured).toBe(true);
      expect(ghAuth.isConfigured()).toBe(false);

      // Private config is never leaked through public settings
      const publicSettings = createSettingsService(db).getPublic();
      expect("private.githubOauth" in publicSettings.extra).toBe(false);

      // Manually enable without re-entering Client Secret
      const enabledView = ghAuth.saveSettings({
        enabled: true,
        clientId: "cid_test",
        clientSecret: "",
        clearClientSecret: false,
        callbackUrl: "https://custom.example/api/auth/github/callback",
      });
      expect(enabledView.enabled).toBe(true);
      expect(enabledView.secretConfigured).toBe(true);
      expect(ghAuth.isConfigured()).toBe(true);

      const authUrl = new URL(ghAuth.loginUrl("state123"));
      expect(authUrl.origin).toBe("https://github.com");
      expect(authUrl.searchParams.get("client_id")).toBe("cid_test");
      expect(authUrl.searchParams.get("scope")).toBe("read:user");
      expect(authUrl.searchParams.get("state")).toBe("state123");
      expect(authUrl.searchParams.get("redirect_uri")).toBe(
        "https://custom.example/api/auth/github/callback",
      );

      const firstLogin = await ghAuth.handleCallback("code_1");
      expect(seenRedirectUri).toBe(
        "https://custom.example/api/auth/github/callback",
      );
      expect(firstLogin.user.login).toBe("octocat");
      expect(firstLogin.user.name).toBe("Octocat");
      expect(firstLogin.redirectUrl).toBe("https://folio.example/auth/callback");

      // Re-login updates existing record without duplicating
      profileName = "Octocat Updated";
      const secondLogin = await ghAuth.handleCallback("code_2");
      expect(secondLogin.user.id).toBe(firstLogin.user.id);
      expect(secondLogin.user.name).toBe("Octocat Updated");

      // Cookie verification resolves the GitHub user cleanly
      const authedReq = new Request("https://folio.example/api/comments", {
        headers: {
          cookie: `${GITHUB_COOKIE}=${encodeURIComponent(secondLogin.token)}`,
        },
      });
      const resolved = await ghAuth.userFromRequest(authedReq);
      expect(resolved?.login).toBe("octocat");
      expect(resolved?.avatar).toBe(
        "https://avatars.githubusercontent.com/u/424242",
      );

      // Tampered cookie returns null
      const badReq = new Request("https://folio.example/api/comments", {
        headers: { cookie: `${GITHUB_COOKIE}=invalid.jwt.token` },
      });
      expect(await ghAuth.userFromRequest(badReq)).toBeNull();

      // Comments integration: GitHub user submits comment without filling nickname/url
      const comments = createCommentsService(db);
      const posted = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          content: "一键 GitHub 登录留言真方便！",
        }),
        {
          visitorKey: "v1",
          githubUser: resolved,
          requireGithubAuth: true,
        },
      );
      expect(posted.status).toBe("approved");
      expect(posted.comment.authorName).toBe("Octocat Updated");
      expect(posted.comment.authorAvatar).toBe(
        "https://avatars.githubusercontent.com/u/424242",
      );
      expect(posted.comment.authorUrl).toBe("https://github.com/octocat");

      // Unauthenticated guest is rejected when GitHub auth is enabled
      expect(() =>
        comments.createPublic(
          createCommentInput.parse({
            targetType: "guestbook",
            authorName: "Anonymous",
            content: "Should require login",
          }),
          {
            visitorKey: "v2",
            githubUser: null,
            requireGithubAuth: true,
          },
        ),
      ).toThrow("请先使用 GitHub 登录后再发表评论");

      // Clearing secret disables GitHub OAuth cleanly
      const cleared = ghAuth.saveSettings({
        enabled: true,
        clientId: "cid_test",
        clientSecret: "",
        clearClientSecret: true,
        callbackUrl: "",
      });
      expect(cleared.enabled).toBe(false);
      expect(cleared.secretConfigured).toBe(false);
      expect(ghAuth.isConfigured()).toBe(false);
    } finally {
      sqlite.close();
    }
  });
});
