import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errors } from "./errors";
import { handle } from "./handler";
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
        err.code = "SQLITE_BUSY";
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
  });

  it("enforces sliding window rate limits", () => {
    const limiter = new SlidingWindowLimiter();
    expect(limiter.check("k", 2, 1000, 100).allowed).toBe(true);
    expect(limiter.check("k", 2, 1000, 200).allowed).toBe(true);
    const blocked = limiter.check("k", 2, 1000, 300);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(800);
    expect(limiter.check("k", 2, 1000, 1101).allowed).toBe(true);
  });
});
