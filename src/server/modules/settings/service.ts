import "server-only";
import { asc } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { siteSetting } from "@/server/db/schema";
import type {
  PublicSiteSettings,
  SiteSettingItem,
  UpsertSettingsInput,
} from "./contracts";

export function createSettingsService(db: AppDatabase) {
  return {
    listAll(): SiteSettingItem[] {
      return db
        .select()
        .from(siteSetting)
        .orderBy(asc(siteSetting.key))
        .all()
        .map((row) => ({
          key: row.key,
          value: row.valueJson,
          updatedAt: row.updatedAt.toISOString(),
        }));
    },

    getPublic(): PublicSiteSettings {
      const rows = db.select().from(siteSetting).all();
      const map = new Map<string, unknown>();
      for (const row of rows) {
        if (!row.key.startsWith("private.")) {
          map.set(row.key, row.valueJson);
        }
      }

      const str = (key: string, fallback: string) => {
        const val = map.get(key);
        return typeof val === "string" && val.trim() ? val : fallback;
      };

      const extra: Record<string, unknown> = {};
      for (const [k, v] of map.entries()) {
        if (
          k !== "site.title" &&
          k !== "site.subtitle" &&
          k !== "site.author" &&
          k !== "site.language"
        ) {
          extra[k] = v;
        }
      }

      return {
        title: str("site.title", "Folio"),
        subtitle: str(
          "site.subtitle",
          "A minimal, fast personal blog and digital garden.",
        ),
        author: str("site.author", "Owner"),
        language: str("site.language", "zh-CN"),
        extra,
      };
    },

    upsertMany(input: UpsertSettingsInput): SiteSettingItem[] {
      const now = new Date();
      db.transaction((tx) => {
        for (const [key, value] of Object.entries(input.settings)) {
          tx.insert(siteSetting)
            .values({ key, valueJson: value, updatedAt: now })
            .onConflictDoUpdate({
              target: siteSetting.key,
              set: { valueJson: value, updatedAt: now },
            })
            .run();
        }
      });
      return this.listAll();
    },
  };
}
