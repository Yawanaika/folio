import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt } from "./columns";
import { user } from "./user";

export const webauthnCredential = sqliteTable(
  "webauthn_credential",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKeySpki: text("public_key_spki").notNull(),
    coseAlg: integer("cose_alg").notNull().default(-7),
    counter: integer("counter").notNull().default(0),
    transportsJson: text("transports_json", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    label: text("label").notNull().default("Passkey"),
    aaguid: text("aaguid").notNull().default(""),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("idx_webauthn_credential_user").on(t.userId)],
);
