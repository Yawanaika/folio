import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  deleteFromImagebed,
  isPublicIp,
  listFromImagebed,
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
    expect(isPublicIp("2606:4700:4700::1111")).toBe(true);
    expect(isPublicIp("127.0.0.1")).toBe(false);
    expect(isPublicIp("10.0.0.5")).toBe(false);
    expect(isPublicIp("192.168.1.1")).toBe(false);
    expect(isPublicIp("169.254.169.254")).toBe(false);
    expect(isPublicIp("::1")).toBe(false);
    expect(isPublicIp("2::1")).toBe(false);
    expect(isPublicIp("200::1")).toBe(false);
    expect(isPublicIp("2001:0db8::1")).toBe(false);
    expect(isPublicIp("::ffff:127.0.0.1")).toBe(false);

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
      expect(runtime.defaultBlur).toBe(false);

      const updated = service.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com/",
        authMode: "token",
        apiSecret: "",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
        defaultBlur: true,
      });
      expect(updated.defaultBlur).toBe(true);
      expect(service.getRuntimeConfig().defaultBlur).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("lists remote files across paginated indexed and fallback KV responses", async () => {
    const requestedUrls: string[] = [];
    const files = await listFromImagebed(
      {
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "cf-token-xyz",
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "",
      },
      { dir: "folio" },
      async (req) => {
        requestedUrls.push(req.endpoint.toString());
        const start = Number(req.endpoint.searchParams.get("start") ?? "0");
        if (start === 0) {
          return {
            status: 200,
            body: JSON.stringify({
              files: [
                {
                  name: "folio/a.png",
                  metadata: {
                    FileType: "image/png",
                    FileSizeBytes: 2048,
                    Width: 800,
                    Height: 600,
                    Channel: "CloudflareR2",
                    Directory: "folio/",
                    TimeStamp: 1710000000000,
                  },
                },
              ],
              totalCount: 2,
              returnedCount: 1,
              isIndexedResponse: true,
            }),
          };
        }
        return {
          status: 200,
          body: JSON.stringify({
            files: [
              {
                name: "folio/sub/b.mp4",
                metadata: {
                  FileSize: "1.50",
                  Channel: "TelegramNew",
                  TimeStamp: 1710000005,
                },
              },
            ],
            totalCount: 2,
            returnedCount: 1,
            isIndexedResponse: true,
          }),
        };
      },
      async () => fakeTarget,
    );

    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls[0]).toContain("dir=folio%2F");
    expect(files).toHaveLength(2);
    expect(files[0]).toMatchObject({
      remotePath: "folio/a.png",
      mime: "image/png",
      width: 800,
      height: 600,
      sizeBytes: 2048,
      uploadChannel: "cfr2",
      uploadFolder: "folio",
    });
    expect(files[1]).toMatchObject({
      remotePath: "folio/sub/b.mp4",
      mime: "video/mp4",
      sizeBytes: Math.round(1.5 * 1024 * 1024),
      uploadChannel: "telegram",
      uploadFolder: "folio/sub",
    });

    // Rejects authCode mode
    await expect(
      listFromImagebed(
        {
          baseUrl: "https://img.example.com",
          authMode: "authCode",
          apiSecret: "code-123",
          uploadChannel: "default",
          channelName: "",
          uploadFolder: "",
        },
        {},
        async () => ({ status: 200, body: "{}" }),
        async () => fakeTarget,
      ),
    ).rejects.toThrow(/API Token/);

    // Fallback KV response traverses subdirectories
    const kvFiles = await listFromImagebed(
      {
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "cf-token-xyz",
        uploadChannel: "default",
        channelName: "",
        uploadFolder: "",
      },
      {},
      async (req) => {
        const dir = req.endpoint.searchParams.get("dir") ?? "";
        if (!dir) {
          return {
            status: 200,
            body: JSON.stringify({
              files: [{ name: "root.webp", metadata: { FileSizeBytes: 512 } }],
              directories: ["nested"],
              isIndexedResponse: false,
            }),
          };
        }
        return {
          status: 200,
          body: JSON.stringify({
            files: [{ name: "nested/pic.jpg", metadata: { FileSizeBytes: 1024 } }],
            directories: [],
            isIndexedResponse: false,
          }),
        };
      },
      async () => fakeTarget,
    );
    expect(kvFiles.map((f) => f.remotePath)).toEqual([
      "root.webp",
      "nested/pic.jpg",
    ]);
  });
});
