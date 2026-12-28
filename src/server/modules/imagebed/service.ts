import "server-only";
import { eq } from "drizzle-orm";
import { invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { imagebedSetting } from "@/server/db/schema";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import { bumpMarkdownCacheRevision } from "@/server/markdown/cache";
import {
  IMAGEBED_CHANNELS,
  imagebedSettingsInput,
  normalizeImagebedBaseUrl,
  normalizePublicBaseUrl,
  type ImagebedRuntimeConfig,
  type ImagebedSettingsInput,
  type ImagebedSettingsView,
  type ImagebedUploadChannel,
} from "./contracts";
import { decryptImagebedSecret, encryptImagebedSecret } from "./secrets";

function parseChannel(value: string | undefined): ImagebedUploadChannel {
  if (
    value &&
    (IMAGEBED_CHANNELS as readonly string[]).includes(value)
  ) {
    return value as ImagebedUploadChannel;
  }
  return "default";
}

function loadEnvFallbackConfig(): ImagebedRuntimeConfig | null {
  if (!env.IMAGEBED_BASE_URL || !env.IMAGEBED_API_SECRET) return null;
  return {
    baseUrl: normalizeImagebedBaseUrl(env.IMAGEBED_BASE_URL),
    publicBaseUrl: env.IMAGEBED_PUBLIC_BASE_URL
      ? normalizePublicBaseUrl(env.IMAGEBED_PUBLIC_BASE_URL)
      : "",
    authMode: env.IMAGEBED_AUTH_MODE ?? "token",
    apiSecret: env.IMAGEBED_API_SECRET,
    uploadChannel: parseChannel(env.IMAGEBED_UPLOAD_CHANNEL),
    channelName: env.IMAGEBED_CHANNEL_NAME ?? "",
    uploadFolder: env.IMAGEBED_UPLOAD_FOLDER ?? "",
    defaultBlur: false,
    convertFormat: "original",
    convertQuality: 82,
  };
}

export function createImagebedService(db: AppDatabase) {
  function defaultRow(): typeof imagebedSetting.$inferSelect {
    return {
      id: 1,
      enabled: false,
      baseUrl: "",
      publicBaseUrl: "",
      authMode: "token",
      apiSecretEnc: "",
      uploadChannel: "default",
      channelName: "",
      uploadFolder: "",
      defaultBlur: false,
      convertFormat: "original",
      convertQuality: 82,
      updatedAt: new Date(0),
    };
  }

  function readRowOrDefault(): typeof imagebedSetting.$inferSelect {
    const row = db
      .select()
      .from(imagebedSetting)
      .where(eq(imagebedSetting.id, 1))
      .get();
    return row ?? defaultRow();
  }

  function ensureRow() {
    let row = db
      .select()
      .from(imagebedSetting)
      .where(eq(imagebedSetting.id, 1))
      .get();
    if (!row) {
      db.insert(imagebedSetting)
        .values({
          id: 1,
          enabled: false,
          baseUrl: "",
          publicBaseUrl: "",
          authMode: "token",
          apiSecretEnc: "",
          uploadChannel: "default",
          channelName: "",
          uploadFolder: "",
          defaultBlur: false,
          convertFormat: "original",
          convertQuality: 82,
        })
        .onConflictDoNothing()
        .run();
      row = db
        .select()
        .from(imagebedSetting)
        .where(eq(imagebedSetting.id, 1))
        .get();
    }
    if (!row) throw errors.internal("无法初始化图床配置");
    return row;
  }

  function toView(row: typeof imagebedSetting.$inferSelect): ImagebedSettingsView {
    const envFallback = loadEnvFallbackConfig();
    if (row.enabled && row.baseUrl && row.apiSecretEnc) {
      return {
        enabled: true,
        baseUrl: row.baseUrl,
        publicBaseUrl:
          row.publicBaseUrl ||
          (env.IMAGEBED_PUBLIC_BASE_URL
            ? normalizePublicBaseUrl(env.IMAGEBED_PUBLIC_BASE_URL)
            : ""),
        authMode: row.authMode,
        uploadChannel: parseChannel(row.uploadChannel),
        channelName: row.channelName,
        uploadFolder: row.uploadFolder,
        defaultBlur: row.defaultBlur,
        convertFormat: row.convertFormat ?? "original",
        convertQuality: row.convertQuality ?? 82,
        secretConfigured: true,
        source: "database",
      };
    }

    if (!row.enabled && !row.baseUrl && envFallback) {
      return {
        enabled: true,
        baseUrl: envFallback.baseUrl,
        publicBaseUrl: envFallback.publicBaseUrl ?? "",
        authMode: envFallback.authMode,
        uploadChannel: envFallback.uploadChannel,
        channelName: envFallback.channelName,
        uploadFolder: envFallback.uploadFolder,
        defaultBlur: row.defaultBlur,
        convertFormat: row.convertFormat ?? "original",
        convertQuality: row.convertQuality ?? 82,
        secretConfigured: true,
        source: "env",
      };
    }

    return {
      enabled: row.enabled,
      baseUrl: row.baseUrl,
      publicBaseUrl: row.publicBaseUrl,
      authMode: row.authMode,
      uploadChannel: parseChannel(row.uploadChannel),
      channelName: row.channelName,
      uploadFolder: row.uploadFolder,
      defaultBlur: row.defaultBlur,
      convertFormat: row.convertFormat ?? "original",
      convertQuality: row.convertQuality ?? 82,
      secretConfigured: row.apiSecretEnc.length > 0,
      source: row.baseUrl || row.apiSecretEnc ? "database" : "unconfigured",
    };
  }

  return {
    getSettings(): ImagebedSettingsView {
      return toView(readRowOrDefault());
    },

    saveSettings(rawInput: ImagebedSettingsInput): ImagebedSettingsView {
      const input = imagebedSettingsInput.parse(rawInput);
      const current = ensureRow();
      if (input.clearApiSecret && input.apiSecret) {
        throw errors.validation("清除密钥时不能同时提交新密钥");
      }

      const apiSecretEnc = input.clearApiSecret
        ? ""
        : input.apiSecret
          ? encryptImagebedSecret(input.apiSecret)
          : current.apiSecretEnc;

      const enabled = input.clearApiSecret ? false : input.enabled;
      const baseUrl = normalizeImagebedBaseUrl(input.baseUrl);
      const publicBaseUrl = normalizePublicBaseUrl(input.publicBaseUrl ?? "");

      if (enabled) {
        if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) {
          throw errors.validation(
            "请先配置至少 32 个字符的 AUTH_SECRET，再启用图床",
          );
        }
        if (!baseUrl || !apiSecretEnc) {
          throw errors.validation("启用图床前必须填写服务地址和 API 密钥");
        }
      }

      const updated = db
        .update(imagebedSetting)
        .set({
          enabled,
          baseUrl,
          publicBaseUrl,
          authMode: input.authMode,
          apiSecretEnc,
          uploadChannel: input.uploadChannel,
          channelName: input.channelName,
          uploadFolder: input.uploadFolder,
          defaultBlur: input.defaultBlur,
          convertFormat: input.convertFormat,
          convertQuality: input.convertQuality,
          updatedAt: new Date(),
        })
        .where(eq(imagebedSetting.id, 1))
        .returning()
        .get();

      if (!updated) throw errors.internal("保存图床配置失败");
      invalidateDbCache(db, ["media", "settings"]);
      bumpMarkdownCacheRevision();
      return toView(updated);
    },

    getRuntimeConfig(): ImagebedRuntimeConfig {
      const row = readRowOrDefault();
      if (row.enabled) {
        if (!row.baseUrl || !row.apiSecretEnc) {
          throw errors.conflict("图床已启用，但地址或密钥尚未配置完整");
        }
        return {
          baseUrl: normalizeImagebedBaseUrl(row.baseUrl),
          publicBaseUrl: row.publicBaseUrl
            ? normalizePublicBaseUrl(row.publicBaseUrl)
            : env.IMAGEBED_PUBLIC_BASE_URL
              ? normalizePublicBaseUrl(env.IMAGEBED_PUBLIC_BASE_URL)
              : "",
          authMode: row.authMode,
          apiSecret: decryptImagebedSecret(row.apiSecretEnc),
          uploadChannel: parseChannel(row.uploadChannel),
          channelName: row.channelName,
          uploadFolder: row.uploadFolder,
          defaultBlur: row.defaultBlur,
          convertFormat: row.convertFormat ?? "original",
          convertQuality: row.convertQuality ?? 82,
        };
      }

      const envFallback = loadEnvFallbackConfig();
      if (envFallback) {
        return {
          ...envFallback,
          defaultBlur: row.defaultBlur,
          convertFormat: row.convertFormat ?? "original",
          convertQuality: row.convertQuality ?? 82,
        };
      }

      throw errors.conflict(
        "尚未配置自建图床，请先在管理后台或环境变量中配置 CloudFlare-ImgBed",
      );
    },
  };
}
