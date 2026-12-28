import { getAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getCommentsService } from "@/server/modules/comments";
import { getOAuthService, type OAuthStatusResponse } from "@/server/modules/oauth";
import { getSettingsService } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const oauth = getOAuthService();
      const comments = getCommentsService();
      const [user, admin] = await Promise.all([
        oauth.userFromRequest(request),
        getAdminSession(),
      ]);
      const moderation = comments.getModerationSettings();
      const siteAuthor = admin ? getSettingsService().getPublic().author.trim() : "";

      const body: OAuthStatusResponse = {
        providers: oauth.listEnabledProviders(),
        allowGuestComments: moderation.allowGuestComments,
        user,
        adminUser: admin
          ? {
              id: admin.id,
              displayName: siteAuthor || admin.displayName || admin.username,
              username: admin.username,
            }
          : null,
      };
      return Response.json(body, {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      });
    },
    { request },
  );
}
