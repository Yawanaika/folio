import "server-only";
import { eq } from "drizzle-orm";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { siteSetting } from "@/server/db/schema";
import {
  DEFAULT_NOW_PAGE_CONFIG,
  nowPageConfigSchema,
  type NowPageConfig,
} from "./contracts";

const NOW_CONFIG_KEY = "site.now";

export function createNowService(db: AppDatabase) {
  return {
    get(): NowPageConfig {
      return getDbCache(db).getOrCompute(["now", "settings"], "now:config", () => {
        const row = db
          .select()
          .from(siteSetting)
          .where(eq(siteSetting.key, NOW_CONFIG_KEY))
          .get();
        if (!row) return DEFAULT_NOW_PAGE_CONFIG;
        const parsed = nowPageConfigSchema.safeParse(row.valueJson);
        if (!parsed.success) return DEFAULT_NOW_PAGE_CONFIG;
        return {
          ...parsed.data,
          updatedAt: parsed.data.updatedAt || row.updatedAt.toISOString(),
        };
      });
    },

    save(input: NowPageConfig): NowPageConfig {
      const now = new Date();
      const parsed = nowPageConfigSchema.parse(input);
      const next: NowPageConfig = {
        ...parsed,
        updatedAt: now.toISOString(),
      };
      db.insert(siteSetting)
        .values({ key: NOW_CONFIG_KEY, valueJson: next, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: next, updatedAt: now },
        })
        .run();
      invalidateDbCache(db, ["now", "settings"]);
      return next;
    },
  };
}
