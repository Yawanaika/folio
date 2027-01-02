"use client";

import { useRef, useState, type ChangeEvent, type SubmitEvent } from "react";
import {
  CloudUpload,
  Database,
  Download,
  FileArchive,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  ApiClientError,
  adminApi,
  formatDateTime,
  getApiErrorMessage,
} from "@/lib/admin-api";
import type { R2BackupSettingsView } from "@/server/modules/backup/contracts";
import type {
  BookmarkImportSummary,
  MarkdownImportSummary,
} from "@/server/modules/portability/contracts";
import type { AdminNotice } from "../../_components/AdminNoticeBanner";

interface BackupAndPortabilityCardProps {
  initialBackup: R2BackupSettingsView;
  onNotice: (notice: AdminNotice) => void;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupAndPortabilityCard({
  initialBackup,
  onNotice,
}: BackupAndPortabilityCardProps) {
  const [backup, setBackup] = useState<R2BackupSettingsView>(initialBackup);
  const [enabled, setEnabled] = useState(initialBackup.enabled);
  const [accountId, setAccountId] = useState(initialBackup.accountId);
  const [endpoint, setEndpoint] = useState(initialBackup.endpoint);
  const [bucket, setBucket] = useState(initialBackup.bucket);
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [prefix, setPrefix] = useState(initialBackup.prefix);
  const [retentionDays, setRetentionDays] = useState(
    String(initialBackup.retentionDays),
  );
  const [encryptKey, setEncryptKey] = useState("");
  const [clearEncryptKey, setClearEncryptKey] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [importingMd, setImportingMd] = useState(false);
  const [mdImportFailed, setMdImportFailed] = useState<
    Array<{ filename: string; reason: string }>
  >([]);
  const [importingBm, setImportingBm] = useState(false);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [conflictStrategy, setConflictStrategy] = useState<
    "skip" | "overwrite" | "duplicate"
  >("skip");

  async function downloadEndpoint(path: string, fallbackFilename: string) {
    setDownloadingPath(path);
    onNotice(null);
    try {
      const res = await fetch(path, { credentials: "same-origin" });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { code?: string; message?: string };
        } | null;
        if (
          res.status === 401 &&
          typeof window !== "undefined" &&
          !window.location.pathname.startsWith("/admin/login")
        ) {
          window.location.replace(
            new URL("/admin/login", window.location.origin).toString(),
          );
        }
        throw new ApiClientError(
          res.status,
          errBody?.error?.code ?? "DOWNLOAD_FAILED",
          errBody?.error?.message || `下载失败 (HTTP ${res.status})`,
        );
      }
      const disposition = res.headers.get("content-disposition") || "";
      const filenameMatch = /filename="?([^";]+)"?/i.exec(disposition);
      const filename = filenameMatch?.[1] || fallbackFilename;
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "下载导出文件失败"),
      });
    } finally {
      setDownloadingPath(null);
    }
  }

  const mdInputRef = useRef<HTMLInputElement | null>(null);
  const bmInputRef = useRef<HTMLInputElement | null>(null);

  async function saveR2Settings(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    onNotice(null);
    try {
      const updated = await adminApi.put<R2BackupSettingsView>(
        "/api/admin/backup",
        {
          enabled,
          accountId,
          endpoint,
          bucket,
          ...(accessKeyId.trim() ? { accessKeyId: accessKeyId.trim() } : {}),
          ...(secretAccessKey.trim()
            ? { secretAccessKey: secretAccessKey.trim() }
            : {}),
          prefix,
          retentionDays: Number.parseInt(retentionDays, 10) || 30,
          ...(encryptKey.trim() ? { encryptKey: encryptKey.trim() } : {}),
          clearEncryptKey,
        },
      );
      setBackup(updated);
      setAccessKeyId("");
      setSecretAccessKey("");
      setEncryptKey("");
      setClearEncryptKey(false);
      onNotice({ type: "ok", text: "Cloudflare R2 备份配置已加密保存。" });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "保存 R2 配置失败"),
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestR2() {
    setTesting(true);
    onNotice(null);
    try {
      const res = await adminApi.post<{
        ok: boolean;
        bucket: string;
        objectsCount: number;
      }>("/api/admin/backup", { action: "test_r2" });
      onNotice({
        type: "ok",
        text: `连接 R2 存储桶「${res.bucket}」成功（当前前缀下已有 ${res.objectsCount} 个对象）。`,
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "测试 R2 连接失败"),
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSyncR2() {
    setSyncing(true);
    onNotice(null);
    try {
      const res = await adminApi.post<{
        dataKey: string;
        uploadedBytes: number;
        encrypted: boolean;
        prunedCount: number;
      }>("/api/admin/backup", { action: "sync_r2" });
      const refreshed = await adminApi.get<R2BackupSettingsView>(
        "/api/admin/backup?listRemote=1",
      );
      setBackup(refreshed);
      onNotice({
        type: "ok",
        text: `热备已上传至 R2（${res.dataKey}，${formatBytes(res.uploadedBytes)}，${res.encrypted ? "AES-256-GCM 加密" : "Gzip 压缩"}，清理 ${res.prunedCount} 个过期对象）。`,
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "立即备份到 R2 失败"),
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleLoadRemoteList() {
    setLoadingRemote(true);
    try {
      const refreshed = await adminApi.get<R2BackupSettingsView>(
        "/api/admin/backup?listRemote=1",
      );
      setBackup(refreshed);
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "拉取 R2 备份列表失败"),
      });
    } finally {
      setLoadingRemote(false);
    }
  }

  async function handleMarkdownFilesSelected(
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    setImportingMd(true);
    setMdImportFailed([]);
    onNotice(null);
    try {
      const allFiles = Array.from(fileList);
      const maxBatchFiles = 200;
      const maxBatchBytes = 7 * 1024 * 1024;
      const batches: Array<Array<{ filename: string; content: string }>> = [];
      let currentBatch: Array<{ filename: string; content: string }> = [];
      let currentBytes = 0;

      const totalSummary: MarkdownImportSummary = {
        created: 0,
        updated: 0,
        skipped: 0,
        failed: [],
      };

      for (const file of allFiles) {
        const text = await file.text();
        if (!text.trim()) {
          totalSummary.failed.push({
            filename: file.name,
            reason: "文件内容为空",
          });
          continue;
        }
        if (text.length > 500_000) {
          totalSummary.failed.push({
            filename: file.name,
            reason: "单篇 Markdown 超过 500,000 字符上限",
          });
          continue;
        }
        const entryBytes = new TextEncoder().encode(text).length + file.name.length + 64;
        if (
          currentBatch.length >= maxBatchFiles ||
          (currentBatch.length > 0 && currentBytes + entryBytes > maxBatchBytes)
        ) {
          batches.push(currentBatch);
          currentBatch = [];
          currentBytes = 0;
        }
        currentBatch.push({ filename: file.name, content: text });
        currentBytes += entryBytes;
      }
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
      }

      for (let i = 0; i < batches.length; i += 1) {
        const batch = batches[i]!;
        try {
          const res = await adminApi.post<MarkdownImportSummary>(
            "/api/admin/posts/import",
            {
              conflictStrategy,
              files: batch,
            },
          );
          totalSummary.created += res.created;
          totalSummary.updated += res.updated;
          totalSummary.skipped += res.skipped;
          totalSummary.failed.push(...res.failed);
        } catch (err) {
          const reason = getApiErrorMessage(err, `第 ${i + 1} 批导入失败`);
          for (const item of batch) {
            totalSummary.failed.push({ filename: item.filename, reason });
          }
        }
      }

      setMdImportFailed(totalSummary.failed);
      onNotice({
        type: totalSummary.failed.length > 0 && totalSummary.created + totalSummary.updated + totalSummary.skipped === 0 ? "error" : "ok",
        text: `Markdown 导入完成（共 ${allFiles.length} 个文件）：新建 ${totalSummary.created} 篇，覆盖 ${totalSummary.updated} 篇，跳过 ${totalSummary.skipped} 篇${totalSummary.failed.length > 0 ? `，失败 ${totalSummary.failed.length} 篇` : ""}。`,
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "导入 Markdown 失败"),
      });
    } finally {
      setImportingMd(false);
      if (mdInputRef.current) mdInputRef.current.value = "";
    }
  }

  async function handleBookmarkFileSelected(
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportingBm(true);
    onNotice(null);
    try {
      const content = await file.text();
      const res = await adminApi.post<BookmarkImportSummary>(
        "/api/admin/bookmarks/import",
        {
          format: "auto",
          content,
        },
      );
      onNotice({
        type: "ok",
        text: `书签导入完成：新增 ${res.created} 条，重复跳过 ${res.skipped} 条${res.failed > 0 ? `，失败 ${res.failed} 条` : ""}。`,
      });
    } catch (err) {
      onNotice({
        type: "error",
        text: getApiErrorMessage(err, "导入书签失败"),
      });
    } finally {
      setImportingBm(false);
      if (bmInputRef.current) bmInputRef.current.value = "";
    }
  }

  return (
    <section className="admin-card" id="backup-portability">
      <h2 className="admin-card-title">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Database size={16} />
          数据备份、Cloudflare R2 异地同步与导入导出
        </span>
        <span className="admin-badge admin-badge-muted">
          当前库 {formatBytes(backup.dbSizeBytes)}
        </span>
      </h2>

      {/* 1. 在线热备下载 & Markdown/书签导入导出 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: 14,
          marginBottom: 20,
        }}
      >
        <div
          style={{
            padding: 14,
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--paper)",
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 6 }}>SQLite 在线热备</div>
          <p className="admin-help" style={{ marginBottom: 10 }}>
            通过 WAL 在线快照并执行完整性与外键校验后下载 <code>.db.gz</code>。
          </p>
          <button
            type="button"
            className="admin-btn admin-btn-sm"
            disabled={downloadingPath === "/api/admin/backup/download"}
            onClick={() =>
              void downloadEndpoint(
                "/api/admin/backup/download",
                "folio-backup.db.gz",
              )
            }
          >
            <Download size={13} />{" "}
            {downloadingPath === "/api/admin/backup/download"
              ? "正在生成热备…"
              : "下载数据库热备 (.db.gz)"}
          </button>
        </div>

        <div
          style={{
            padding: 14,
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--paper)",
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 6 }}>
            Markdown 导出与批量导入
          </div>
          <p className="admin-help" style={{ marginBottom: 10 }}>
            支持标准 YAML Frontmatter 打包导出（<code>.tar.gz</code>）或批量导入本地{" "}
            <code>.md</code> 文件。
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={downloadingPath === "/api/admin/posts/export"}
              onClick={() =>
                void downloadEndpoint(
                  "/api/admin/posts/export",
                  "folio-markdown.tar.gz",
                )
              }
            >
              <FileArchive size={13} />{" "}
              {downloadingPath === "/api/admin/posts/export"
                ? "打包中…"
                : "导出全站 Markdown"}
            </button>
            <select
              aria-label="冲突策略"
              className="admin-select"
              style={{ width: "auto", height: 30, fontSize: 12 }}
              value={conflictStrategy}
              onChange={(e) =>
                setConflictStrategy(
                  e.target.value as "skip" | "overwrite" | "duplicate",
                )
              }
            >
              <option value="skip">同名跳过</option>
              <option value="overwrite">同名覆盖</option>
              <option value="duplicate">新建副本</option>
            </select>
            <input
              ref={mdInputRef}
              type="file"
              accept=".md,.markdown,text/markdown"
              multiple
              hidden
              onChange={handleMarkdownFilesSelected}
            />
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={importingMd}
              onClick={() => mdInputRef.current?.click()}
            >
              <Upload size={13} /> {importingMd ? "导入中…" : "导入 .md"}
            </button>
          </div>
          {mdImportFailed.length > 0 ? (
            <div
              style={{
                marginTop: 10,
                padding: 8,
                borderRadius: 6,
                border: "1px solid var(--border)",
                fontSize: 12,
                maxHeight: 140,
                overflowY: "auto",
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                未导入文件（{mdImportFailed.length}）：
              </div>
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {mdImportFailed.map((f, idx) => (
                  <li key={`${f.filename}-${idx}`}>
                    <code>{f.filename}</code>：{f.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div
          style={{
            padding: 14,
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "var(--paper)",
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 6 }}>书签导入导出</div>
          <p className="admin-help" style={{ marginBottom: 10 }}>
            支持浏览器通用 Netscape HTML 与 JSON 格式导出/导入（按 URL 自动去重）。
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={
                downloadingPath === "/api/admin/bookmarks/export?format=html"
              }
              onClick={() =>
                void downloadEndpoint(
                  "/api/admin/bookmarks/export?format=html",
                  "folio-bookmarks.html",
                )
              }
            >
              <Download size={13} /> 导出 HTML
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={
                downloadingPath === "/api/admin/bookmarks/export?format=json"
              }
              onClick={() =>
                void downloadEndpoint(
                  "/api/admin/bookmarks/export?format=json",
                  "folio-bookmarks.json",
                )
              }
            >
              <Download size={13} /> 导出 JSON
            </button>
            <input
              ref={bmInputRef}
              type="file"
              accept=".html,.htm,.json,text/html,application/json"
              hidden
              onChange={handleBookmarkFileSelected}
            />
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              disabled={importingBm}
              onClick={() => bmInputRef.current?.click()}
            >
              <Upload size={13} /> {importingBm ? "导入中…" : "导入书签"}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Cloudflare R2 异地备份配置 */}
      <form
        onSubmit={saveR2Settings}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          paddingTop: 16,
          borderTop: "1px solid var(--border)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            启用 Cloudflare R2 异地热备
          </label>
          <span className="admin-help">
            配置来源：{backup.source === "database" ? "后台加密存储" : backup.source === "env" ? "环境变量" : "未配置"}
            {backup.lastSyncedAt
              ? ` · 上次备份：${formatDateTime(backup.lastSyncedAt)}`
              : ""}
          </span>
        </div>

        {backup.lastSyncError ? (
          <div className="admin-banner admin-banner-error" style={{ marginBottom: 0 }}>
            <span>上次 R2 备份失败：{backup.lastSyncError}</span>
          </div>
        ) : null}

        <div className="admin-grid-2">
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-account-id">
              Cloudflare Account ID
            </label>
            <input
              id="r2-account-id"
              className="admin-input"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="32 位十六进制 Account ID"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-bucket">
              R2 Bucket 名称
            </label>
            <input
              id="r2-bucket"
              className="admin-input"
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
              placeholder="例如：folio-backups"
            />
          </div>
        </div>

        <div className="admin-grid-2">
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-ak">
              R2 Access Key ID {backup.accessKeyHint ? `（已保存：${backup.accessKeyHint}）` : ""}
            </label>
            <input
              id="r2-ak"
              className="admin-input"
              value={accessKeyId}
              onChange={(e) => setAccessKeyId(e.target.value)}
              placeholder={
                backup.accessKeyConfigured
                  ? "留空保持现有 Access Key ID"
                  : "R2 API Token 的 Access Key ID"
              }
            />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-sk">
              R2 Secret Access Key {backup.secretKeyConfigured ? "（已加密保存）" : ""}
            </label>
            <input
              id="r2-sk"
              type="password"
              className="admin-input"
              value={secretAccessKey}
              onChange={(e) => setSecretAccessKey(e.target.value)}
              placeholder={
                backup.secretKeyConfigured
                  ? "留空保持现有 Secret Access Key"
                  : "R2 API Token 的 Secret Access Key"
              }
            />
          </div>
        </div>

        <div className="admin-grid-2">
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-prefix">
              对象路径前缀
            </label>
            <input
              id="r2-prefix"
              className="admin-input"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="folio-backups/"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-retention">
              云端保留天数（至少保留最新 3 份）
            </label>
            <input
              id="r2-retention"
              type="number"
              min={1}
              max={3650}
              className="admin-input"
              value={retentionDays}
              onChange={(e) => setRetentionDays(e.target.value)}
            />
          </div>
        </div>

        <div className="admin-grid-2">
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-endpoint">
              自定义 Endpoint（选填，留空自动使用 Account ID 拼接）
            </label>
            <input
              id="r2-endpoint"
              className="admin-input"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="https://<account_id>.r2.cloudflarestorage.com"
            />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor="r2-encrypt-key">
              静态加密口令（选填，AES-256-GCM）
              {backup.encryptKeyConfigured ? "（已启用）" : ""}
            </label>
            <input
              id="r2-encrypt-key"
              type="password"
              className="admin-input"
              value={encryptKey}
              onChange={(e) => setEncryptKey(e.target.value)}
              placeholder={
                backup.encryptKeyConfigured
                  ? "留空保持现有加密口令"
                  : "可选：上传前对备份文件二次加密"
              }
            />
            {backup.encryptKeyConfigured ? (
              <label className="admin-help" style={{ display: "inline-flex", gap: 6, marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={clearEncryptKey}
                  onChange={(e) => setClearEncryptKey(e.target.checked)}
                />
                清除加密口令（改用纯 Gzip）
              </label>
            ) : null}
          </div>
        </div>

        <div className="admin-actions" style={{ flexWrap: "wrap" }}>
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            {saving ? "保存中…" : "保存 R2 配置"}
          </button>
          <button
            type="button"
            className="admin-btn"
            disabled={testing}
            onClick={handleTestR2}
          >
            {testing ? "测试中…" : "测试 R2 连接"}
          </button>
          <button
            type="button"
            className="admin-btn"
            disabled={syncing}
            onClick={handleSyncR2}
          >
            <CloudUpload size={14} /> {syncing ? "备份上传中…" : "立即热备到 R2"}
          </button>
          <button
            type="button"
            className="admin-btn"
            disabled={loadingRemote}
            onClick={handleLoadRemoteList}
          >
            <RefreshCw size={14} /> {loadingRemote ? "拉取中…" : "查看云端备份"}
          </button>
        </div>

        {backup.remoteBackups && backup.remoteBackups.length > 0 ? (
          <div className="admin-table-wrap" style={{ marginTop: 8 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>云端对象 Key</th>
                  <th>大小</th>
                  <th>上传时间</th>
                </tr>
              </thead>
              <tbody>
                {backup.remoteBackups.slice(0, 10).map((item) => (
                  <tr key={item.key}>
                    <td style={{ fontFamily: "monospace", fontSize: 12 }}>
                      {item.key}
                    </td>
                    <td>{formatBytes(item.size)}</td>
                    <td>{formatDateTime(item.lastModified)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </form>
    </section>
  );
}
