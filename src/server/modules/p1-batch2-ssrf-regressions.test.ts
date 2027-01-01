import http from "node:http";
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createBackupService } from "@/server/modules/backup";
import {
  createCommentMailerStore,
  sendEmailWithDiagnostic,
} from "@/server/modules/comments/mailer";
import { sendSmtpMail, SmtpError } from "@/server/modules/comments/smtp-client";
import { assertPublicHostAndResolve } from "@/server/storage/public-ip";
import {
  r2HeadBucket,
  r2ListObjects,
  r2PutObject,
  type R2BackupConfig,
} from "@/server/storage/r2-client";

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (closers.length > 0) {
    const close = closers.pop()!;
    await close();
  }
});

describe("P1 Batch 2 SSRF, DNS-pinning, and response redaction regressions (#2)", () => {
  it("assertPublicHostAndResolve blocks loopback/private/local/mixed DNS and pins public IPs", async () => {
    for (const blocked of [
      "127.0.0.1",
      "localhost",
      "sub.localhost",
      "redis.internal",
      "printer.local",
      "169.254.169.254",
      "10.0.0.5",
      "172.16.0.1",
      "192.168.1.1",
      "[::1]",
      "::1",
    ]) {
      await expect(assertPublicHostAndResolve(blocked)).rejects.toThrow(
        /拒绝连接/,
      );
    }

    // DNS rebinding / private A record
    const privateLookup = (async () => [
      { address: "10.0.0.8", family: 4 },
    ]) as unknown as Parameters<typeof assertPublicHostAndResolve>[1] extends infer T
      ? T extends { lookupFn?: infer F }
        ? NonNullable<F>
        : never
      : never;

    await expect(
      assertPublicHostAndResolve("rebind.example.com", {
        lookupFn: privateLookup,
      }),
    ).rejects.toThrow(/非公网 IP/);

    // Mixed public + private DNS answer must also be rejected
    const mixedLookup = (async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]) as unknown as typeof privateLookup;

    await expect(
      assertPublicHostAndResolve("mixed.example.com", {
        lookupFn: mixedLookup,
      }),
    ).rejects.toThrow(/非公网 IP/);

    // Public-only DNS answer succeeds and pins address
    const publicLookup = (async () => [
      { address: "93.184.216.34", family: 4 },
    ]) as unknown as typeof privateLookup;

    await expect(
      assertPublicHostAndResolve("mail.example.com", {
        lookupFn: publicLookup,
      }),
    ).resolves.toEqual({
      host: "mail.example.com",
      address: "93.184.216.34",
      family: 4,
    });
  });

  it("SMTP blocks private/loopback targets and never echoes raw remote banners or responses", async () => {
    for (const host of ["127.0.0.1", "localhost", "169.254.169.254", "10.0.0.5"]) {
      await expect(
        sendSmtpMail({
          host,
          port: 25,
          security: "none",
          username: "u",
          password: "p",
          fromAddress: "a@example.com",
          to: "b@example.com",
          subject: "s",
          text: "t",
          html: "<p>t</p>",
        }),
      ).rejects.toThrow(/拒绝连接/);
    }

    // Fake non-SMTP service returning a secret banner (e.g. SSH/Redis oracle attempt)
    const nonSmtp = net.createServer((sock) => {
      sock.write("SSH-2.0-OpenSSH_SECRET_BANNER_ORACLE\r\n");
      sock.end();
    });
    await new Promise<void>((resolve) =>
      nonSmtp.listen(0, "127.0.0.1", () => resolve()),
    );
    closers.push(
      () => new Promise<void>((resolve) => nonSmtp.close(() => resolve())),
    );
    const nonSmtpPort = (nonSmtp.address() as net.AddressInfo).port;

    let caughtNonSmtp: unknown;
    try {
      await sendSmtpMail({
        host: "probe.example.test",
        port: nonSmtpPort,
        security: "none",
        username: "",
        password: "",
        fromAddress: "a@example.com",
        to: "b@example.com",
        subject: "s",
        text: "t",
        html: "<p>t</p>",
        resolveHost: async (h) => ({ host: h, address: "127.0.0.1", family: 4 }),
      });
    } catch (err) {
      caughtNonSmtp = err;
    }
    expect(caughtNonSmtp).toBeInstanceOf(SmtpError);
    expect((caughtNonSmtp as Error).message).not.toContain(
      "SECRET_BANNER_ORACLE",
    );

    // SMTP 554 error response must not echo secret text
    const rejectSmtp = net.createServer((sock) => {
      sock.write("554 SECRET_SMTP_BANNER_LEAK\r\n");
      sock.end();
    });
    await new Promise<void>((resolve) =>
      rejectSmtp.listen(0, "127.0.0.1", () => resolve()),
    );
    closers.push(
      () => new Promise<void>((resolve) => rejectSmtp.close(() => resolve())),
    );
    const rejectPort = (rejectSmtp.address() as net.AddressInfo).port;

    let caughtReject: unknown;
    try {
      await sendSmtpMail({
        host: "reject.example.test",
        port: rejectPort,
        security: "none",
        username: "",
        password: "",
        fromAddress: "a@example.com",
        to: "b@example.com",
        subject: "s",
        text: "t",
        html: "<p>t</p>",
        resolveHost: async (h) => ({ host: h, address: "127.0.0.1", family: 4 }),
      });
    } catch (err) {
      caughtReject = err;
    }
    expect(caughtReject).toBeInstanceOf(SmtpError);
    expect((caughtReject as Error).message).toContain("554");
    expect((caughtReject as Error).message).not.toContain(
      "SECRET_SMTP_BANNER_LEAK",
    );
  });

  it("Mailer store rejects private/local SMTP hosts and Webhook endpoints; Webhook blocks SSRF/redirects and redacts upstream bodies", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const store = createCommentMailerStore(db);

      for (const badEndpoint of [
        "http://127.0.0.1:8080/hook",
        "http://169.254.169.254/latest/meta-data",
        "http://localhost:9000/mail",
        "https://mailer.internal/send",
        "http://[::1]:3000/hook",
      ]) {
        expect(() =>
          store.update({
            emailEnabled: true,
            emailProvider: "webhook",
            emailEndpoint: badEndpoint,
            emailFrom: "noreply@example.com",
            emailFromName: "Folio",
            emailReplyTo: "",
          }),
        ).toThrow(/拒绝连接/);
      }

      for (const badSmtp of [
        "127.0.0.1",
        "localhost",
        "10.0.0.5",
        "smtp.internal",
        "169.254.169.254",
      ]) {
        expect(() =>
          store.update({
            emailEnabled: true,
            emailProvider: "smtp",
            emailEndpoint: "",
            emailFrom: "noreply@example.com",
            emailFromName: "Folio",
            emailReplyTo: "",
            smtpHost: badSmtp,
            smtpPort: 587,
            smtpSecurity: "starttls",
            smtpUser: "user",
          }),
        ).toThrow(/拒绝连接/);
      }
    } finally {
      sqlite.close();
    }

    // Runtime SSRF block on direct private URL
    const ssrfRes = await sendEmailWithDiagnostic(
      { to: "a@example.com", subject: "s", text: "t", html: "<p>t</p>" },
      {
        provider: "webhook",
        endpoint: "http://169.254.169.254/latest/meta-data/",
        apiKey: "k",
        from: "noreply@example.com",
      },
    );
    expect(ssrfRes.ok).toBe(false);
    if (!ssrfRes.ok) {
      expect(ssrfRes.error).toMatch(/拒绝连接/);
    }

    // Local HTTP server testing real pinned socket: redirect blocked + error body redacted & bounded
    const server = http.createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "http://127.0.0.1/secret" });
        res.end();
        return;
      }
      if (req.url === "/error") {
        res.writeHead(502, { "content-type": "text/plain" });
        res.end(`SECRET_INTERNAL_WEBHOOK_BODY_${"X".repeat(64 * 1024)}`);
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    closers.push(
      () => new Promise<void>((resolve) => server.close(() => resolve())),
    );
    const port = (server.address() as net.AddressInfo).port;
    const pinLocal = async (h: string) => ({
      host: h,
      address: "127.0.0.1",
      family: 4 as const,
    });

    const redirectRes = await sendEmailWithDiagnostic(
      { to: "a@example.com", subject: "s", text: "t", html: "<p>t</p>" },
      {
        provider: "webhook",
        endpoint: `http://webhook.example.test:${port}/redirect`,
        apiKey: "k",
        from: "noreply@example.com",
      },
      fetch,
      { resolveHost: pinLocal },
    );
    expect(redirectRes.ok).toBe(false);
    if (!redirectRes.ok) {
      expect(redirectRes.error).toContain("重定向");
    }

    const errRes = await sendEmailWithDiagnostic(
      { to: "a@example.com", subject: "s", text: "t", html: "<p>t</p>" },
      {
        provider: "webhook",
        endpoint: `http://webhook.example.test:${port}/error`,
        apiKey: "k",
        from: "noreply@example.com",
      },
      fetch,
      { resolveHost: pinLocal },
    );
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.error).toBe("邮件接口返回 HTTP 502");
      expect(errRes.error).not.toContain("SECRET_INTERNAL_WEBHOOK_BODY");
    }
  });

  it("R2 backup settings and client reject private/non-HTTPS endpoints and redact PutObject error bodies", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const backup = createBackupService(createDb(sqlite));

      for (const badEndpoint of [
        "https://127.0.0.1:9000",
        "https://169.254.169.254",
        "https://localhost/r2",
        "https://minio.internal",
        "https://[::1]:9000",
      ]) {
        expect(() =>
          backup.updateSettings({
            enabled: false,
            accountId: "",
            endpoint: badEndpoint,
            bucket: "b",
            prefix: "folio-backups/",
            retentionDays: 30,
          }),
        ).toThrow(/拒绝连接/);
      }

      expect(() =>
        backup.updateSettings({
          enabled: false,
          accountId: "bad.account/id",
          endpoint: "",
          bucket: "b",
          prefix: "folio-backups/",
          retentionDays: 30,
        }),
      ).toThrow(/Account ID/);
    } finally {
      sqlite.close();
    }

    const baseCfg: R2BackupConfig = {
      endpoint: "https://127.0.0.1:9000",
      bucket: "folio",
      accessKeyId: "AK",
      secretAccessKey: "SK",
      prefix: "folio-backups/",
      retentionDays: 7,
    };

    await expect(r2HeadBucket(baseCfg)).rejects.toThrow(/拒绝连接/);
    await expect(
      r2ListObjects({ ...baseCfg, endpoint: "http://example.com" }),
    ).rejects.toThrow(/https:\/\//);

    // PutObject non-2xx must not echo upstream response body
    const mockFailFetch: typeof fetch = async () =>
      new Response("SECRET_R2_UPSTREAM_XML_LEAK", { status: 403 });
    let putErr: unknown;
    try {
      await r2PutObject(
        {
          ...baseCfg,
          endpoint: "https://test-account.r2.cloudflarestorage.com",
        },
        "folio-backups/test.db.gz",
        Buffer.from("bytes"),
        "application/gzip",
        mockFailFetch,
      );
    } catch (err) {
      putErr = err;
    }
    expect(putErr).toBeInstanceOf(Error);
    expect((putErr as Error).message).toContain("HTTP 403");
    expect((putErr as Error).message).not.toContain(
      "SECRET_R2_UPSTREAM_XML_LEAK",
    );
  });
});
