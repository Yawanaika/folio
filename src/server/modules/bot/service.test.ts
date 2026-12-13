import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { signCommentWebhook } from "@/server/modules/comments/notify";
import { createSettingsService } from "@/server/modules/settings";
import { createBotService, testBotWebhookConnection } from "./service";

describe("bot settings module (encrypted admin config)", () => {
  const apiToken = "t".repeat(40);
  const webhookSecret = "w".repeat(40);

  it("defaults to disabled and does not push when unconfigured", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const bot = createBotService(db);

      const view = bot.getSettings();
      expect(view.enabled).toBe(false);
      expect(view.notifyOnComment).toBe(false);
      expect(view.webhookReady).toBe(false);
      expect(view.apiTokenConfigured).toBe(false);
      expect(view.webhookSecretConfigured).toBe(false);
      expect(view.source).toBe("unconfigured");

      expect(bot.getRuntimeApiToken()).toBeNull();
      expect(bot.getRuntimeWebhookConfig()).toBeNull();
    } finally {
      sqlite.close();
    }
  });

  it("encrypts secrets in site_setting, hides them from public settings, and supports toggling push off", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const bot = createBotService(db);
      const settings = createSettingsService(db);

      const saved = bot.saveSettings({
        enabled: true,
        apiToken,
        clearApiToken: false,
        notifyOnComment: true,
        webhookUrl: "http://doro-bot:8090/internal/webhooks/comment",
        webhookSecret,
        clearWebhookSecret: false,
      });

      expect(saved.enabled).toBe(true);
      expect(saved.apiTokenConfigured).toBe(true);
      expect(saved.notifyOnComment).toBe(true);
      expect(saved.webhookSecretConfigured).toBe(true);
      expect(saved.webhookReady).toBe(true);
      expect(saved.source).toBe("database");

      expect(bot.getRuntimeApiToken()).toBe(apiToken);
      expect(bot.getRuntimeWebhookConfig()).toEqual({
        url: "http://doro-bot:8090/internal/webhooks/comment",
        secret: webhookSecret,
      });

      // Public settings must never leak private.bot.integration
      const publicJson = JSON.stringify(settings.getPublic());
      expect(publicJson).not.toContain(apiToken);
      expect(publicJson).not.toContain(webhookSecret);
      expect(publicJson).not.toContain("doro-bot:8090");

      // Turning off comment push stops webhook delivery while keeping Bot API token active
      const pushOff = bot.saveSettings({
        enabled: true,
        apiToken: "",
        clearApiToken: false,
        notifyOnComment: false,
        webhookUrl: "http://doro-bot:8090/internal/webhooks/comment",
        webhookSecret: "",
        clearWebhookSecret: false,
      });
      expect(pushOff.apiTokenConfigured).toBe(true);
      expect(pushOff.webhookReady).toBe(false);
      expect(bot.getRuntimeApiToken()).toBe(apiToken);
      expect(bot.getRuntimeWebhookConfig()).toBeNull();

      // Clearing secrets removes stored encrypted values
      const cleared = bot.saveSettings({
        enabled: false,
        apiToken: "",
        clearApiToken: true,
        notifyOnComment: false,
        webhookUrl: "",
        webhookSecret: "",
        clearWebhookSecret: true,
      });
      expect(cleared.apiTokenConfigured).toBe(false);
      expect(cleared.webhookSecretConfigured).toBe(false);
      expect(bot.getRuntimeApiToken()).toBeNull();
      expect(bot.getRuntimeWebhookConfig()).toBeNull();
    } finally {
      sqlite.close();
    }
  });

  it("validates minimum secret length and requires webhook URL + secret when enabling comment push", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const bot = createBotService(createDb(sqlite));

      expect(() =>
        bot.saveSettings({
          enabled: true,
          apiToken: "too-short",
          clearApiToken: false,
          notifyOnComment: false,
          webhookUrl: "",
          webhookSecret: "",
          clearWebhookSecret: false,
        }),
      ).toThrow(/32/);

      expect(() =>
        bot.saveSettings({
          enabled: true,
          apiToken,
          clearApiToken: false,
          notifyOnComment: true,
          webhookUrl: "",
          webhookSecret: "",
          clearWebhookSecret: false,
        }),
      ).toThrow(/Webhook/);
    } finally {
      sqlite.close();
    }
  });

  it("tests webhook connectivity with a signed ping event", async () => {
    let seenEvent = "";
    let seenSignature = "";
    let seenTimestamp = "";
    let seenBody = "";

    const okResult = await testBotWebhookConnection(
      {
        url: "http://doro-bot:8090/internal/webhooks/comment",
        secret: webhookSecret,
      },
      {
        fetcher: async (_input, init) => {
          const headers = new Headers(init?.headers);
          seenEvent = headers.get("x-folio-event") ?? "";
          seenSignature = headers.get("x-folio-signature") ?? "";
          seenTimestamp = headers.get("x-folio-timestamp") ?? "";
          seenBody = String(init?.body ?? "");
          return new Response(JSON.stringify({ ok: true, pong: true }), {
            status: 200,
          });
        },
      },
    );

    expect(okResult.ok).toBe(true);
    expect(seenEvent).toBe("ping");
    expect(seenSignature).toBe(
      signCommentWebhook(webhookSecret, Number(seenTimestamp), seenBody),
    );

    const badSigResult = await testBotWebhookConnection(
      {
        url: "http://doro-bot:8090/internal/webhooks/comment",
        secret: webhookSecret,
      },
      {
        fetcher: async () => new Response("unauthorized", { status: 401 }),
      },
    );
    expect(badSigResult.ok).toBe(false);
    expect(badSigResult.status).toBe(401);
  });
});
