import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { getAuthSecret } from "@/server/env";
import { buildAdminCookieHeader, clearAdminCookieHeader } from "./cookies";
import { signAdminToken, verifyAdminToken } from "./session";

describe("admin JWT session & cookies", () => {
  it("signs and verifies a valid admin token", async () => {
    const token = await signAdminToken({ userId: 7, username: "owner" });
    const claims = await verifyAdminToken(token);
    expect(claims).toEqual({ sub: "7", username: "owner", role: "admin", ver: 1 });
  });

  it("rejects tokens signed for a different audience or role", async () => {
    const forged = await new SignJWT({ username: "guest", role: "visitor" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("folio")
      .setAudience("folio:visitor")
      .setSubject("99")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(getAuthSecret());

    expect(await verifyAdminToken(forged)).toBeNull();
    expect(await verifyAdminToken("malformed.jwt.token")).toBeNull();
  });

  it("serializes HttpOnly SameSite=Lax cookies", () => {
    const setHeader = buildAdminCookieHeader("abc");
    expect(setHeader).toContain("folio_admin=abc");
    expect(setHeader).toContain("HttpOnly");
    expect(setHeader).toContain("SameSite=Lax");

    const clearHeader = clearAdminCookieHeader();
    expect(clearHeader).toContain("Max-Age=0");
  });
});
