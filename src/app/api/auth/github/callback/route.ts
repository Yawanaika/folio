import { GET as handleUnifiedOAuthCallback } from "@/app/api/auth/oauth/[provider]/callback/route";

export const dynamic = "force-dynamic";

/**
 * Backward-compatible callback entrypoint for existing GitHub OAuth Apps
 * configured with `/api/auth/github/callback`. Always delegates to the
 * unified `/api/auth/oauth/github/callback` handler.
 */
export async function GET(request: Request) {
  return handleUnifiedOAuthCallback(request, {
    params: Promise.resolve({ provider: "github" }),
  });
}
