import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ADMIN_COOKIE } from "@/server/auth/constants";
import { readCookieFromRequest } from "@/server/auth/cookies";
import { verifyAdminToken } from "@/server/auth/session";
import { getSqlite } from "@/server/db/client";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";

const VERSION = process.env.FOLIO_VERSION?.trim() || "0.1.0";
const GIT_SHA = process.env.FOLIO_GIT_SHA?.trim() || null;

function isAuthConfigured(): boolean {
  return Boolean(env.AUTH_SECRET && env.AUTH_SECRET.length >= 32);
}

function getDatabaseSizeBytes(): number | null {
  try {
    return fs.statSync(path.resolve(env.DATABASE_PATH)).size;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const baseHeaders = {
    "cache-control": "no-store",
    vary: "Cookie",
    "x-request-id": requestId,
  };

  const adminToken = readCookieFromRequest(request, ADMIN_COOKIE);
  const isAdmin = Boolean(
    adminToken && (await verifyAdminToken(adminToken).catch(() => null)),
  );

  try {
    const sqlite = getSqlite();
    const row = sqlite.prepare("SELECT 1 AS ok").get() as
      | { ok: number }
      | undefined;

    if (!isAdmin) {
      return Response.json(
        {
          ok: row?.ok === 1,
          db: "ok",
          readOnly: env.SITE_READ_ONLY,
        },
        { status: 200, headers: baseHeaders },
      );
    }

    let migration: string | null = null;
    try {
      const latest = sqlite
        .prepare(
          'SELECT "filename" FROM "__migrations" ORDER BY "applied_at" DESC, "filename" DESC LIMIT 1',
        )
        .get() as { filename: string } | undefined;
      migration = latest?.filename ?? null;
    } catch {
      migration = null;
    }

    return Response.json(
      {
        ok: row?.ok === 1,
        db: "ok",
        migration,
        auth: isAuthConfigured() ? "ok" : "missing",
        readOnly: env.SITE_READ_ONLY,
        version: VERSION,
        gitSha: GIT_SHA,
        uptimeSeconds: Math.round(process.uptime()),
        dbSizeBytes: getDatabaseSizeBytes(),
      },
      { status: 200, headers: baseHeaders },
    );
  } catch {
    return Response.json(
      isAdmin
        ? {
            ok: false,
            db: "unavailable",
            migration: null,
            auth: isAuthConfigured() ? "ok" : "missing",
            readOnly: env.SITE_READ_ONLY,
            version: VERSION,
            gitSha: GIT_SHA,
            uptimeSeconds: Math.round(process.uptime()),
            dbSizeBytes: null,
          }
        : {
            ok: false,
            db: "unavailable",
            readOnly: env.SITE_READ_ONLY,
          },
      { status: 503, headers: baseHeaders },
    );
  }
}
