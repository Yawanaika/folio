import "server-only";
import { getDb } from "@/server/db/client";
import { createBooksService } from "./service";

export function getBooksService() {
  return createBooksService(getDb());
}

export * from "./contracts";
export { createBooksService } from "./service";
