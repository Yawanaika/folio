import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { user } from "@/server/db/schema";
import { hashPassword } from "@/server/auth/password";
import { createPasskeyService } from "@/server/modules/auth/passkey";

/** Minimal CBOR encoder for test fixtures only. */
function encodeCborUint(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 0x100) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
}

function encodeCbor(val: unknown): Buffer {
  if (typeof val === "number") {
    return val >= 0
      ? encodeCborUint(0, val)
      : encodeCborUint(1, -1 - val);
  }
  if (typeof val === "string") {
    const b = Buffer.from(val, "utf8");
    return Buffer.concat([encodeCborUint(3, b.length), b]);
  }
  if (Buffer.isBuffer(val)) {
    return Buffer.concat([encodeCborUint(2, val.length), val]);
  }
  if (val instanceof Map) {
    const parts = [encodeCborUint(5, val.size)];
    for (const [k, v] of val.entries()) {
      parts.push(encodeCbor(k), encodeCbor(v));
    }
    return Buffer.concat(parts);
  }
  throw new Error("Unsupported test CBOR value");
}

function buildEs256RegistrationFixture(params: {
  rpId: string;
  origin: string;
  challenge: string;
  credentialId: Buffer;
}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const coseKey = new Map<unknown, unknown>([
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, Buffer.from(jwk.x, "base64url")],
    [-3, Buffer.from(jwk.y, "base64url")],
  ]);
  const coseBuf = encodeCbor(coseKey);

  const rpIdHash = crypto.createHash("sha256").update(params.rpId).digest();
  const flags = Buffer.from([0x41]); // UP + AT
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(1, 0);
  const aaguid = Buffer.alloc(16, 0x11);
  const credLen = Buffer.alloc(2);
  credLen.writeUInt16BE(params.credentialId.length, 0);
  const authData = Buffer.concat([
    rpIdHash,
    flags,
    counter,
    aaguid,
    credLen,
    params.credentialId,
    coseBuf,
  ]);

  const attObj = encodeCbor(
    new Map<unknown, unknown>([
      ["fmt", "none"],
      ["authData", authData],
      ["attStmt", new Map()],
    ]),
  );

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: "webauthn.create",
      challenge: params.challenge,
      origin: params.origin,
    }),
    "utf8",
  );

  return {
    privateKey,
    attestationObject: attObj.toString("base64url"),
    clientDataJSON: clientDataJSON.toString("base64url"),
  };
}

function buildAssertionFixture(params: {
  rpId: string;
  origin: string;
  challenge: string;
  counter: number;
  privateKey: crypto.KeyObject;
}) {
  const rpIdHash = crypto.createHash("sha256").update(params.rpId).digest();
  const flags = Buffer.from([0x05]); // UP + UV
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(params.counter, 0);
  const authData = Buffer.concat([rpIdHash, flags, counterBuf]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge: params.challenge,
      origin: params.origin,
    }),
    "utf8",
  );
  const clientHash = crypto
    .createHash("sha256")
    .update(clientDataJSON)
    .digest();
  const signature = crypto.sign(
    "sha256",
    Buffer.concat([authData, clientHash]),
    params.privateKey,
  );

  return {
    authenticatorData: authData.toString("base64url"),
    clientDataJSON: clientDataJSON.toString("base64url"),
    signature: signature.toString("base64url"),
  };
}

function extractCookieValue(setCookieHeader: string): string {
  const pair = setCookieHeader.split(";")[0]!;
  return decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
}

describe("Passkey (WebAuthn) native registration & login verification", () => {
  it("completes ES256 registration & login and rejects replay, wrong origin, and counter rollback", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const passwordHash = await hashPassword("strong-admin-pass-123");
      const admin = db
        .insert(user)
        .values({
          username: "admin",
          passwordHash,
          displayName: "Admin",
          isAdmin: true,
        })
        .returning()
        .get()!;

      const passkeys = createPasskeyService(db);
      expect(passkeys.hasAnyEnrolled()).toBe(false);

      const rpId = "blog.example.com";
      const origin = "https://blog.example.com";
      const allowedOrigins = new Set([origin]);

      const regStart = passkeys.beginRegistration({
        userId: admin.id,
        username: admin.username,
        displayName: admin.displayName,
        rpId,
        rpName: "Folio",
      });
      const regCookieVal = extractCookieValue(regStart.cookie);
      const credIdBuf = crypto.randomBytes(32);

      const regFixture = buildEs256RegistrationFixture({
        rpId,
        origin,
        challenge: regStart.options.challenge,
        credentialId: credIdBuf,
      });

      const enrolled = passkeys.finishRegistration({
        userId: admin.id,
        label: "MacBook Touch ID",
        attestationObject: regFixture.attestationObject,
        clientDataJSON: regFixture.clientDataJSON,
        transports: ["internal"],
        challengeCookieRaw: regCookieVal,
        allowedOrigins,
      });

      expect(enrolled.label).toBe("MacBook Touch ID");
      expect(enrolled.coseAlg).toBe(-7);
      expect(passkeys.hasAnyEnrolled()).toBe(true);

      // Replaying the same registration challenge must fail
      expect(() =>
        passkeys.finishRegistration({
          userId: admin.id,
          label: "Replay",
          attestationObject: regFixture.attestationObject,
          clientDataJSON: regFixture.clientDataJSON,
          challengeCookieRaw: regCookieVal,
          allowedOrigins,
        }),
      ).toThrow();

      // Successful login with advancing counter (1 -> 2)
      const authStart = passkeys.beginAuthentication(rpId);
      const authCookieVal = extractCookieValue(authStart.cookie);
      const assertion = buildAssertionFixture({
        rpId,
        origin,
        challenge: authStart.options.challenge,
        counter: 2,
        privateKey: regFixture.privateKey,
      });

      const loggedIn = await passkeys.finishAuthentication({
        credentialId: enrolled.credentialId,
        authenticatorData: assertion.authenticatorData,
        clientDataJSON: assertion.clientDataJSON,
        signature: assertion.signature,
        challengeCookieRaw: authCookieVal,
        allowedOrigins,
      });
      expect(loggedIn.token.length).toBeGreaterThan(20);
      expect(loggedIn.user.username).toBe("admin");

      // Counter rollback (2 -> 2) must be rejected
      const authRollback = passkeys.beginAuthentication(rpId);
      const rollbackAssertion = buildAssertionFixture({
        rpId,
        origin,
        challenge: authRollback.options.challenge,
        counter: 2,
        privateKey: regFixture.privateKey,
      });
      await expect(
        passkeys.finishAuthentication({
          credentialId: enrolled.credentialId,
          authenticatorData: rollbackAssertion.authenticatorData,
          clientDataJSON: rollbackAssertion.clientDataJSON,
          signature: rollbackAssertion.signature,
          challengeCookieRaw: extractCookieValue(authRollback.cookie),
          allowedOrigins,
        }),
      ).rejects.toThrow();

      // Wrong origin must be rejected
      const authBadOrigin = passkeys.beginAuthentication(rpId);
      const badOriginAssertion = buildAssertionFixture({
        rpId,
        origin: "https://phishing.example.com",
        challenge: authBadOrigin.options.challenge,
        counter: 3,
        privateKey: regFixture.privateKey,
      });
      await expect(
        passkeys.finishAuthentication({
          credentialId: enrolled.credentialId,
          authenticatorData: badOriginAssertion.authenticatorData,
          clientDataJSON: badOriginAssertion.clientDataJSON,
          signature: badOriginAssertion.signature,
          challengeCookieRaw: extractCookieValue(authBadOrigin.cookie),
          allowedOrigins,
        }),
      ).rejects.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
