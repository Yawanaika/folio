import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { oauthAccount, user as userTable } from "@/server/db/schema";
import { createOAuthService } from "@/server/modules/oauth/service";
import { normalizeSteamIdentifier } from "./contracts";
import { createGamesService } from "./service";

describe("games module & multi-platform Steam sync service", () => {
  it("normalizes Steam vanity IDs, profile URLs, and SteamID64", () => {
    expect(normalizeSteamIdentifier("yawanaika")).toEqual({
      kind: "vanity",
      value: "yawanaika",
    });
    expect(
      normalizeSteamIdentifier("https://steamcommunity.com/id/yawanaika/"),
    ).toEqual({
      kind: "vanity",
      value: "yawanaika",
    });
    expect(normalizeSteamIdentifier("76561198012345678")).toEqual({
      kind: "steamid64",
      value: "76561198012345678",
    });
    expect(
      normalizeSteamIdentifier(
        "https://steamcommunity.com/profiles/76561198012345678/games",
      ),
    ).toEqual({
      kind: "steamid64",
      value: "76561198012345678",
    });
    expect(normalizeSteamIdentifier("   ")).toBeNull();
  });

  it("syncs latest hashed Store header (Warframe), Steam game badges, and achievement icons from bound admin Steam account", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      const admin = db
        .insert(userTable)
        .values({
          username: "admin",
          passwordHash: "hash",
          displayName: "站长",
          isAdmin: true,
        })
        .returning()
        .get()!;

      const now = new Date();
      db.insert(oauthAccount)
        .values({
          provider: "steam",
          providerUserId: "76561198012345678",
          username: "yawanaika",
          displayName: "Yaranaika",
          email: "",
          avatar: "https://avatars.steamstatic.com/test_full.jpg",
          profileUrl: "https://steamcommunity.com/id/yawanaika",
          bio: "",
          adminUserId: admin.id,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const oauth = createOAuthService(db, {
        siteUrl: "https://blog.example.com",
      });
      oauth.saveProviderSettings("steam", {
        enabled: true,
        clientId: "",
        clientSecret: "TEST_STEAM_WEB_API_KEY_1234567890",
        clearClientSecret: false,
        callbackUrl: "",
      });

      let fetchCalls = 0;
      const mockFetch: typeof fetch = async (input) => {
        fetchCalls += 1;
        const url = new URL(String(input));

        if (url.pathname.includes("GetPlayerSummaries")) {
          expect(url.searchParams.get("steamids")).toBe("76561198012345678");
          return Response.json({
            response: {
              players: [
                {
                  steamid: "76561198012345678",
                  personaname: "Yaranaika",
                  profileurl: "https://steamcommunity.com/id/yawanaika/",
                  avatarfull: "https://avatars.steamstatic.com/test_full.jpg",
                  personastate: 1,
                  gameextrainfo: "Warframe",
                  gameid: "230410",
                  timecreated: 1400000000,
                },
              ],
            },
          });
        }

        if (url.pathname.includes("GetBadges")) {
          return Response.json({
            response: {
              player_level: 64,
              player_xp: 22450,
              badges: [
                {
                  badgeid: 1,
                  appid: 230410,
                  level: 5,
                  completion_time: 1760000000,
                  xp: 500,
                  scarcity: 12000,
                  border_color: 0,
                },
                {
                  badgeid: 1,
                  appid: 230410,
                  level: 1,
                  completion_time: 1762000000,
                  xp: 100,
                  scarcity: 800,
                  border_color: 1,
                },
                {
                  badgeid: 13,
                  level: 12,
                  completion_time: 1750000000,
                  xp: 350,
                  scarcity: 500000,
                },
              ],
            },
          });
        }

        if (url.pathname.includes("GetRecentlyPlayedGames")) {
          return Response.json({
            response: {
              total_count: 2,
              games: [
                {
                  appid: 230410,
                  name: "Warframe",
                  playtime_2weeks: 640,
                  playtime_forever: 96000,
                  img_icon_url: "wficonhash",
                },
                {
                  appid: 105600,
                  name: "Terraria",
                  playtime_2weeks: 180,
                  playtime_forever: 35700,
                  img_icon_url: "terrariaicon",
                },
              ],
            },
          });
        }

        if (url.pathname.includes("GetOwnedGames")) {
          return Response.json({
            response: {
              game_count: 3,
              games: [
                {
                  appid: 230410,
                  name: "Warframe",
                  playtime_forever: 96000,
                  playtime_2weeks: 640,
                  rtime_last_played: 1765400000,
                  img_icon_url: "wficonhash",
                },
                {
                  appid: 105600,
                  name: "Terraria",
                  playtime_forever: 35700,
                  playtime_2weeks: 180,
                  rtime_last_played: 1765300000,
                  img_icon_url: "terrariaicon",
                },
                {
                  appid: 570,
                  name: "Dota 2",
                  playtime_forever: 450240,
                  rtime_last_played: 1760000000,
                  img_icon_url: "dotaicon",
                },
              ],
            },
          });
        }

        if (url.pathname.includes("IStoreBrowseService/GetItems")) {
          return Response.json({
            response: {
              store_items: [
                {
                  appid: 230410,
                  name: "Warframe",
                  assets: {
                    asset_url_format: "steam/apps/230410/${FILENAME}?t=1765400123",
                    header: "abcdef1234567890/header_schinese.jpg",
                  },
                },
              ],
            },
          });
        }

        if (url.pathname.includes("/api/appdetails")) {
          const appId = url.searchParams.get("appids");
          if (appId === "105600") {
            return Response.json({
              "105600": {
                success: true,
                data: {
                  name: "Terraria",
                  header_image:
                    "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/new_hash/header.jpg?t=1765000",
                },
              },
            });
          }
          return Response.json({});
        }

        if (url.pathname.includes("GetSchemaForGame")) {
          const appId = url.searchParams.get("appid");
          if (appId === "230410") {
            return Response.json({
              game: {
                availableGameStats: {
                  achievements: [
                    {
                      name: "WF_MR30",
                      displayName: "真正大师",
                      description: "达到精通段位 30",
                      icon: "http://media.steampowered.com/steamcommunity/public/images/apps/230410/mr30.jpg",
                    },
                  ],
                },
              },
            });
          }
          return Response.json({ game: {} });
        }

        if (url.pathname.includes("GetPlayerAchievements")) {
          const appId = url.searchParams.get("appid");
          if (appId === "230410") {
            return Response.json({
              playerstats: {
                success: true,
                achievements: [
                  {
                    apiname: "WF_MR30",
                    achieved: 1,
                    unlocktime: 1765350000,
                    name: "真正大师",
                  },
                  {
                    apiname: "WF_OTHER",
                    achieved: 0,
                    unlocktime: 0,
                    name: "未解锁",
                  },
                ],
              },
            });
          }
          if (appId === "105600") {
            return Response.json({
              playerstats: {
                success: true,
                achievements: [
                  {
                    apiname: "ACH_1",
                    achieved: 1,
                    unlocktime: 1765300000,
                    name: "伐木工",
                  },
                ],
              },
            });
          }
          return Response.json({ playerstats: { success: false } }, { status: 400 });
        }

        if (url.pathname.includes("/gamecards/")) {
          if (url.pathname.includes("/gamecards/230410") && !url.searchParams.get("border")) {
            return new Response(
              `<div class="badge_current">
                <div class="badge_info">
                  <div class="badge_info_image">
                    <img src="https://cdn.fastly.steamstatic.com/steamcommunity/public/images/items/230410/wf_lv5.png" class="badge_icon">
                  </div>
                  <div class="badge_info_description">
                    <div class="badge_info_title">Grand Master</div>
                    <div>等级 5，500 经验值</div>
                    <div class="badge_info_unlocked">解锁于：2025 年 10 月 1 日</div>
                  </div>
                </div>
              </div>`,
              { status: 200, headers: { "Content-Type": "text/html" } },
            );
          }
          return new Response('<div class="badge_current"><div class="badge_empty_circle"></div></div>', {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }

        throw new Error(`Unexpected fetch URL: ${url.toString()}`);
      };

      let currentNow = 1_765_410_000_000;
      const games = createGamesService(db, {
        fetchImpl: mockFetch,
        now: () => currentNow,
      });

      const view = await games.getPublicView({ allowSync: true });
      expect(view.steamConfigured).toBe(true);
      expect(view.steam?.profile.steamLevel).toBe(64);
      expect(view.steam?.profile.playerXp).toBe(22450);
      expect(view.steam?.stats.badgesCount).toBe(3);

      const wf = view.steam?.recentGames.find((g) => g.appId === 230410);
      expect(wf?.headerUrl).toBe(
        "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/230410/abcdef1234567890/header_schinese.jpg?t=1765400123",
      );
      expect(wf?.badges).toHaveLength(2);
      expect(wf?.badges[0]?.isFoil).toBe(true);
      expect(wf?.badges[1]?.level).toBe(5);
      expect(wf?.badges[1]?.xp).toBe(500);
      expect(wf?.badges[1]?.name).toBe("Grand Master");
      expect(wf?.badges[1]?.iconUrl).toBe(
        "https://cdn.fastly.steamstatic.com/steamcommunity/public/images/items/230410/wf_lv5.png",
      );
      expect(wf?.achievements?.unlocked).toBe(1);
      expect(wf?.achievements?.total).toBe(2);
      expect(wf?.achievements?.recentUnlocked[0]?.iconUrl).toBe(
        "https://media.steampowered.com/steamcommunity/public/images/apps/230410/mr30.jpg",
      );

      // Terraria resolved via appdetails fallback
      const terraria = view.steam?.recentGames.find((g) => g.appId === 105600);
      expect(terraria?.headerUrl).toContain("/105600/new_hash/header.jpg");
      expect(terraria?.achievements?.isPerfect).toBe(true);

      // Second read within TTL hits SQLite cache with zero extra upstream calls
      const callsAfterFirst = fetchCalls;
      currentNow += 60_000;
      const cachedView = await games.getPublicView({ allowSync: true });
      expect(fetchCalls).toBe(callsAfterFirst);
      expect(cachedView.steam?.profile.personaName).toBe("Yaranaika");
    } finally {
      sqlite.close();
    }
  });

  it("persists multi-platform games (mobile, pc, console) and filters hidden items on public view", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const games = createGamesService(db);

      const saved = games.saveConfig({
        title: "游戏藏馆",
        subtitle: "多平台游戏记录",
        defaultPlatformTab: "all",
        steamEnabled: false,
        steamSource: "custom",
        customSteamId: "yawanaika",
        autoSync: false,
        cacheTtlMinutes: 30,
        recentGamesLimit: 6,
        showAchievements: true,
        showBadges: true,
        gameNotes: [],
        games: [
          {
            id: "fgo-1",
            title: "Fate/Grand Order",
            platformGroup: "mobile",
            platformLabel: "iOS",
            status: "daily",
            region: "B服",
            progress: "御主 Lv.160 · 奏章 III",
            hoursPlayed: "6 年",
            badges: ["全图鉴", "满绊 20+"],
            rating: 5,
            coverUrl: "",
            note: "长期陪伴的剧本向手游",
            url: "",
            pinned: true,
            visible: true,
          },
          {
            id: "hidden-1",
            title: "未公开草稿游戏",
            platformGroup: "console",
            platformLabel: "Nintendo Switch",
            status: "backlog",
            region: "",
            progress: "",
            hoursPlayed: "",
            badges: [],
            rating: 0,
            coverUrl: "",
            note: "",
            url: "",
            pinned: false,
            visible: false,
          },
        ],
      });

      expect(saved.games).toHaveLength(2);
      const pub = await games.getPublicView({ allowSync: false });
      expect(pub.config.games).toHaveLength(1);
      expect(pub.config.games[0]?.title).toBe("Fate/Grand Order");
      expect(pub.config.games[0]?.platformGroup).toBe("mobile");
      expect(pub.config.games[0]?.badges).toEqual(["全图鉴", "满绊 20+"]);
    } finally {
      sqlite.close();
    }
  });

  it("falls back to Steam public XML and still fetches latest Store header art when API key is missing", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url === "https://steamcommunity.com/id/yawanaika?xml=1") {
          return new Response(
            `<?xml version="1.0" encoding="UTF-8"?>
            <profile>
              <steamID64>76561198088888888</steamID64>
              <steamID><![CDATA[Yaranaika]]></steamID>
              <onlineState>online</onlineState>
              <avatarFull><![CDATA[https://avatars.steamstatic.com/xml_full.jpg]]></avatarFull>
              <customURL><![CDATA[yawanaika]]></customURL>
              <hoursPlayed2Wk>12.5</hoursPlayed2Wk>
              <mostPlayedGames>
                <mostPlayedGame>
                  <gameName><![CDATA[Warframe]]></gameName>
                  <gameLink><![CDATA[https://steamcommunity.com/app/230410]]></gameLink>
                  <hoursPlayed>12.5</hoursPlayed>
                  <hoursOnRecord>1,500</hoursOnRecord>
                </mostPlayedGame>
              </mostPlayedGames>
            </profile>`,
            { status: 200, headers: { "Content-Type": "application/xml" } },
          );
        }
        if (
          url ===
          "https://steamcommunity.com/profiles/76561198088888888/games?tab=all&xml=1"
        ) {
          return new Response(
            `<?xml version="1.0" encoding="UTF-8"?>
            <gamesList>
              <games>
                <game>
                  <appID>230410</appID>
                  <name><![CDATA[Warframe]]></name>
                  <hoursLast2Weeks>12.5</hoursLast2Weeks>
                  <hoursOnRecord>1,500</hoursOnRecord>
                </game>
              </games>
            </gamesList>`,
            { status: 200, headers: { "Content-Type": "application/xml" } },
          );
        }
        if (url.includes("IStoreBrowseService/GetItems")) {
          return Response.json({
            response: {
              store_items: [
                {
                  appid: 230410,
                  assets: {
                    asset_url_format: "steam/apps/230410/${FILENAME}?t=999",
                    header: "latest_hash/header.jpg",
                  },
                },
              ],
            },
          });
        }
        if (url === "https://steamcommunity.com/profiles/76561198088888888/?l=schinese") {
          return new Response(
            `<html>
              <span class="friendPlayerLevelNum">32</span>
              <a href="https://steamcommunity.com/id/yawanaika/badges/"><span class="profile_count_link_total">14</span></a>
              <a href="https://steamcommunity.com/id/yawanaika/games/?tab=all"><span class="profile_count_link_total">144</span></a>
              <div class="recent_game">
                <a href="https://steamcommunity.com/app/230410">Warframe</a>
                <div class="game_info_stats">
                  <div class="game_info_achievements">
                    <div class="game_info_achievements_summary_area">
                      <span class="game_info_achievement_summary">
                        <a class="whiteLink" href="https://steamcommunity.com/id/yawanaika/stats/230410/achievements/">成就进度</a>
                        &nbsp; <span class="ellipsis">193 项中的 150 项</span>
                      </span>
                    </div>
                    <div class="game_info_achievement" data-tooltip-text="真正大师&lt;br&gt;达到段位 30">
                      <img src="https://shared.fastly.steamstatic.com/community_assets/images/apps/230410/19eb304272cfa9e2fa93c42bfee28713ce422c08.jpg">
                    </div>
                  </div>
                </div>
              </div>
            </html>`,
            { status: 200, headers: { "Content-Type": "text/html" } },
          );
        }
        if (
          url ===
          "https://steamcommunity.com/profiles/76561198088888888/gamecards/230410/?l=schinese"
        ) {
          return new Response(
            `<div class="badge_current">
              <div class="badge_info">
                <div class="badge_info_image">
                  <img src="https://cdn.fastly.steamstatic.com/steamcommunity/public/images/items/230410/wf_lv2.png" class="badge_icon">
                </div>
                <div class="badge_info_description">
                  <div class="badge_info_title">Silver Initiate</div>
                  <div>等级 2，200 经验值</div>
                  <div class="badge_info_unlocked">解锁于：2026 年 3 月 15 日</div>
                </div>
              </div>
            </div>`,
            { status: 200, headers: { "Content-Type": "text/html" } },
          );
        }
        if (
          url ===
          "https://steamcommunity.com/profiles/76561198088888888/gamecards/230410/?border=1&l=schinese"
        ) {
          return new Response(
            '<div class="badge_current"><div class="badge_empty_circle"></div></div>',
            { status: 200, headers: { "Content-Type": "text/html" } },
          );
        }
        throw new Error(`Unexpected XML fetch URL: ${url}`);
      };

      const games = createGamesService(db, { fetchImpl: mockFetch });
      const view = await games.getPublicView({ allowSync: true });
      expect(view.steam?.dataSource).toBe("public_xml");
      expect(view.steam?.profile.steamLevel).toBe(32);
      expect(view.steam?.stats.totalGames).toBe(144);
      expect(view.steam?.stats.badgesCount).toBe(14);
      const wf = view.steam?.recentGames[0];
      expect(wf?.appId).toBe(230410);
      expect(wf?.headerUrl).toBe(
        "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/230410/latest_hash/header.jpg?t=999",
      );
      expect(wf?.badges).toHaveLength(1);
      expect(wf?.badges[0]?.level).toBe(2);
      expect(wf?.badges[0]?.xp).toBe(200);
      expect(wf?.badges[0]?.name).toBe("Silver Initiate");
      expect(wf?.badges[0]?.iconUrl).toBe(
        "https://cdn.fastly.steamstatic.com/steamcommunity/public/images/items/230410/wf_lv2.png",
      );
      expect(wf?.achievements?.unlocked).toBe(150);
      expect(wf?.achievements?.total).toBe(193);
      expect(wf?.achievements?.recentUnlocked[0]?.name).toBe("真正大师");

      // Saving a gameNote with only appId automatically backfills gameName from cache
      const saved = games.saveConfig({
        ...games.getConfig(),
        gameNotes: [{ appId: 230410, gameName: "", note: "刷图快乐", badge: "本命", coverUrl: "" }],
      });
      expect(saved.gameNotes[0]?.gameName).toBe("Warframe");
    } finally {
      sqlite.close();
    }
  });
});
