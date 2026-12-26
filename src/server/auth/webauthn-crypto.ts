import "server-only";
import crypto from "node:crypto";

/**
 * Compact RFC 8949 CBOR decoder covering all WebAuthn attestationObject and
 * COSE public key structures without third-party dependencies.
 */
class CborReader {
  private offset = 0;
  constructor(private readonly buf: Buffer) {}

  read(depth = 0): unknown {
    if (depth > 16) throw new Error("CBOR nesting too deep");
    if (this.offset >= this.buf.length) throw new Error("Unexpected CBOR EOF");
    const initial = this.buf[this.offset++]!;
    const major = initial >> 5;
    const add = initial & 0x1f;

    const readUint = (info: number): number => {
      if (info < 24) return info;
      if (info === 24) {
        this.ensure(1);
        return this.buf[this.offset++]!;
      }
      if (info === 25) {
        this.ensure(2);
        const v = this.buf.readUInt16BE(this.offset);
        this.offset += 2;
        return v;
      }
      if (info === 26) {
        this.ensure(4);
        const v = this.buf.readUInt32BE(this.offset);
        this.offset += 4;
        return v;
      }
      if (info === 27) {
        this.ensure(8);
        const v = Number(this.buf.readBigUInt64BE(this.offset));
        this.offset += 8;
        return v;
      }
      throw new Error(`Unsupported CBOR length info: ${info}`);
    };

    switch (major) {
      case 0:
        return readUint(add);
      case 1:
        return -1 - readUint(add);
      case 2: {
        const len = readUint(add);
        this.ensure(len);
        const slice = this.buf.subarray(this.offset, this.offset + len);
        this.offset += len;
        return Buffer.from(slice);
      }
      case 3: {
        const len = readUint(add);
        this.ensure(len);
        const str = this.buf.toString("utf8", this.offset, this.offset + len);
        this.offset += len;
        return str;
      }
      case 4: {
        const len = readUint(add);
        if (len > 1024) throw new Error("CBOR array too large");
        const arr: unknown[] = [];
        for (let i = 0; i < len; i++) arr.push(this.read(depth + 1));
        return arr;
      }
      case 5: {
        const len = readUint(add);
        if (len > 256) throw new Error("CBOR map too large");
        const map = new Map<unknown, unknown>();
        for (let i = 0; i < len; i++) {
          const k = this.read(depth + 1);
          const v = this.read(depth + 1);
          map.set(k, v);
        }
        return map;
      }
      case 6: {
        readUint(add);
        return this.read(depth + 1);
      }
      case 7: {
        if (add === 20) return false;
        if (add === 21) return true;
        if (add === 22) return null;
        if (add === 23) return undefined;
        throw new Error(`Unsupported CBOR simple value: ${add}`);
      }
      default:
        throw new Error(`Invalid CBOR major type: ${major}`);
    }
  }

  private ensure(n: number) {
    if (this.offset + n > this.buf.length) {
      throw new Error("Truncated CBOR buffer");
    }
  }
}

export function decodeCbor(buf: Buffer): unknown {
  return new CborReader(buf).read(0);
}

export function decodeBase64Url(input: string): Buffer {
  return Buffer.from(input, "base64url");
}

function formatAaguid(buf: Buffer): string {
  const hex = buf.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Converts a COSE CBOR public key map into a Node.js SPKI DER base64 string.
 * Supports ES256 (-7, P-256), RS256 (-257, RSA), and EdDSA (-8, Ed25519).
 */
export function coseKeyToSpki(coseMap: Map<unknown, unknown>): {
  spkiBase64: string;
  coseAlg: number;
} {
  const kty = coseMap.get(1);
  const alg = coseMap.get(3);
  if (typeof alg !== "number") {
    throw new Error("Missing COSE algorithm");
  }

  let keyObj: crypto.KeyObject;
  if (kty === 2 && alg === -7) {
    // EC2 P-256
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y)) {
      throw new Error("Invalid ES256 COSE key parameters");
    }
    keyObj = crypto.createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: x.toString("base64url"),
        y: y.toString("base64url"),
      },
      format: "jwk",
    });
  } else if (kty === 3 && alg === -257) {
    // RSA RS256
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error("Invalid RS256 COSE key parameters");
    }
    keyObj = crypto.createPublicKey({
      key: {
        kty: "RSA",
        n: n.toString("base64url"),
        e: e.toString("base64url"),
      },
      format: "jwk",
    });
  } else if (kty === 1 && alg === -8) {
    // OKP Ed25519
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    if (crv !== 6 || !Buffer.isBuffer(x)) {
      throw new Error("Invalid Ed25519 COSE key parameters");
    }
    keyObj = crypto.createPublicKey({
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: x.toString("base64url"),
      },
      format: "jwk",
    });
  } else {
    throw new Error(`Unsupported WebAuthn COSE algorithm: ${String(alg)}`);
  }

  const spkiDer = keyObj.export({ type: "spki", format: "der" });
  return { spkiBase64: Buffer.from(spkiDer).toString("base64"), coseAlg: alg };
}

