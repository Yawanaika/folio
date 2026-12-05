import { integer } from "drizzle-orm/sqlite-core";

export function booleanColumn(name: string, defaultValue = false) {
  return integer(name, { mode: "boolean" }).notNull().default(defaultValue);
}

export function createdAt(name = "created_at") {
  return integer(name, { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());
}

export function updatedAt(name = "updated_at") {
  return integer(name, { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());
}
