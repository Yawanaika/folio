import { z } from "zod";
import { errors } from "./errors";

/** Zod schema for positive integer route parameters (throws ZodError -> 422). */
export const positiveIntParam = z.coerce.number().int().min(1);

/** Strict positive integer route parameter parser throwing 400 Bad Request. */
export function parsePositiveIntId(raw: string, errorMessage: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw errors.badRequest(errorMessage);
  }
  return id;
}
