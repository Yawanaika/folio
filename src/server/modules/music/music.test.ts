import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { detectNeteaseTrial } from "./netease";
import {
  buildNeteaseCookieHint,
  decryptMusicSecret,
  encryptMusicSecret,
  normalizeNeteaseCookieInput,
} from "./secrets";
import { createMusicService } from "./service";

describe("music netease trial detection, secrets, and settings", () => {
  it("detects 30s and 45s VIP trial clips accurately while keeping full tracks", () => {
    expect(
      detectNeteaseTrial({
        urlItem: {
          url: "https://m801.music.126.net/trial30.mp3",
          time: 30040,
          fee: 1,
          freeTrialInfo: { start: 0, end: 30 },
        },
        trackFee: 1,
        trackDurationMs: 252335,
      }),
    ).toEqual({ isTrial: true, trialSeconds: 30 });

    expect(
      detectNeteaseTrial({
        urlItem: {
          url: "https://m801.music.126.net/trial45.mp3",
          time: 45035,
          fee: 1,
          freeTrialInfo: { start: 0, end: 45 },
        },
        trackFee: 1,
        trackDurationMs: 176466,
      }),
    ).toEqual({ isTrial: true, trialSeconds: 45 });

    // Defensive fallback when freeTrialInfo is omitted on a clearly truncated VIP clip
    expect(
      detectNeteaseTrial({
        urlItem: {
          url: "https://m801.music.126.net/truncated.mp3",
          time: 30040,
          fee: 1,
          freeTrialInfo: null,
        },
        trackFee: 1,
        trackDurationMs: 228902,
      }),
    ).toEqual({ isTrial: true, trialSeconds: 30 });

    // Full free track (including naturally short 78s track) must NOT be flagged
    expect(
      detectNeteaseTrial({
        urlItem: {
          url: "https://m801.music.126.net/full78.mp3",
          time: 78915,
          fee: 0,
          freeTrialInfo: null,
        },
        trackFee: 0,
        trackDurationMs: 78915,
      }),
    ).toEqual({ isTrial: false });
  });

  it("normalizes, masks, and encrypts/decrypts Netease MUSIC_U cookies safely", () => {
    const rawValue = "00B7A1C2D3E4F5G6H7I8J9";
    expect(normalizeNeteaseCookieInput(rawValue)).toBe(`MUSIC_U=${rawValue}`);

    const headerPaste =
      "Cookie: NMTID=abc; MUSIC_U=00B7A1C2D3E4F5G6H7I8J9; __csrf=deadbeef; os=pc";
    expect(normalizeNeteaseCookieInput(headerPaste)).toBe(
      "MUSIC_U=00B7A1C2D3E4F5G6H7I8J9; __csrf=deadbeef",
    );

    expect(buildNeteaseCookieHint(`MUSIC_U=${rawValue}`)).toBe("00B7••••I8J9");

    expect(() => normalizeNeteaseCookieInput("foo=bar; baz=1")).toThrow();

    const encrypted = encryptMusicSecret(`MUSIC_U=${rawValue}`);
    expect(encrypted).not.toContain(rawValue);
    expect(decryptMusicSecret(encrypted)).toBe(`MUSIC_U=${rawValue}`);
  });

  it("persists Netease trialPolicy & encrypted cookie and passes them to resolver", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const service = createMusicService(createDb(sqlite));

      // Empty DB read-only check does not mutate DB and reports unavailable
      expect(service.getPublicMusicAvailability()).toEqual({
        available: false,
        playlistTitle: "",
      });

      // Default Netease settings
      const initial = service.getNeteaseAdminSettings();
      expect(initial.trialPolicy).toBe("skip");
      expect(initial.hasCookie).toBe(false);
      expect(initial.cookieHint).toBe("");

      // Save cookie & mark policy
      const saved = service.saveNeteaseSettings({
        trialPolicy: "mark",
        cookie: "MUSIC_U=TestVipToken1234567890",
        clearCookie: false,
      });
      expect(saved.trialPolicy).toBe("mark");
      expect(saved.hasCookie).toBe(true);
      expect(saved.cookieHint).toBe("Test••••7890");
      expect(JSON.stringify(saved)).not.toContain("TestVipToken1234567890");

      service.saveConfig({
        mode: "netease",
        neteasePlaylistId: "472185445",
        neteaseSongIds: "",
      });

      expect(service.getPublicMusicAvailability().available).toBe(true);

      let receivedCookie: string | undefined;
      let receivedPolicy: string | undefined;
      await service.getPlayablePlaylist(async (params) => {
        receivedCookie = params.cookie;
        receivedPolicy = params.trialPolicy;
        return {
          songs: [],
          total: 0,
          skipped: 0,
          trialSkipped: 0,
          trialCount: 0,
          message: "",
        };
      });

      expect(receivedCookie).toBe("MUSIC_U=TestVipToken1234567890");
      expect(receivedPolicy).toBe("mark");

      // Clearing cookie reverts to anonymous
      const cleared = service.saveNeteaseSettings({
        trialPolicy: "skip",
        clearCookie: true,
      });
      expect(cleared.hasCookie).toBe(false);
      expect(cleared.cookieHint).toBe("");
      expect(cleared.trialPolicy).toBe("skip");
    } finally {
      sqlite.close();
    }
  });
});
