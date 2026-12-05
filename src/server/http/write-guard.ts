import { env } from "@/server/env";
import { errors } from "./errors";

/** Reject mutations while the site is in read-only maintenance mode. */
export function assertWritable(): void {
  if (env.SITE_READ_ONLY) {
    throw errors.readOnly();
  }
}
