import zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

const savedReadOnlyEnv = process.env.SITE_READ_ONLY;

afterEach(() => {
  if (savedReadOnlyEnv === undefined) delete process.env.SITE_READ_ONLY;
  else process.env.SITE_READ_ONLY = savedReadOnlyEnv;
  vi.resetModules();
  vi.clearAllMocks();
});

const MOCK_ADMIN = {
  id: 1,
  username: "admin",
  displayName: "站长",
  avatar: "",
  isAdmin: true,
  tokenVersion: 0,
};

describe("/api/admin/backup & /api/admin/backup/download routes", () => {
  it("rejects anonymous and Bot Bearer requests on GET/PUT/POST/download via requireAdminSession", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer valid-bot-token-should-be-denied" }),
    }));

    const backupRoute = await import("./route");
    const downloadRoute = await import("./download/route");

    const authHeaders = {
      origin: "https://blog.example.com",
      host: "blog.example.com",
      authorization: "Bearer valid-bot-token-should-be-denied",
      "content-type": "application/json",
    };

    expect(
      (
        await backupRoute.GET(
          new Request("https://blog.example.com/api/admin/backup", {
            headers: authHeaders,
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await backupRoute.PUT(
          new Request("https://blog.example.com/api/admin/backup", {
            method: "PUT",
            headers: authHeaders,
            body: JSON.stringify({ enabled: false }),
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await backupRoute.POST(
          new Request("https://blog.example.com/api/admin/backup", {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ action: "test_r2" }),
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await downloadRoute.GET(
          new Request("https://blog.example.com/api/admin/backup/download", {
            headers: authHeaders,
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("enforces same-origin CSRF check, read-only guard on PUT, and allows emergency POST/download under read-only", async () => {
    const getSettings = vi.fn().mockReturnValue({
      enabled: true,
      source: "database",
      bucket: "b1",
    });
    const listRemoteBackups = vi
      .fn()
      .mockRejectedValueOnce(new Error("r2 timeout"))
      .mockResolvedValueOnce([{ key: "folio-1.db.gz", size: 100 }]);
    const updateSettings = vi.fn().mockReturnValue({ enabled: true, bucket: "b2" });
    const testR2Connection = vi
      .fn()
      .mockResolvedValue({ ok: true, bucket: "b1", objectsCount: 1 });
    const triggerR2Backup = vi.fn().mockResolvedValue({
      dataKey: "folio-1.db.gz",
      metaKey: "folio-1.db.meta.json",
      uploadedBytes: 128,
      encrypted: false,
      prunedCount: 0,
      sha256: "a".repeat(64),
    });
    const gzBytes = zlib.gzipSync(Buffer.from("sqlite-snapshot-bytes"));
    const createDownloadableGzipSnapshot = vi.fn().mockResolvedValue({
      filename: "folio-2027-01-01.db.gz",
      buffer: gzBytes,
      sha256: "b".repeat(64),
      rawBytes: 21,
    });

    vi.doMock("@/server/auth/guard", () => ({
      requireAdminSession: vi.fn().mockResolvedValue(MOCK_ADMIN),
    }));
    vi.doMock("@/server/modules/backup", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/backup")>();
      return {
        ...actual,
        getBackupService: () => ({
          getSettings,
          listRemoteBackups,
          updateSettings,
          testR2Connection,
          triggerR2Backup,
          createDownloadableGzipSnapshot,
        }),
      };
    });

    const backupRoute = await import("./route");
    const downloadRoute = await import("./download/route");

    // Cross-origin PUT / POST rejected with 403
    const crossOriginPut = await backupRoute.PUT(
      new Request("https://blog.example.com/api/admin/backup", {
        method: "PUT",
        headers: {
          origin: "https://evil.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ enabled: false }),
      }),
    );
    expect(crossOriginPut.status).toBe(403);

    // GET ?listRemote=1 degrades gracefully to [] when remote listing fails
    const resListErr = await backupRoute.GET(
      new Request("https://blog.example.com/api/admin/backup?listRemote=1", {
        headers: { host: "blog.example.com" },
      }),
    );
    expect(resListErr.status).toBe(200);
    expect(await resListErr.json()).toMatchObject({
      bucket: "b1",
      remoteBackups: [],
    });

    const resListOk = await backupRoute.GET(
      new Request("https://blog.example.com/api/admin/backup?listRemote=1", {
        headers: { host: "blog.example.com" },
      }),
    );
    expect(await resListOk.json()).toMatchObject({
      remoteBackups: [{ key: "folio-1.db.gz", size: 100 }],
    });

    // Normal PUT updates settings
    const resPut = await backupRoute.PUT(
      new Request("https://blog.example.com/api/admin/backup", {
        method: "PUT",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ enabled: false, bucket: "b2" }),
      }),
    );
    expect(resPut.status).toBe(200);
    expect(updateSettings).toHaveBeenCalledTimes(1);

    // POST dispatches test_r2 and rejects unknown actions with 422
    const resTest = await backupRoute.POST(
      new Request("https://blog.example.com/api/admin/backup", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.50",
        },
        body: JSON.stringify({ action: "test_r2" }),
      }),
    );
    expect(resTest.status).toBe(200);
    expect(testR2Connection).toHaveBeenCalledTimes(1);

    const resBadAction = await backupRoute.POST(
      new Request("https://blog.example.com/api/admin/backup", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.51",
        },
        body: JSON.stringify({ action: "drop_all" }),
      }),
    );
    expect(resBadAction.status).toBe(422);

    // Read-only mode blocks PUT (503) while still allowing emergency sync_r2 and snapshot download
    const { env: routeEnv } = await import("@/server/env");
    routeEnv.SITE_READ_ONLY = true;
    try {
      const resRoPut = await backupRoute.PUT(
        new Request("https://blog.example.com/api/admin/backup", {
          method: "PUT",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify({ enabled: false }),
        }),
      );
      expect(resRoPut.status).toBe(503);

      const resRoSync = await backupRoute.POST(
        new Request("https://blog.example.com/api/admin/backup", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
            "x-real-ip": "203.0.113.52",
          },
          body: JSON.stringify({ action: "sync_r2" }),
        }),
      );
      expect(resRoSync.status).toBe(200);
      expect(triggerR2Backup).toHaveBeenCalledTimes(1);

      const resDownload = await downloadRoute.GET(
        new Request("https://blog.example.com/api/admin/backup/download", {
          headers: {
            host: "blog.example.com",
            "x-real-ip": "203.0.113.53",
          },
        }),
      );
      expect(resDownload.status).toBe(200);
      expect(resDownload.headers.get("content-type")).toBe("application/gzip");
      expect(resDownload.headers.get("content-disposition")).toContain(
        'filename="folio-2027-01-01.db.gz"',
      );
      expect(resDownload.headers.get("x-folio-backup-sha256")).toBe(
        "b".repeat(64),
      );
      expect(resDownload.headers.get("cache-control")).toBe("no-store");
      const raw = Buffer.from(await resDownload.arrayBuffer());
      expect(zlib.gunzipSync(raw).toString("utf8")).toBe(
        "sqlite-snapshot-bytes",
      );
    } finally {
      routeEnv.SITE_READ_ONLY = false;
    }
  });
});
