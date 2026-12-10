import { afterEach, describe, expect, it, vi } from "vitest";
import { OAUTH_STATE_COOKIE } from "@/server/auth/constants";
import { signOAuthStateToken } from "@/server/auth/session";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("GET /api/auth/github/callback", () => {
  it("delegates unified OAuth GitHub admin-binding callbacks when folio_oauth_state is present", async () => {
    const completeOAuthCallback = vi.fn().mockResolvedValue({
      intent: "bind_admin",
      returnTo: "/admin/settings#oauth",
      user: {
        id: 1,
        provider: "github",
        providerUserId: "42",
        username: "octocat",
        displayName: "Octocat",
        avatar: "",
        profileUrl: "https://github.com/octocat",
        bio: "",
      },
    });

    vi.doMock("@/server/auth/guard", () => ({
      getAdminSession: vi.fn().mockResolvedValue({
        id: 1,
        username: "admin",
        displayName: "站长",
      }),
    }));
    vi.doMock("@/server/modules/oauth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/oauth")>();
      return {
        ...actual,
        getOAuthService: () => ({ completeOAuthCallback }),
      };
    });

    const stateToken = await signOAuthStateToken({
      nonce: "nonce-123",
      provider: "github",
      intent: "bind_admin",
      returnTo: "/admin/settings#oauth",
    });

    const { GET } = await import("./route");
    const response = await GET(
      new Request(
        "https://blog.yawanaika.com/api/auth/github/callback?code=gh-code&state=nonce-123",
        {
          headers: {
            cookie: `${OAUTH_STATE_COOKIE}=${encodeURIComponent(stateToken)}`,
          },
        },
      ),
    );

    expect(response.status).toBe(302);
    expect(completeOAuthCallback).toHaveBeenCalledWith({
      provider: "github",
      code: "gh-code",
      state: "nonce-123",
      stateCookieToken: stateToken,
      currentAdminId: 1,
    });
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("/admin/settings");
    expect(location).toContain("oauth_bound=github");
  });
});
