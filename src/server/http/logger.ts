import { env } from "@/server/env";

export interface RequestLogFields {
  requestId: string;
  method?: string;
  path?: string;
  status: number;
  durationMs: number;
  actor?: string;
}

export function logRequest(fields: RequestLogFields): void {
  if (env.NODE_ENV === "test") return;
  console.info(
    JSON.stringify({
      level: "info",
      event: "http_request",
      ts: new Date().toISOString(),
      ...fields,
    }),
  );
}

export function logError(
  message: string,
  error: unknown,
  meta: Record<string, unknown> = {},
): void {
  if (env.NODE_ENV === "test") return;
  const serialized =
    error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : { value: String(error) };

  console.error(
    JSON.stringify({
      level: "error",
      ts: new Date().toISOString(),
      message,
      error: serialized,
      ...meta,
    }),
  );
}
