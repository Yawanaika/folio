import { getRequestContentAccessContext } from "@/server/auth/content-unlock";
import { handle } from "@/server/http/handler";
import { buildVisitorKey } from "@/server/http/ip";
import { getMemosService } from "@/server/modules/memos";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const url = new URL(request.url);
      const visitorKey = buildVisitorKey(request);

      if (url.searchParams.get("likedIdsOnly") === "1") {
        const rawIds = url.searchParams.get("ids") ?? "";
        const ids = rawIds
          .split(",")
          .map((part) => Number.parseInt(part.trim(), 10))
          .filter((n) => Number.isSafeInteger(n) && n > 0)
          .slice(0, 50);
        const likedIds = getReactionsService().getMemoLikedIds(ids, visitorKey);
        return { likedIds };
      }

      const tag = url.searchParams.get("tag")?.trim() || undefined;
      const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
      const size = Math.min(50, Math.max(1, Number(url.searchParams.get("size")) || 20));
      const memosService = getMemosService();
      const raw = memosService.listPublic({ tag, page, size });
      const accessCtx = await getRequestContentAccessContext(request);
      const result = {
        ...raw,
        items: memosService.maskLockedItems(raw.items, accessCtx),
      };
      const likedIds = getReactionsService().getMemoLikedIds(
        result.items.map((m) => m.id),
        visitorKey,
      );
      const hasRestricted = raw.items.some(
        (item) => item.visibility && item.visibility !== "public",
      );
      const payload = { ...result, likedIds };
      if (hasRestricted) {
        return Response.json(payload, {
          headers: {
            "Cache-Control": "private, no-store",
            Vary: "Cookie",
          },
        });
      }
      return payload;
    },
    { request },
  );
}
