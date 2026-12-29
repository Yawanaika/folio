export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getApiErrorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.message : fallback;
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init.body && !(init.body instanceof FormData)
        ? { "content-type": "application/json" }
        : {}),
      ...(init.headers ?? {}),
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const env = (payload ?? {}) as ErrorEnvelope;
    const code = env.error?.code ?? "REQUEST_FAILED";
    const message = env.error?.message ?? `请求失败（HTTP ${response.status}）`;

    if (
      response.status === 401 &&
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/admin/login")
    ) {
      window.location.replace(
        new URL("/admin/login", window.location.origin).toString(),
      );
    }

    throw new ApiClientError(response.status, code, message, env.error?.details);
  }

  return payload as T;
}

export const adminApi = {
  get: <T>(url: string, options?: { signal?: AbortSignal }) =>
    requestJson<T>(url, { method: "GET", signal: options?.signal }),
  post: <T>(url: string, body?: unknown, options?: { signal?: AbortSignal }) =>
    requestJson<T>(url, {
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: options?.signal,
    }),
  patch: <T>(url: string, body: unknown) =>
    requestJson<T>(url, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  put: <T>(url: string, body: unknown, options?: { signal?: AbortSignal }) =>
    requestJson<T>(url, {
      method: "PUT",
      body: JSON.stringify(body),
      signal: options?.signal,
    }),
  delete: <T>(url: string) => requestJson<T>(url, { method: "DELETE" }),
  upload: <T>(
    url: string,
    file: File,
    extraFields?: Record<string, string>,
  ) => {
    const form = new FormData();
    form.append("file", file);
    if (extraFields) {
      for (const [key, value] of Object.entries(extraFields)) {
        form.append(key, value);
      }
    }
    return requestJson<T>(url, { method: "POST", body: form });
  },
};

export async function downloadAdminFile(
  url: string,
  fallbackFilename: string,
): Promise<void> {
  const response = await fetch(url, {
    method: "GET",
    credentials: "same-origin",
  });

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const env = (payload ?? {}) as ErrorEnvelope;
    const code = env.error?.code ?? "DOWNLOAD_FAILED";
    const message = env.error?.message ?? `下载失败（HTTP ${response.status}）`;

    if (
      response.status === 401 &&
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/admin/login")
    ) {
      window.location.replace(
        new URL("/admin/login", window.location.origin).toString(),
      );
    }

    throw new ApiClientError(response.status, code, message, env.error?.details);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  let filename = fallbackFilename;
  const starMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (starMatch?.[1]) {
    try {
      filename = decodeURIComponent(starMatch[1]);
    } catch {
      filename = starMatch[1];
    }
  } else if (plainMatch?.[1]) {
    filename = plainMatch[1];
  }

  const blob = await response.blob();
  const blobUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

const ADMIN_DATETIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const parts = ADMIN_DATETIME_FMT.formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toSlugCandidate(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}
