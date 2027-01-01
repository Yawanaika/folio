import "server-only";
import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import {
  assertPublicHostAndResolve,
  type PublicHostResolver,
  type ResolvedPublicHost,
} from "@/server/storage/public-ip";

export type SmtpSecurityMode = "starttls" | "tls" | "none";

export interface SmtpSendOptions {
  host: string;
  port: number;
  security: SmtpSecurityMode;
  username: string;
  password: string;
  fromAddress: string;
  fromName?: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  ehloDomain?: string;
  timeoutMs?: number;
  tlsRejectUnauthorized?: boolean;
  /** @internal Test-only DNS/socket target hook; never exposed to user input. */
  resolveHost?: PublicHostResolver;
}

export class SmtpError extends Error {
  readonly smtpCode?: number;

  constructor(message: string, smtpCode?: number) {
    super(message);
    this.name = "SmtpError";
    this.smtpCode = smtpCode;
  }
}

interface SmtpResponse {
  code: number;
  lines: string[];
}

const DEFAULT_SMTP_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_BUFFER_BYTES = 64 * 1024;

function assertSafeSingleLine(value: string, label: string): string {
  const trimmed = value.trim();
  if (/[\r\n\0]/.test(trimmed)) {
    throw new SmtpError(`${label} 包含非法控制字符`);
  }
  return trimmed;
}

