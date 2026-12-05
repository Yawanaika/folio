import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  deleteFromImagebed,
  isPublicIp,
  uploadToImagebed,
  type ImagebedTarget,
} from "./client";
import { normalizeImagebedBaseUrl } from "./contracts";
import { decryptImagebedSecret, encryptImagebedSecret } from "./secrets";
import { createImagebedService } from "./service";

const fakeTarget: ImagebedTarget = {
  baseUrl: "https://img.example.com",
  addresses: [{ address: "93.184.216.34", family: 4 }],
};

describe("CloudFlare-ImgBed module", () => {
  it("encrypts and decrypts secrets with AES-256-GCM and rejects tampering", () => {
    const enc = encryptImagebedSecret("my-super-secret-token");
    expect(enc.startsWith("enc:v1:")).toBe(true);
    expect(decryptImagebedSecret(enc)).toBe("my-super-secret-token");
    expect(() => decryptImagebedSecret(enc + "tampered")).toThrow();
  });

  it("blocks private IPs and invalid base URLs (SSRF protection)", () => {
    expect(isPublicIp("93.184.216.34")).toBe(true);
    expect(isPublicIp("127.0.0.1")).toBe(false);
    expect(isPublicIp("10.0.0.5")).toBe(false);
    expect(isPublicIp("192.168.1.1")).toBe(false);
    expect(isPublicIp("169.254.169.254")).toBe(false);
    expect(isPublicIp("::1")).toBe(false);

    expect(normalizeImagebedBaseUrl("https://img.example.com/")).toBe(
      "https://img.example.com",
    );
    expect(() =>
      normalizeImagebedBaseUrl("https://img.example.com/upload"),
    ).toThrow(/\/upload/);
    expect(() => normalizeImagebedBaseUrl("http://localhost:8080")).toThrow();
  });

  it("uploads via Bearer token and parses CloudFlare-ImgBed response", async () => {
    let capturedUrl = "";
    let capturedAuth = "";

    const result = await uploadToImagebed(
      {
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "cf-token-xyz",
        uploadChannel: "cfr2",
        channelName: "main-r2",
        uploadFolder: "folio/posts",
      },
      {
        filename: "demo.png",
        buffer: Buffer.from("pngdata"),
        contentType: "image/png",
      },
      async (req) => {
        capturedUrl = req.endpoint.toString();
        capturedAuth = String(req.headers.Authorization ?? "");
        return {
          status: 200,
          body: JSON.stringify([{ src: "/file/folio/posts/demo.png" }]),
        };
      },
      async () => fakeTarget,
    );

    expect(capturedAuth).toBe("Bearer cf-token-xyz");
    expect(capturedUrl).toContain("uploadChannel=cfr2");
    expect(capturedUrl).toContain("channelName=main-r2");
    expect(capturedUrl).toContain("uploadFolder=folio%2Fposts");
    expect(result).toEqual({
      url: "https://img.example.com/file/folio/posts/demo.png",
      remotePath: "folio/posts/demo.png",
    });
  });

  it("deletes remote image and treats 404 as idempotent", async () => {
    const okRes = await deleteFromImagebed(
      {
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "cf-token-xyz",
        uploadChannel: "default",
        channelName: "",
        uploadFolder: "",
      },
      "folio/posts/demo.png",
      async (req) => {
        expect(req.method).toBe("DELETE");
        expect(req.endpoint.pathname).toBe(
          "/api/manage/delete/folio/posts/demo.png",
        );
        return { status: 200, body: '{"success":true}' };
      },
      async () => fakeTarget,
    );
    expect(okRes).toEqual({ deleted: true, alreadyGone: false });

    const goneRes = await deleteFromImagebed(
      {
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "cf-token-xyz",
        uploadChannel: "default",
        channelName: "",
        uploadFolder: "",
      },
      "folio/posts/missing.png",
      async () => ({ status: 404, body: "" }),
      async () => fakeTarget,
    );
    expect(goneRes).toEqual({ deleted: false, alreadyGone: true });
  });

  it("persists encrypted settings in SQLite without exposing raw secrets", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createImagebedService(createDb(sqlite));

      const saved = service.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com/",
        authMode: "token",
        apiSecret: "secret-123",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
      });

      expect(saved.enabled).toBe(true);
      expect(saved.secretConfigured).toBe(true);
      expect(saved.baseUrl).toBe("https://img.example.com");

      const runtime = service.getRuntimeConfig();
      expect(runtime.apiSecret).toBe("secret-123");
    } finally {
      sqlite.close();
    }
  });
});
