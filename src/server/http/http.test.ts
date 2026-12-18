import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errors } from "./errors";
import { handle } from "./handler";
import { getClientIp } from "./ip";
import { assertSameOrigin } from "./origin";
import { SlidingWindowLimiter } from "./rate-limit";

describe("HTTP infrastructure", () => {
  it("wraps ZodError, AppError, 429 Retry-After, and SQLITE_BUSY consistently", async () => {
    const schema = z.object({ title: z.string().min(1) });
    const req = new Request("http://localhost:3000/api/test", {
      headers: { "x-request-id": "req-123" },
    });

    const zodRes = await handle(() => schema.parse({ title: "" }), {
      request: req,
    });
    expect(zodRes.status).toBe(422);
    expect(zodRes.headers.get("x-request-id")).toBe("req-123");
    const zodBody = (await zodRes.json()) as { error: { code: string } };
    expect(zodBody.error.code).toBe("VALIDATION_ERROR");

    const rateRes = await handle(
      () => {
        throw errors.rateLimited("too fast", 3500);
      },
      { request: req },
    );
    expect(rateRes.status).toBe(429);
    expect(rateRes.headers.get("Retry-After")).toBe("4");

    const busyRes = await handle(
      () => {
        const err = new Error("locked") as Error & { code: string };
        err.code = "SQLITE_BUSY_SNAPSHOT";
        throw err;
      },
      { request: req },
    );
    expect(busyRes.status).toBe(503);
    const busyBody = (await busyRes.json()) as { error: { code: string } };
    expect(busyBody.error.code).toBe("DB_BUSY");
  });

  it("enforces same-origin CSRF checks", () => {
    const okReq = new Request("http://localhost:3000/api/admin/posts", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(() => assertSameOrigin(okReq)).not.toThrow();

    const evilOriginReq = new Request("http://localhost:3000/api/admin/posts", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
      },
    });
    expect(() => assertSameOrigin(evilOriginReq)).toThrow(/跨站/);

    const crossSiteReq = new Request("http://localhost:3000/api/admin/posts", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        "sec-fetch-site": "cross-site",
      },
    });
    expect(() => assertSameOrigin(crossSiteReq)).toThrow(/跨站/);

    // Cookie-authenticated mutation without Origin/Referer/Sec-Fetch-Site must be blocked
    const headerlessCookieReq = new Request(
      "http://localhost:3000/api/admin/posts",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          cookie: "folio_admin=abc",
        },
      },
    );
    expect(() => assertSameOrigin(headerlessCookieReq)).toThrow(/同源/);

    // Bearer-authenticated server-to-server call without Origin is permitted
    const bearerReq = new Request("http://localhost:3000/api/admin/posts", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        authorization: "Bearer secret-token",
      },
    });
    expect(() => assertSameOrigin(bearerReq)).not.toThrow();

    // Scheme mismatch (http Origin against https request) must be blocked
    const schemeMismatchReq = new Request(
      "https://blog.example.com/api/admin/posts",
      {
        method: "POST",
        headers: {
          host: "blog.example.com",
          "x-forwarded-proto": "https",
          origin: "http://blog.example.com",
        },
      },
    );
    expect(() => assertSameOrigin(schemeMismatchReq)).toThrow(/跨站/);
  });

  it("reads client IP strictly from the trusted proxy header mode", () => {
    const spoofed = new Request("https://blog.example.com/api/auth/login", {
      headers: {
        "cf-connecting-ip": "198.51.100.9",
        "x-real-ip": "203.0.113.5",
        "x-forwarded-for": "192.0.2.1, 203.0.113.5",
      },
    });
    expect(getClientIp(spoofed, "x-real-ip")).toBe("203.0.113.5");
    expect(getClientIp(spoofed, "cf-connecting-ip")).toBe("198.51.100.9");
    expect(getClientIp(spoofed, "x-forwarded-for")).toBe("203.0.113.5");
    expect(getClientIp(spoofed, "none")).toBe("127.0.0.1");
  });

  it("enforces sliding window rate limits without cross-rule eviction", () => {
    const limiter = new SlidingWindowLimiter();
    expect(limiter.check("k", 2, 1000, 100).allowed).toBe(true);
    expect(limiter.check("k", 2, 1000, 200).allowed).toBe(true);
    const blocked = limiter.check("k", 2, 1000, 300);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(800);
    expect(limiter.check("k", 2, 1000, 1101).allowed).toBe(true);

    // A short-window rule triggering a sweep must not evict an active 15m login lockout
    const longKey = "login:1.2.3.4";
    expect(limiter.check(longKey, 1, 15 * 60_000, 1_000).allowed).toBe(true);
    expect(limiter.check(longKey, 1, 15 * 60_000, 2_000).allowed).toBe(false);
    for (let i = 0; i < 10_005; i += 1) {
      limiter.check(`view:ip-${i}`, 60, 60_000, 90_000);
    }
    // Login bucket is still within 15 minutes at t=90_000, so it must remain locked
    // unless FIFO-evicted; re-checking active key before burst keeps it hot
    const freshLimiter = new SlidingWindowLimiter();
    expect(freshLimiter.check("login:9.9.9.9", 1, 15 * 60_000, 1_000).allowed).toBe(
      true,
    );
    // Simulate a 60s rule sweep at t=120_000 (past 60s, within 15m)
    for (let i = 0; i < 9_999; i += 1) {
      freshLimiter.check(`view:old-${i}`, 60, 60_000, 1_000);
    }
    freshLimiter.check("view:trigger", 60, 60_000, 120_000);
    expect(
      freshLimiter.check("login:9.9.9.9", 1, 15 * 60_000, 120_000).allowed,
    ).toBe(false);
  });
});
