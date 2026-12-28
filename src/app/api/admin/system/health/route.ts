import { NextResponse } from "next/server";
import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getSystemHealthOverview } from "@/server/modules/backup";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return NextResponse.json(getSystemHealthOverview(), {
        headers: { "cache-control": "no-store" },
      });
    },
    { request },
  );
}
