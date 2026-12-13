import { describe, expect, it } from "vitest";
import { extractBearerToken, verifyBotApiToken } from "./bot-token";

describe("bot Bearer API token verification", () => {
  const validToken = "a".repeat(40);

  it("extracts bearer token case-insensitively", () => {
    expect(extractBearerToken(`Bearer ${validToken}`)).toBe(validToken);
    expect(extractBearerToken(`bearer ${validToken}`)).toBe(validToken);
    expect(extractBearerToken("Basic abcdef")).toBeNull();
    expect(extractBearerToken("")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });

  it("accepts matching tokens of at least 32 characters", () => {
    expect(verifyBotApiToken(`Bearer ${validToken}`, validToken)).toBe(true);
  });

  it("rejects mismatched, missing, or too-short tokens", () => {
    expect(verifyBotApiToken(`Bearer ${"b".repeat(40)}`, validToken)).toBe(
      false,
    );
    expect(verifyBotApiToken(`Bearer ${validToken}`, undefined)).toBe(false);
    expect(verifyBotApiToken("Bearer short-token", "short-token")).toBe(false);
    expect(verifyBotApiToken(null, validToken)).toBe(false);
  });
});
