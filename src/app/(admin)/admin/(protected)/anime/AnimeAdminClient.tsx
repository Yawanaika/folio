"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Tv,
} from "lucide-react";
import { adminApi, getApiErrorMessage } from "@/lib/admin-api";
import type {
  AnimeAdminItemDto,
  AnimeAdminOverview,
  AnimeMediaType,
  AnimeStatus,
  AnimeViewTab,
  UpdateAnimeItemAnnotationInput,
} from "@/server/modules/anime/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { AnimeCurateTab } from "./AnimeCurateTab";
import { AnimePageSettingsTab } from "./AnimePageSettingsTab";
import { AnimeSyncTab } from "./AnimeSyncTab";

type AdminTab = "sync" | "curate" | "page";

export function AnimeAdminClient({
  initialOverview,
}: {
  initialOverview: AnimeAdminOverview;
}) {
  const [overview, setOverview] = useState<AnimeAdminOverview>(initialOverview);
  const [activeTab, setActiveTab] = useState<AdminTab>(
    initialOverview.items.length > 0 ? "curate" : "sync",
  );

  // Config form state
  const [enabled, setEnabled] = useState(initialOverview.config.enabled);
  const [title, setTitle] = useState(initialOverview.config.title);
  const [subtitle, setSubtitle] = useState(initialOverview.config.subtitle);
  const [username, setUsername] = useState(initialOverview.config.username);
  const [userAgent, setUserAgent] = useState(initialOverview.config.userAgent);
  const [accessTokenInput, setAccessTokenInput] = useState("");
  const [syncMediaTypes, setSyncMediaTypes] = useState<AnimeMediaType[]>(
    initialOverview.config.syncMediaTypes,
  );
  const [defaultMediaType, setDefaultMediaType] = useState<AnimeMediaType>(
    initialOverview.config.defaultMediaType,
  );
  const [syncStatuses, setSyncStatuses] = useState<AnimeStatus[]>(
    initialOverview.config.syncStatuses,
  );
  const [includePrivate, setIncludePrivate] = useState(
    initialOverview.config.includePrivate,
  );
  const [maxPerStatus, setMaxPerStatus] = useState(
    initialOverview.config.maxPerStatus,
  );
  const [autoSync, setAutoSync] = useState(initialOverview.config.autoSync);
  const [cacheTtlMinutes, setCacheTtlMinutes] = useState(
    initialOverview.config.cacheTtlMinutes,
  );
  const [defaultTab, setDefaultTab] = useState<AnimeViewTab>(
    initialOverview.config.defaultTab,
  );
  const [showDroppedTab, setShowDroppedTab] = useState(
    initialOverview.config.showDroppedTab,
  );
  const [showStats, setShowStats] = useState(initialOverview.config.showStats);
  const [showUserRate, setShowUserRate] = useState(
    initialOverview.config.showUserRate,
  );
  const [showBgmScore, setShowBgmScore] = useState(
    initialOverview.config.showBgmScore,
  );
  const [showComments, setShowComments] = useState(
    initialOverview.config.showComments,
  );
  const [showOnNowPage, setShowOnNowPage] = useState(
    initialOverview.config.showOnNowPage,
  );
  const [nowMediaTypes, setNowMediaTypes] = useState<AnimeMediaType[]>(
    initialOverview.config.nowMediaTypes,
  );
  const [nowWatchingLimit, setNowWatchingLimit] = useState(
    initialOverview.config.nowWatchingLimit,
  );

  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<AdminNotice>(null);

  async function persistConfig(
    opts?: {
      clearAccessToken?: boolean;
      okMessage?: string;
    },
  ): Promise<boolean> {
    setNotice(null);
    setSaving(true);
    try {
      const updated = await adminApi.put<AnimeAdminOverview>(
        "/api/admin/anime",
        {
          enabled,
          title: title.trim() || "番剧",
          subtitle: subtitle.trim(),
          username: username.trim(),
          userAgent: userAgent.trim(),
          syncMediaTypes:
            syncMediaTypes.length > 0 ? syncMediaTypes : ["anime"],
          defaultMediaType,
          syncStatuses: syncStatuses.length > 0 ? syncStatuses : ["watching"],
          includePrivate,
          maxPerStatus: Math.max(20, Math.min(500, Number(maxPerStatus) || 250)),
          autoSync,
          cacheTtlMinutes: Math.max(
            30,
            Math.min(10080, Number(cacheTtlMinutes) || 360),
          ),
          defaultTab,
          showDroppedTab,
          showStats,
          showUserRate,
          showBgmScore,
          showComments,
          showOnNowPage,
          nowMediaTypes: nowMediaTypes.length > 0 ? nowMediaTypes : ["anime"],
          nowWatchingLimit: Math.max(
            1,
            Math.min(8, Number(nowWatchingLimit) || 4),
          ),
          ...(opts?.clearAccessToken
            ? { clearAccessToken: true }
            : accessTokenInput.trim()
              ? { accessToken: accessTokenInput.trim() }
              : {}),
        },
      );
      setOverview(updated);
      setAccessTokenInput("");
      setNotice({
        type: "ok",
        text: opts?.okMessage ?? "番剧藏馆配置已保存",
      });
      return true;
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存配置失败"),
      });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function onSyncNow() {
    setNotice(null);
    setSyncing(true);
    try {
      const updated = await adminApi.post<AnimeAdminOverview>(
        "/api/admin/anime/sync",
      );
      setOverview(updated);
      setNotice({
        type: "ok",
        text: `已从 Bangumi 同步 ${updated.syncMeta.profile?.nickname ?? updated.resolvedUsername} 的收藏（共 ${updated.items.length} 条：动画 ${updated.syncMeta.stats.mediaCounts.anime} / 书籍 ${updated.syncMeta.stats.mediaCounts.book} / 三次元 ${updated.syncMeta.stats.mediaCounts.real}）`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "同步 Bangumi 动画数据失败"),
      });
    } finally {
      setSyncing(false);
    }
  }

  async function onUpdateItemAnnotation(
    subjectId: number,
    patch: UpdateAnimeItemAnnotationInput,
    okMessage = "条目批注已更新",
  ): Promise<boolean> {
    setNotice(null);
    try {
      const updatedItem = await adminApi.patch<AnimeAdminItemDto>(
        `/api/admin/anime/items/${subjectId}`,
        patch,
      );
      setOverview((prev) => ({
        ...prev,
        items: prev.items
          .map((item) => (item.subjectId === subjectId ? updatedItem : item))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return Date.parse(b.bgmUpdatedAt) - Date.parse(a.bgmUpdatedAt);
          }),
      }));
      setNotice({ type: "ok", text: okMessage });
      return true;
    } catch (err) {
      setNotice({
        type: "error",
        text: getApiErrorMessage(err, "更新番剧批注失败"),
      });
      return false;
    }
  }

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">番剧藏馆</h1>
          <p className="admin-subtitle">
            通过 Bangumi API v0 同步动画、漫画/轻小说（书籍）与三次元收藏到 SQLite，支持精选批注与 /now 页面联动
          </p>
        </div>
        <div className="admin-actions">
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={onSyncNow}
            disabled={syncing}
          >
            <RefreshCw
              size={14}
              className={syncing ? "admin-spin" : undefined}
            />
            <span>{syncing ? "正在同步…" : "立即同步 Bangumi"}</span>
          </button>
          <Link
            href="/anime"
            target="_blank"
            rel="noopener noreferrer"
            className="admin-btn"
          >
            <span>查看 /anime 页面</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </header>

      <AdminNoticeBanner notice={notice} />

      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 20,
          borderBottom: "1px solid var(--border)",
          paddingBottom: 12,
        }}
      >
        <button
          type="button"
          className={`admin-btn${activeTab === "sync" ? " admin-btn-primary" : ""}`}
          onClick={() => setActiveTab("sync")}
        >
          <Tv size={14} />
          <span>Bangumi 同步</span>
        </button>
        <button
          type="button"
          className={`admin-btn${activeTab === "curate" ? " admin-btn-primary" : ""}`}
          onClick={() => setActiveTab("curate")}
        >
          <Sparkles size={14} />
          <span>精选与批注 ({overview.items.length})</span>
        </button>
        <button
          type="button"
          className={`admin-btn${activeTab === "page" ? " admin-btn-primary" : ""}`}
          onClick={() => setActiveTab("page")}
        >
          <SlidersHorizontal size={14} />
          <span>页面与 /now 联动</span>
        </button>
      </div>

      {activeTab === "sync" ? (
        <AnimeSyncTab
          overview={overview}
          enabled={enabled}
          username={username}
          userAgent={userAgent}
          accessTokenInput={accessTokenInput}
          syncMediaTypes={syncMediaTypes}
          syncStatuses={syncStatuses}
          includePrivate={includePrivate}
          maxPerStatus={maxPerStatus}
          autoSync={autoSync}
          cacheTtlMinutes={cacheTtlMinutes}
          saving={saving}
          onEnabledChange={setEnabled}
          onUsernameChange={setUsername}
          onUserAgentChange={setUserAgent}
          onAccessTokenInputChange={setAccessTokenInput}
          onSyncMediaTypesChange={setSyncMediaTypes}
          onSyncStatusesChange={setSyncStatuses}
          onIncludePrivateChange={setIncludePrivate}
          onMaxPerStatusChange={setMaxPerStatus}
          onAutoSyncChange={setAutoSync}
          onCacheTtlMinutesChange={setCacheTtlMinutes}
          onSave={() => persistConfig({ okMessage: "Bangumi 同步配置已保存" })}
          onClearToken={() =>
            persistConfig({
              clearAccessToken: true,
              okMessage: "已清除保存的 Bangumi Access Token",
            })
          }
        />
      ) : null}

      {activeTab === "curate" ? (
        <AnimeCurateTab
          items={overview.items}
          onUpdateAnnotation={onUpdateItemAnnotation}
        />
      ) : null}

      {activeTab === "page" ? (
        <AnimePageSettingsTab
          title={title}
          subtitle={subtitle}
          defaultMediaType={defaultMediaType}
          defaultTab={defaultTab}
          showDroppedTab={showDroppedTab}
          showStats={showStats}
          showUserRate={showUserRate}
          showBgmScore={showBgmScore}
          showComments={showComments}
          showOnNowPage={showOnNowPage}
          nowMediaTypes={nowMediaTypes}
          nowWatchingLimit={nowWatchingLimit}
          saving={saving}
          onTitleChange={setTitle}
          onSubtitleChange={setSubtitle}
          onDefaultMediaTypeChange={setDefaultMediaType}
          onDefaultTabChange={setDefaultTab}
          onShowDroppedTabChange={setShowDroppedTab}
          onShowStatsChange={setShowStats}
          onShowUserRateChange={setShowUserRate}
          onShowBgmScoreChange={setShowBgmScore}
          onShowCommentsChange={setShowComments}
          onShowOnNowPageChange={setShowOnNowPage}
          onNowMediaTypesChange={setNowMediaTypes}
          onNowWatchingLimitChange={setNowWatchingLimit}
          onSave={() => persistConfig({ okMessage: "页面与 /now 联动设置已保存" })}
        />
      ) : null}
    </div>
  );
}
