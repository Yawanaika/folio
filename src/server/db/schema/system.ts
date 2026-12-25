import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./columns";
import { user } from "./user";

export const siteSetting = sqliteTable("site_setting", {
  key: text("key").primaryKey(),
  valueJson: text("value_json", { mode: "json" })
    .$type<unknown>()
    .notNull(),
  updatedAt: updatedAt(),
});

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    actorId: integer("actor_id").references(() => user.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull().default(""),
    metadataJson: text("metadata_json", { mode: "json" }).$type<
      Record<string, unknown>
    >(),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_audit_log_created_at").on(t.createdAt),
    index("idx_audit_log_created_id").on(t.createdAt, t.id),
    index("idx_audit_log_resource").on(t.resourceType, t.resourceId),
    index("idx_audit_log_resource_created_id").on(
      t.resourceType,
      t.createdAt,
      t.id,
    ),
  ],
);
