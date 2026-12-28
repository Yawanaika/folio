import crypto from "node:crypto";
import { getDbCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import { getFriendsService } from "@/server/modules/friends";
import { getSettingsService } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const siteUrl = getPublicSiteUrl();
  const cached = getDbCache(getDb()).getOrCompute(
    ["friends", "settings"],
    `friends:opml:${siteUrl}`,
    () => {
      const settings = getSettingsService().getPublic();
      const xml = getFriendsService().exportOpml(
        settings.title || "Folio",
        siteUrl,
      );
      const etag = `W/"${crypto.createHash("sha1").update(xml).digest("hex").slice(0, 16)}"`;
      return { xml, etag };
    },
  );

  if (request.headers.get("if-none-match") === cached.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag: cached.etag,
        "cache-control": "public, max-age=600, stale-while-revalidate=3600",
      },
    });
  }

  return new Response(cached.xml, {
    status: 200,
    headers: {
      "content-type": "text/x-opml; charset=utf-8",
      "content-disposition": 'inline; filename="folio-friends.opml"',
      etag: cached.etag,
      "cache-control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });
}
