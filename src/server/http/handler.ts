import crypto from "node:crypto";
import { ZodError } from "zod";
import {
  runWithAuditContext,
  type AuditActor,
  type RequestAuditContext,
} from "./audit-context";
import { AppError } from "./errors";
import { logError, logRequest } from "./logger";

export interface HandlerOptions {
  request?: Request;
  actor?: string;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readRetryAfterMs(details: unknown): number | null {
  if (typeof details !== "object" || details === null) return null;
  const value = (details as { retryAfterMs?: unknown }).retryAfterMs;
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function errorResponse(
  error: unknown,
  requestId: string,
): { response: Response; status: number } {
  if (error instanceof ZodError) {
    return {
      status: 422,
      response: Response.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "参数校验失败",
            details: error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          },
          requestId,
        },
        { status: 422 },
      ),
    };
  }

  if (error instanceof AppError) {
    const response = Response.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
        requestId,
      },
      { status: error.status },
    );

    if (error.status === 429) {
      const retryAfterMs = readRetryAfterMs(error.details);
      if (retryAfterMs !== null) {
        response.headers.set(
          "Retry-After",
          String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
        );
      }
    }
    return { status: error.status, response };
  }

  const sqliteCode =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  if (
    sqliteCode.startsWith("SQLITE_BUSY") ||
    sqliteCode.startsWith("SQLITE_LOCKED")
  ) {
    return {
      status: 503,
      response: Response.json(
        {
          error: {
            code: "DB_BUSY",
            message: "数据库繁忙，请稍后重试",
          },
          requestId,
        },
        { status: 503 },
      ),
    };
  }

  if (sqliteCode === "SQLITE_READONLY") {
    return {
      status: 503,
      response: Response.json(
        {
          error: {
            code: "READ_ONLY",
            message: "数据库处于只读模式",
          },
          requestId,
        },
        { status: 503 },
      ),
    };
  }

  logError("Unhandled API error", error, { requestId });
  return {
    status: 500,
    response: Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "服务器内部错误",
        },
        requestId,
      },
      { status: 500 },
    ),
  };
}

function parseAdminResource(pathname: string): {
  resourceType: string;
  resourceId: string;
} {
  const rest = pathname.replace(/^\/api\/admin\/?/, "");
  const segments = rest.split("/").filter(Boolean);
  const resourceType = segments[0] ?? "admin";
  const resourceId = segments[1] ?? "";
  return { resourceType, resourceId };
}

function parseAuditedAuthResource(pathname: string): {
  resourceType: string;
  resourceId: string;
} {
  if (pathname === "/api/auth/change-password") {
    return { resourceType: "auth", resourceId: "password" };
  }
  if (pathname === "/api/auth/totp" || pathname.startsWith("/api/auth/totp/")) {
    return { resourceType: "auth", resourceId: "totp" };
  }
  if (
    pathname === "/api/auth/passkey/register" ||
    pathname.startsWith("/api/auth/passkey/register/")
  ) {
    return { resourceType: "auth", resourceId: "passkey" };
  }
  if (pathname.startsWith("/api/auth/oauth/")) {
    const provider = pathname.split("/")[4] || "oauth";
    return { resourceType: "oauth", resourceId: provider };
  }
  return parseAdminResource(pathname);
}

async function recordAdminMutationAudit(params: {
  request?: Request;
  response: Response;
  actor?: AuditActor;
}): Promise<void> {
  const { request, response, actor } = params;
  if (!request || !actor) return;
  if (!MUTATION_METHODS.has(request.method.toUpperCase())) return;
  if (response.status < 200 || response.status >= 300) return;

  const pathname = new URL(request.url).pathname;
  const isAuditedAdminPath =
    pathname.startsWith("/api/admin/") ||
    pathname === "/api/auth/change-password" ||
    pathname === "/api/auth/totp" ||
    pathname.startsWith("/api/auth/totp/") ||
    pathname === "/api/auth/passkey/register" ||
    pathname.startsWith("/api/auth/passkey/register/") ||
    (pathname.startsWith("/api/auth/oauth/") &&
      pathname.endsWith("/callback"));
  if (!isAuditedAdminPath) return;

  const { resourceType, resourceId } = pathname.startsWith("/api/admin/")
    ? parseAdminResource(pathname)
    : parseAuditedAuthResource(pathname);
  try {
    const { getAuditService } = await import("@/server/modules/audit");
    getAuditService().record({
      actorId: actor.id,
      action: `${request.method.toUpperCase()} ${pathname}`,
      resourceType,
      resourceId,
      metadata: { status: response.status },
    });
  } catch (error) {
    logError("Failed to record admin audit log", error, { pathname });
  }
}

/**
 * Wraps Route Handlers with a consistent error envelope, requestId tracing,
 * structured logging, and automatic audit logging for admin mutations.
 */
export async function handle(
  fn: () => Promise<Response | unknown> | Response | unknown,
  options: HandlerOptions = {},
): Promise<Response> {
  const request = options.request;
  const requestId =
    request?.headers.get("x-request-id") || crypto.randomUUID();
  const startedAt = performance.now();
  const auditContext: RequestAuditContext = {};

  try {
    const result = await runWithAuditContext(auditContext, fn);
    const response =
      result instanceof Response
        ? result
        : result === undefined
          ? new Response(null, { status: 204 })
          : Response.json(result);

    const pathname = request ? new URL(request.url).pathname : undefined;
    response.headers.set("x-request-id", requestId);
    if (
      pathname &&
      (pathname.startsWith("/api/admin/") ||
        pathname.startsWith("/api/auth/")) &&
      !response.headers.has("cache-control")
    ) {
      response.headers.set("cache-control", "no-store");
      if (!response.headers.has("vary")) {
        response.headers.set("vary", "Cookie, Authorization");
      }
    }

    await recordAdminMutationAudit({
      request,
      response,
      actor: auditContext.actor,
    });

    logRequest({
      requestId,
      method: request?.method,
      path: pathname,
      status: response.status,
      durationMs: Math.round(performance.now() - startedAt),
      actor: auditContext.actor?.username ?? options.actor,
    });

    return response;
  } catch (error) {
    const { response, status } = errorResponse(error, requestId);
    response.headers.set("x-request-id", requestId);

    logRequest({
      requestId,
      method: request?.method,
      path: request ? new URL(request.url).pathname : undefined,
      status,
      durationMs: Math.round(performance.now() - startedAt),
      actor: auditContext.actor?.username ?? options.actor,
    });

    return response;
  }
}
