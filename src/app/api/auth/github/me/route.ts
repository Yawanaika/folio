import { getAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getGithubAuthService } from "@/server/modules/github-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const service = getGithubAuthService();
      const [user, admin] = await Promise.all([
        service.userFromRequest(request),
        getAdminSession(),
      ]);
      return Response.json(
        {
          configured: service.isConfigured(),
          user,
          adminUser: admin
            ? {
                displayName: admin.displayName || admin.username,
                username: admin.username,
              }
            : null,
        },
        {
          headers: { "Cache-Control": "no-store" },
        },
      );
    },
    { request },
  );
}