export function extractBareEmail(raw: string): string {
  const clean = assertSafeSingleLine(raw, "邮箱地址");
  const angleMatch = /<([^<>]+)>/.exec(clean);
  const email = (angleMatch ? angleMatch[1]! : clean).trim();
  if (
    !email ||
    email.length > 254 ||
    /[\s<>(),;:"\\[\]\r\n\0]/.test(email) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new SmtpError(`无效的邮箱地址：${email || "(空)"}`);
  }
  return email;
}

export function validateSmtpHost(raw: string): string {
  const host = assertSafeSingleLine(raw, "SMTP 主机");
  if (
    !host ||
    host.length > 253 ||
    /[\s/\\:?@#]/.test(host) ||
    !/^[A-Za-z0-9._:\-[\]]+$/.test(host)
  ) {
    throw new SmtpError("SMTP 主机格式无效");
  }
  return host;
}

function encodeMimeWordUtf8(input: string): string {
  const clean = input.replace(/[\r\n\0]+/g, " ").trim();
  if (!clean) return "";
  // Pure printable ASCII needs no RFC 2047 encoding
  if (/^[\x20-\x7E]+$/.test(clean)) {
    return clean;
  }

  // Split by whole Unicode code points so multi-byte UTF-8 chars never split across encoded-words.
  // Each encoded-word stays well under the RFC 2047 75-char limit:
  // "=?UTF-8?B?" (10) + base64(<=36 bytes -> <=48 chars) + "?=" (2) = 60 chars.
  const chunks: string[] = [];
  let currentBytes: Buffer[] = [];
  let currentLen = 0;

  for (const char of clean) {
    const buf = Buffer.from(char, "utf8");
    if (currentLen + buf.length > 36 && currentBytes.length > 0) {
      chunks.push(`=?UTF-8?B?${Buffer.concat(currentBytes).toString("base64")}?=`);
      currentBytes = [];
      currentLen = 0;
    }
    currentBytes.push(buf);
    currentLen += buf.length;
  }
  if (currentBytes.length > 0) {
    chunks.push(`=?UTF-8?B?${Buffer.concat(currentBytes).toString("base64")}?=`);
  }
  return chunks.join("\r\n ");
}

function formatFromHeader(fromAddress: string, fromName?: string): string {
  const cleanName = (fromName ?? "")
    .replace(/[\r\n\0<>]/g, " ")
    .trim();
  if (!cleanName) return `<${fromAddress}>`;
  if (/^[\x20-\x7E]+$/.test(cleanName)) {
    const escaped = cleanName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `"${escaped}" <${fromAddress}>`;
  }
  return `${encodeMimeWordUtf8(cleanName)} <${fromAddress}>`;
}

function wrapBase64Lines(content: string): string {
  const b64 = Buffer.from(content, "utf8").toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join("\r\n");
}

function dotStuffSmtpBody(raw: string): string {
  // Normalize line endings to CRLF and dot-stuff lines starting with "." (RFC 5321 §4.5.2)
  const normalized = raw.replace(/\r?\n/g, "\r\n");
  return normalized
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

export function buildMimeMessage(params: {
  fromAddress: string;
  fromName?: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}): string {
  const domain = params.fromAddress.split("@")[1] || "localhost";
  const boundary = `----=_Folio_${crypto.randomBytes(12).toString("hex")}`;
  const messageId = `<${Date.now()}.${crypto.randomBytes(8).toString("hex")}@${domain}>`;
  const headers: string[] = [
    `From: ${formatFromHeader(params.fromAddress, params.fromName)}`,
    `To: <${params.to}>`,
    ...(params.replyTo ? [`Reply-To: <${params.replyTo}>`] : []),
    `Subject: ${encodeMimeWordUtf8(params.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  const body = [
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    wrapBase64Lines(params.text),
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    wrapBase64Lines(params.html),
    ``,
    `--${boundary}--`,
  ].join("\r\n");

  return `${headers.join("\r\n")}\r\n\r\n${body}`;
}

interface EhloCapabilities {
  starttls: boolean;
  authMechanisms: Set<string>;
}

function parseEhloCapabilities(lines: string[]): EhloCapabilities {
  let starttls = false;
  const authMechanisms = new Set<string>();

  for (const rawLine of lines.slice(1)) {
    const line = rawLine.trim().toUpperCase();
    if (line === "STARTTLS") {
      starttls = true;
    } else if (line.startsWith("AUTH ") || line.startsWith("AUTH=")) {
      const rest = line.slice(5).trim();
      for (const mech of rest.split(/\s+/)) {
        if (mech) authMechanisms.add(mech);
      }
    }
  }
  return { starttls, authMechanisms };
}

class SmtpSession {
  private socket: net.Socket | tls.TLSSocket;
  private buffer = "";
  private closed = false;
  private fatalError: Error | null = null;
  private pendingRead: {
    resolve: (res: SmtpResponse) => void;
    reject: (err: Error) => void;
  } | null = null;
  private currentCode: number | null = null;
  private currentLines: string[] = [];

  private readonly onData = (chunk: Buffer | string) => {
    const str = typeof chunk === "string" ? chunk : chunk.toString("utf8");
    if (this.buffer.length + str.length > MAX_RESPONSE_BUFFER_BYTES) {
      this.fail(new SmtpError("SMTP 服务端响应超出长度上限"));
      return;
    }
    this.buffer += str;
    this.drainBuffer();
  };

  private readonly onError = (err: Error) => {
    this.fail(new SmtpError(`SMTP 连接错误：${err.message}`));
  };

  private readonly onClose = () => {
    this.closed = true;
    if (this.pendingRead) {
      this.fail(new SmtpError("SMTP 连接被远端意外关闭"));
    }
  };

  constructor(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    this.attachListeners(socket);
  }

  private attachListeners(sock: net.Socket | tls.TLSSocket): void {
    sock.on("data", this.onData);
    sock.on("error", this.onError);
    sock.on("close", this.onClose);
  }

  private detachListeners(sock: net.Socket | tls.TLSSocket): void {
    sock.off("data", this.onData);
    sock.off("error", this.onError);
    sock.off("close", this.onClose);
  }

  private fail(err: Error): void {
    if (!this.fatalError) {
      this.fatalError = err;
    }
    const pending = this.pendingRead;
    this.pendingRead = null;
    if (pending) {
      pending.reject(this.fatalError);
    }
    this.destroy();
  }

  private drainBuffer(): void {
    if (!this.pendingRead) return;
    while (true) {
      const nlIdx = this.buffer.indexOf("\n");
      if (nlIdx === -1) return;

      const rawLine = this.buffer.slice(0, nlIdx).replace(/\r$/, "");
      this.buffer = this.buffer.slice(nlIdx + 1);

      const match = /^(\d{3})([ -])?(.*)$/.exec(rawLine);
      if (!match) {
        this.fail(
          new SmtpError(
            "目标服务器返回了非标准 SMTP 响应，请核对主机、端口与加密方式",
          ),
        );
        return;
      }

      const code = Number.parseInt(match[1]!, 10);
      const sep = match[2] ?? " ";
      const text = match[3] ?? "";

      if (this.currentCode === null) {
        this.currentCode = code;
      }
      this.currentLines.push(text);

      if (sep !== "-") {
        const res: SmtpResponse = {
          code,
          lines: this.currentLines,
        };
        this.currentCode = null;
        this.currentLines = [];
        const pending = this.pendingRead;
        this.pendingRead = null;
        pending.resolve(res);
        return;
      }
    }
  }

  readResponse(): Promise<SmtpResponse> {
    if (this.fatalError) {
      return Promise.reject(this.fatalError);
    }
    if (this.closed) {
      return Promise.reject(new SmtpError("SMTP 连接已关闭"));
    }
    return new Promise<SmtpResponse>((resolve, reject) => {
      this.pendingRead = { resolve, reject };
      this.drainBuffer();
    });
  }

  async writeRaw(payload: string): Promise<void> {
    if (this.fatalError) throw this.fatalError;
    if (this.closed || this.socket.destroyed) {
      throw new SmtpError("SMTP 连接已断开");
    }
    await new Promise<void>((resolve, reject) => {
      this.socket.write(payload, "utf8", (err) => {
        if (err) reject(new SmtpError("SMTP 连接写入失败"));
        else resolve();
      });
    });
  }

  async command(line: string, expectedCodes: number[], label: string): Promise<SmtpResponse> {
    await this.writeRaw(`${line}\r\n`);
    const res = await this.readResponse();
    if (!expectedCodes.includes(res.code)) {
      throw new SmtpError(`SMTP ${label} 失败 (${res.code})`, res.code);
    }
    return res;
  }

  async upgradeToTls(host: string, rejectUnauthorized: boolean): Promise<void> {
    if (this.buffer.length > 0) {
      throw new SmtpError("STARTTLS 升级前检测到未预期的明文缓冲数据，已中止连接");
    }
    const plainSocket = this.socket;
    this.detachListeners(plainSocket);

    const tlsSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const sock = tls.connect({
        socket: plainSocket,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized,
        minVersion: "TLSv1.2",
      });

      const onSecureConnect = () => {
        sock.off("error", onHandshakeError);
        resolve(sock);
      };
      const onHandshakeError = () => {
        sock.off("secureConnect", onSecureConnect);
        sock.destroy();
        reject(
          new SmtpError(
            "STARTTLS 握手失败，请确认服务器支持 TLS 1.2+ 且证书有效",
          ),
        );
      };

      sock.once("secureConnect", onSecureConnect);
      sock.once("error", onHandshakeError);
    });

    this.socket = tlsSocket;
    this.attachListeners(tlsSocket);
  }

  destroy(): void {
    this.closed = true;
    this.detachListeners(this.socket);
    if (!this.socket.destroyed) {
      this.socket.destroy();
    }
  }
}

function formatSmtpConnectError(err: Error): string {
  const code =
    "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  if (code === "ECONNREFUSED") {
    return "SMTP 服务器拒绝连接，请检查主机地址与端口";
  }
  if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT") {
    return "连接 SMTP 服务器超时，请检查端口与防火墙设置";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "无法解析 SMTP 服务器域名";
  }
  if (
    code.startsWith("ERR_TLS_") ||
    code.startsWith("CERT_") ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT"
  ) {
    return "SMTP TLS 证书校验失败，请检查服务器域名与加密模式";
  }
  return "无法连接到 SMTP 服务器，请检查主机、端口与网络连通性";
}

function openSocket(
  pinned: ResolvedPublicHost,
  port: number,
  security: SmtpSecurityMode,
  rejectUnauthorized: boolean,
  onCreated?: (sock: net.Socket | tls.TLSSocket) => void,
): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const isTls = security === "tls";
    const sock = isTls
      ? tls.connect({
          host: pinned.address,
          port,
          servername: net.isIP(pinned.host) ? undefined : pinned.host,
          rejectUnauthorized,
          minVersion: "TLSv1.2",
        })
      : net.connect({
          host: pinned.address,
          family: pinned.family,
          port,
        });

    onCreated?.(sock);

    const readyEvent = isTls ? "secureConnect" : "connect";
    const onReady = () => {
      sock.off("error", onErr);
      resolve(sock);
    };
    const onErr = (err: Error) => {
      sock.off(readyEvent, onReady);
      sock.destroy();
      reject(new SmtpError(formatSmtpConnectError(err)));
    };

    sock.once(readyEvent, onReady);
    sock.once("error", onErr);
  });
}

export async function sendSmtpMail(options: SmtpSendOptions): Promise<void> {
  const host = validateSmtpHost(options.host);
  const port = Math.trunc(options.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SmtpError("SMTP 端口必须在 1–65535 之间");
  }

  const fromAddress = extractBareEmail(options.fromAddress);
  const toAddress = extractBareEmail(options.to);
  const replyTo = options.replyTo?.trim()
    ? extractBareEmail(options.replyTo)
    : undefined;
  const username = options.username.trim();
  if (/[\r\n\0]/.test(username)) {
    throw new SmtpError("SMTP 用户名包含非法控制字符");
  }
  if (/[\r\n\0]/.test(options.password)) {
    throw new SmtpError("SMTP 密码包含非法控制字符");
  }

  const rawDomain = (options.ehloDomain || fromAddress.split("@")[1] || "localhost")
    .replace(/[^A-Za-z0-9.-]/g, "")
    .trim();
  const ehloDomain = rawDomain || "localhost";
  const timeoutMs = options.timeoutMs ?? DEFAULT_SMTP_TIMEOUT_MS;
  const rejectUnauthorized = options.tlsRejectUnauthorized ?? true;

  const state: {
    rawSock: net.Socket | tls.TLSSocket | null;
    session: SmtpSession | null;
    timedOut: boolean;
  } = {
    rawSock: null,
    session: null,
    timedOut: false,
  };
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    state.session?.destroy();
    if (state.rawSock && !state.rawSock.destroyed) {
      state.rawSock.destroy();
    }
  };

  const run = async () => {
    let pinned: ResolvedPublicHost;
    try {
      const resolveHost =
        options.resolveHost ??
        ((rawHost: string) =>
          assertPublicHostAndResolve(rawHost, { label: "SMTP 主机" }));
      pinned = await resolveHost(host);
    } catch (err) {
      throw new SmtpError(
        err instanceof Error ? err.message : "SMTP 主机校验失败",
      );
    }
    if (state.timedOut) return;

    const sock = await openSocket(
      pinned,
      port,
      options.security,
      rejectUnauthorized,
      (s) => {
        state.rawSock = s;
      },
    );
    if (state.timedOut) {
      sock.destroy();
      return;
    }
    const session = new SmtpSession(sock);
    state.session = session;

    const banner = await session.readResponse();
    if (banner.code !== 220) {
      throw new SmtpError(`SMTP 服务端拒绝连接 (${banner.code})`, banner.code);
    }

    let ehloRes = await session.command(`EHLO ${ehloDomain}`, [250], "EHLO");
    let caps = parseEhloCapabilities(ehloRes.lines);

    if (options.security === "starttls") {
      if (!caps.starttls) {
        throw new SmtpError(
          "SMTP 服务器未声明支持 STARTTLS，为保护凭据已中止连接（请核对端口或加密方式）",
        );
      }
      await session.command("STARTTLS", [220], "STARTTLS");
      await session.upgradeToTls(pinned.host, rejectUnauthorized);
      ehloRes = await session.command(`EHLO ${ehloDomain}`, [250], "EHLO(TLS)");
      caps = parseEhloCapabilities(ehloRes.lines);
    }

    if (username || options.password) {
      if (caps.authMechanisms.has("PLAIN")) {
        const token = Buffer.from(`\0${username}\0${options.password}`, "utf8").toString(
          "base64",
        );
        await session.command(`AUTH PLAIN ${token}`, [235], "认证(PLAIN)");
      } else if (caps.authMechanisms.has("LOGIN") || caps.authMechanisms.size === 0) {
        await session.command("AUTH LOGIN", [334], "认证(LOGIN)");
        await session.command(
          Buffer.from(username, "utf8").toString("base64"),
          [334],
          "认证用户名",
        );
        await session.command(
          Buffer.from(options.password, "utf8").toString("base64"),
          [235],
          "认证密码",
        );
      } else {
        throw new SmtpError(
          `SMTP 服务器仅支持不受支持的认证方式：${[...caps.authMechanisms].join(", ")}`,
        );
      }
    }

    await session.command(`MAIL FROM:<${fromAddress}>`, [250], "发件人(MAIL FROM)");
    await session.command(`RCPT TO:<${toAddress}>`, [250, 251], "收件人(RCPT TO)");
    await session.command("DATA", [354], "DATA");

    const mime = buildMimeMessage({
      fromAddress,
      fromName: options.fromName,
      to: toAddress,
      replyTo,
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
    const stuffed = dotStuffSmtpBody(mime);
    await session.writeRaw(`${stuffed}\r\n.\r\n`);
    const dataRes = await session.readResponse();
    if (dataRes.code !== 250) {
      throw new SmtpError(
        `SMTP 投递正文失败 (${dataRes.code})`,
        dataRes.code,
      );
    }

    // Best-effort graceful QUIT
    await session.command("QUIT", [221], "QUIT").catch(() => {});
  };

  const runPromise = run();
  // Prevent unhandled rejections if timeout fires while run() is mid-flight
  runPromise.catch(() => {});

  try {
    await Promise.race([
      runPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          state.timedOut = true;
          cleanup();
          reject(new SmtpError(`SMTP 发信超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    cleanup();
  }
}
