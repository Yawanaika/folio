import { getAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const admin = await getAdminSession();
      if (!admin) {
        return Response.json(
          { authenticated: false, user: null },
          { headers: { "cache-control": "no-store" } },
        );
      }

      return Response.json(
        {
          authenticated: true,
          user: {
            id: admin.id,
            username: admin.username,
            displayName: admin.displayName,
            avatar: admin.avatar,
          },
        },
        { headers: { "cache-control": "no-store" } },
      );
    },
    { request },
  );
}
