import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createNewsletterService } from "@/server/modules/newsletter";
import { createSettingsService } from "@/server/modules/settings";
import {
  createCommentMailerStore,
  sendEmailWithDiagnostic,
} from "./mailer";
import { buildMimeMessage, sendSmtpMail, SmtpError } from "./smtp-client";

interface MockSmtpCapture {
  commands: string[];
  authPlainDecoded?: string;
  authLoginUser?: string;
  authLoginPass?: string;
  mailFrom?: string;
  rcptTo?: string;
  dataRaw: string;
}

interface MockSmtpServer {
  port: number;
  capture: MockSmtpCapture;
  close: () => Promise<void>;
}

async function startMockSmtpServer(options: {
  ehloCapabilities?: string[];
  rejectAuthCode?: number;
  rejectMailFromCode?: number;
}): Promise<MockSmtpServer> {
  const capture: MockSmtpCapture = { commands: [], dataRaw: "" };
  const caps = options.ehloCapabilities ?? ["PIPELINING", "AUTH PLAIN LOGIN"];

  const server = net.createServer((socket) => {
    let buf = "";
    let mode: "cmd" | "login-user" | "login-pass" | "data" = "cmd";

    socket.write("220 mock-oci-smtp.local ESMTP Ready\r\n");

    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");

      while (true) {
        if (mode === "data") {
          const endIdx = buf.indexOf("\r\n.\r\n");
          if (endIdx === -1) return;
          capture.dataRaw = buf.slice(0, endIdx);
          buf = buf.slice(endIdx + 5);
          mode = "cmd";
          socket.write("250 2.0.0 Ok: queued as mock-msg-1\r\n");
          continue;
        }

        const nl = buf.indexOf("\r\n");
        if (nl === -1) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);

        if (mode === "login-user") {
          capture.authLoginUser = Buffer.from(line, "base64").toString("utf8");
          mode = "login-pass";
          socket.write("334 UGFzc3dvcmQ6\r\n");
          continue;
        }
        if (mode === "login-pass") {
          capture.authLoginPass = Buffer.from(line, "base64").toString("utf8");
          mode = "cmd";
          if (options.rejectAuthCode) {
            socket.write(`${options.rejectAuthCode} 5.7.8 Authentication credentials invalid\r\n`);
          } else {
            socket.write("235 2.7.0 Authentication successful\r\n");
          }
          continue;
        }

        capture.commands.push(line);
        const upper = line.toUpperCase();

        if (upper.startsWith("EHLO ")) {
          const lines = [
            `250-mock-oci-smtp.local`,
            ...caps.map((cap, idx) =>
              idx === caps.length - 1 ? `250 ${cap}` : `250-${cap}`,
            ),
          ];
          socket.write(`${lines.join("\r\n")}\r\n`);
        } else if (upper.startsWith("AUTH PLAIN ")) {
          const b64 = line.slice("AUTH PLAIN ".length).trim();
          capture.authPlainDecoded = Buffer.from(b64, "base64").toString("utf8");
          if (options.rejectAuthCode) {
            socket.write(`${options.rejectAuthCode} 5.7.8 Authentication failed\r\n`);
          } else {
            socket.write("235 2.7.0 Authentication successful\r\n");
          }
        } else if (upper === "AUTH LOGIN") {
          mode = "login-user";
          socket.write("334 VXNlcm5hbWU6\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          capture.mailFrom = line.slice("MAIL FROM:".length).trim();
          if (options.rejectMailFromCode) {
            socket.write(`${options.rejectMailFromCode} 5.7.1 Sender not approved\r\n`);
          } else {
            socket.write("250 2.1.0 Ok\r\n");
          }
        } else if (upper.startsWith("RCPT TO:")) {
          capture.rcptTo = line.slice("RCPT TO:".length).trim();
          socket.write("250 2.1.5 Ok\r\n");
        } else if (upper === "DATA") {
          mode = "data";
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 2.0.0 Bye\r\n");
          socket.end();
        } else {
          socket.write("502 Command not implemented\r\n");
        }
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind mock SMTP server");
  }

  return {
    port: addr.port,
    capture,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

const activeServers: MockSmtpServer[] = [];

const resolveLocalMockHost = async (rawHost: string) => ({
  host: rawHost,
  address: "127.0.0.1",
  family: 4 as const,
});

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await srv.close();
  }
});

describe("Native SMTP mail client and mailer integration", () => {
  it("delivers UTF-8 multipart mail over SMTP with AUTH PLAIN", async () => {
    const srv = await startMockSmtpServer({
      ehloCapabilities: ["SIZE 20971520", "AUTH PLAIN LOGIN"],
    });
    activeServers.push(srv);

    await sendSmtpMail({
      host: "mock-smtp.example.test",
      port: srv.port,
      security: "none",
      username: "ocid1.user.oc1..testuser",
      password: "super-secret-smtp-password",
      fromAddress: "noreply@example.com",
      fromName: "木樨书房",
      to: "reader@example.com",
      replyTo: "me@example.com",
      subject: "[木樨书房] 请确认你的文章订阅",
      text: "第一行\n.以点开头的行\n正文内容",
      html: "<p>欢迎订阅<strong>木樨书房</strong></p>",
      resolveHost: resolveLocalMockHost,
    });

    expect(srv.capture.authPlainDecoded).toBe(
      "\0ocid1.user.oc1..testuser\0super-secret-smtp-password",
    );
    expect(srv.capture.mailFrom).toBe("<noreply@example.com>");
    expect(srv.capture.rcptTo).toBe("<reader@example.com>");
    expect(srv.capture.dataRaw).toContain("Reply-To: <me@example.com>");
    expect(srv.capture.dataRaw).toContain("=?UTF-8?B?");
    expect(srv.capture.dataRaw).toContain("multipart/alternative");

    // Verify base64-encoded UTF-8 parts decode cleanly
    const expectedTextB64 = Buffer.from(
      "第一行\n.以点开头的行\n正文内容",
      "utf8",
    ).toString("base64");
    expect(srv.capture.dataRaw.replace(/\r\n/g, "")).toContain(expectedTextB64);
  });

  it("falls back to AUTH LOGIN when server only advertises LOGIN", async () => {
    const srv = await startMockSmtpServer({
      ehloCapabilities: ["AUTH LOGIN"],
    });
    activeServers.push(srv);

    await sendSmtpMail({
      host: "mock-smtp.example.test",
      port: srv.port,
      security: "none",
      username: "oci-login-user",
      password: "oci-login-pass",
      fromAddress: "noreply@example.com",
      to: "reader@example.com",
      subject: "Hello SMTP LOGIN",
      text: "plain body",
      html: "<p>html body</p>",
      resolveHost: resolveLocalMockHost,
    });

    expect(srv.capture.authLoginUser).toBe("oci-login-user");
    expect(srv.capture.authLoginPass).toBe("oci-login-pass");
    expect(srv.capture.rcptTo).toBe("<reader@example.com>");
  });

  it("refuses downgrade when starttls is required but server does not advertise STARTTLS", async () => {
    const srv = await startMockSmtpServer({
      ehloCapabilities: ["AUTH PLAIN LOGIN"],
    });
    activeServers.push(srv);

    await expect(
      sendSmtpMail({
        host: "mock-smtp.example.test",
        port: srv.port,
        security: "starttls",
        username: "user",
        password: "secret-must-not-be-sent",
        fromAddress: "noreply@example.com",
        to: "reader@example.com",
        subject: "Should abort before AUTH",
        text: "body",
        html: "<p>body</p>",
        resolveHost: resolveLocalMockHost,
      }),
    ).rejects.toThrow(/STARTTLS/);

    // Ensure AUTH was never attempted over plaintext
    expect(
      srv.capture.commands.some((c) => c.toUpperCase().startsWith("AUTH")),
    ).toBe(false);
    expect(srv.capture.authPlainDecoded).toBeUndefined();
  });

  it("returns diagnostic SMTP errors without leaking passwords", async () => {
    const srv = await startMockSmtpServer({
      ehloCapabilities: ["AUTH PLAIN"],
      rejectAuthCode: 535,
    });
    activeServers.push(srv);

    const secretPass = "top-secret-password-999";
    const result = await sendEmailWithDiagnostic(
      {
        to: "reader@example.com",
        subject: "Test",
        text: "body",
        html: "<p>body</p>",
      },
      {
        provider: "smtp",
        host: "mock-smtp.example.test",
        port: srv.port,
        security: "none",
        username: "user",
        password: secretPass,
        from: "Folio <noreply@example.com>",
        fromAddress: "noreply@example.com",
        fromName: "Folio",
      },
      fetch,
      { resolveHost: resolveLocalMockHost },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("535");
      expect(result.error).not.toContain(secretPass);
    }
  });

  it("persists encrypted SMTP config in mailer store and delivers Newsletter double opt-in via SMTP", async () => {
    const srv = await startMockSmtpServer({
      ehloCapabilities: ["AUTH PLAIN"],
    });
    activeServers.push(srv);

    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      createSettingsService(db).upsertMany({
        settings: { "site.title": "云端书房" },
      });

      const store = createCommentMailerStore(db);
      const view = store.update({
        emailEnabled: true,
        emailProvider: "smtp",
        emailEndpoint: "",
        emailApiKey: "oci-smtp-secret-token",
        emailFrom: "noreply@example.com",
        emailFromName: "云端书房",
        emailReplyTo: "cf-route@example.com",
        smtpHost: "mock-smtp.example.test",
        smtpPort: srv.port,
        smtpSecurity: "none",
        smtpUser: "ocid1.user.oc1..demo",
      });

      expect(view.emailProvider).toBe("smtp");
      expect(view.emailApiKeyConfigured).toBe(true);
      expect(view.smtpHost).toBe("mock-smtp.example.test");
      expect(view.smtpPort).toBe(srv.port);
      expect(view.smtpUser).toBe("ocid1.user.oc1..demo");

      const newsletter = createNewsletterService(db);
      const subRes = await newsletter.subscribe(
        {
          email: "subscriber@example.com",
          honeypot: "",
        },
        fetch,
        { resolveHost: resolveLocalMockHost },
      );
      expect(subRes.status).toBe("pending");
      expect(srv.capture.rcptTo).toBe("<subscriber@example.com>");
      expect(srv.capture.dataRaw).toContain("Reply-To: <cf-route@example.com>");
    } finally {
      sqlite.close();
    }
  });

  it("rejects header injection attempts and builds valid RFC 2047 MIME headers", async () => {
    await expect(
      sendSmtpMail({
        host: "127.0.0.1",
        port: 587,
        security: "none",
        username: "u",
        password: "p",
        fromAddress: "a@b.com\r\nBcc: evil@attacker.com",
        to: "c@d.com",
        subject: "test",
        text: "t",
        html: "<p>t</p>",
      }),
    ).rejects.toThrow(SmtpError);

    const mime = buildMimeMessage({
      fromAddress: "noreply@example.com",
      fromName: "长中文站点名称测试书房",
      to: "user@example.com",
      replyTo: "reply@example.com",
      subject: "一段比较长的中文邮件标题用于验证多字节字符切分不会出现乱码问题",
      text: "你好世界",
      html: "<p>你好世界</p>",
    });
    expect(mime).toContain("From: =?UTF-8?B?");
    expect(mime).toContain("Reply-To: <reply@example.com>");
    // Ensure every RFC 2047 encoded-word in Subject decodes cleanly without replacement chars
    const encodedWords = [...mime.matchAll(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g)];
    expect(encodedWords.length).toBeGreaterThan(1);
    for (const m of encodedWords) {
      const decoded = Buffer.from(m[1]!, "base64").toString("utf8");
      expect(decoded).not.toContain("\uFFFD");
    }
  });
});
