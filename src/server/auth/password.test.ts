import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password";

describe("scrypt password hashing", () => {
  it("hashes with random salt and verifies correctly", async () => {
    const hashA = await hashPassword("correct-horse-battery");
    const hashB = await hashPassword("correct-horse-battery");

    expect(hashA).not.toBe(hashB);
    expect(hashA.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery", hashA)).toBe(true);
    expect(await verifyPassword("wrong-horse-battery!!", hashA)).toBe(false);
  });

  it("rejects weak or oversized passwords", async () => {
    await expect(hashPassword("too-short")).rejects.toThrow(/at least 12/);
    await expect(hashPassword("a".repeat(129))).rejects.toThrow(/exceed 128/);
  });

  it("returns false for malformed stored hashes", async () => {
    expect(await verifyPassword("correct-horse-battery", "not-a-hash")).toBe(
      false,
    );
    expect(await verifyPassword("", "scrypt$16384$8$1$aa$bb")).toBe(false);
  });
});