export function verifyClientDataJson(params: {
  clientDataJSONB64Url: string;
  expectedType: "webauthn.create" | "webauthn.get";
  expectedChallenge: string;
  allowedOrigins: Set<string>;
}): Buffer {
  const clientDataBytes = decodeBase64Url(params.clientDataJSONB64Url);
  const parsed = JSON.parse(clientDataBytes.toString("utf8")) as {
    type?: unknown;
    challenge?: unknown;
    origin?: unknown;
  };
  if (parsed.type !== params.expectedType) {
    throw new Error("WebAuthn clientData type mismatch");
  }
  if (typeof parsed.challenge !== "string") {
    throw new Error("Missing WebAuthn challenge");
  }
  const a = Buffer.from(parsed.challenge, "utf8");
  const b = Buffer.from(params.expectedChallenge, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error("WebAuthn challenge mismatch");
  }
  if (
    typeof parsed.origin !== "string" ||
    !params.allowedOrigins.has(parsed.origin)
  ) {
    throw new Error(`WebAuthn origin not allowed: ${String(parsed.origin)}`);
  }
  return clientDataBytes;
}

export function parseAndVerifyRegistration(params: {
  attestationObjectB64Url: string;
  clientDataJSONB64Url: string;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: Set<string>;
}): {
  credentialId: string;
  publicKeySpki: string;
  coseAlg: number;
  counter: number;
  aaguid: string;
} {
  verifyClientDataJson({
    clientDataJSONB64Url: params.clientDataJSONB64Url,
    expectedType: "webauthn.create",
    expectedChallenge: params.expectedChallenge,
    allowedOrigins: params.allowedOrigins,
  });

  const attObj = decodeCbor(decodeBase64Url(params.attestationObjectB64Url));
  if (!(attObj instanceof Map)) {
    throw new Error("Invalid attestationObject CBOR");
  }
  const authData = attObj.get("authData");
  if (!Buffer.isBuffer(authData) || authData.length < 55) {
    throw new Error("Invalid authenticatorData length");
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedHash = crypto
    .createHash("sha256")
    .update(params.expectedRpId)
    .digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedHash)) {
    throw new Error("RP ID hash mismatch");
  }

  const flags = authData[32]!;
  const userPresent = (flags & 0x01) !== 0;
  const attestedCredentialData = (flags & 0x40) !== 0;
  if (!userPresent || !attestedCredentialData) {
    throw new Error("Authenticator did not provide attested credential data");
  }

  const counter = authData.readUInt32BE(33);
  const aaguid = formatAaguid(authData.subarray(37, 53));
  const credIdLen = authData.readUInt16BE(53);
  if (55 + credIdLen >= authData.length) {
    throw new Error("Truncated credential ID");
  }
  const credIdBuf = authData.subarray(55, 55 + credIdLen);
  const coseKeyBuf = authData.subarray(55 + credIdLen);
  const coseMap = decodeCbor(coseKeyBuf);
  if (!(coseMap instanceof Map)) {
    throw new Error("Invalid COSE public key CBOR");
  }

  const { spkiBase64, coseAlg } = coseKeyToSpki(coseMap);
  return {
    credentialId: credIdBuf.toString("base64url"),
    publicKeySpki: spkiBase64,
    coseAlg,
    counter,
    aaguid,
  };
}

export function verifyAuthenticationAssertion(params: {
  authenticatorDataB64Url: string;
  clientDataJSONB64Url: string;
  signatureB64Url: string;
  publicKeySpki: string;
  coseAlg: number;
  storedCounter: number;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: Set<string>;
}): { nextCounter: number } {
  const clientDataBytes = verifyClientDataJson({
    clientDataJSONB64Url: params.clientDataJSONB64Url,
    expectedType: "webauthn.get",
    expectedChallenge: params.expectedChallenge,
    allowedOrigins: params.allowedOrigins,
  });

  const authData = decodeBase64Url(params.authenticatorDataB64Url);
  if (authData.length < 37) {
    throw new Error("Invalid authenticatorData length");
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedHash = crypto
    .createHash("sha256")
    .update(params.expectedRpId)
    .digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedHash)) {
    throw new Error("RP ID hash mismatch");
  }

  const flags = authData[32]!;
  if ((flags & 0x01) === 0) {
    throw new Error("User presence flag not set");
  }

  const nextCounter = authData.readUInt32BE(33);
  // Per WebAuthn Level 2 §7.2: allow 0 -> 0 for synced passkeys, reject rollback/replay otherwise.
  if (
    (params.storedCounter > 0 || nextCounter > 0) &&
    nextCounter <= params.storedCounter
  ) {
    throw new Error("Passkey signature counter did not advance");
  }

  const clientDataHash = crypto
    .createHash("sha256")
    .update(clientDataBytes)
    .digest();
  const signedPayload = Buffer.concat([authData, clientDataHash]);
  const signatureBytes = decodeBase64Url(params.signatureB64Url);

  const keyObj = crypto.createPublicKey({
    key: Buffer.from(params.publicKeySpki, "base64"),
    format: "der",
    type: "spki",
  });

  const digestAlg =
    params.coseAlg === -8
      ? null
      : params.coseAlg === -7 || params.coseAlg === -257
        ? "sha256"
        : null;

  const valid = crypto.verify(
    digestAlg,
    signedPayload,
    keyObj,
    signatureBytes,
  );
  if (!valid) {
    throw new Error("Invalid Passkey cryptographic signature");
  }

  return { nextCounter };
}
