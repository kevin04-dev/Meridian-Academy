import type { ApiError, LoginResponse, Paginated } from "../types";

export const API_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const ACCESS_KEY = "meridian_access_token";
const REFRESH_KEY = "meridian_refresh_token";

export const tokenStore = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  set(access: string, refresh?: string) {
    localStorage.setItem(ACCESS_KEY, access);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export class RequestError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, error: ApiError) {
    super(error.message);
    this.status = status;
    this.code = error.code;
    this.details = error.details;
  }
}

let refreshPromise: Promise<boolean> | null = null;

/** Attempts a single token refresh; concurrent callers share the same request. */
async function refreshAccessToken(): Promise<boolean> {
  const refreshToken = tokenStore.refresh;
  if (!refreshToken) return false;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return false;
        const body = (await res.json()) as { data: LoginResponse };
        tokenStore.set(body.data.accessToken, body.data.refreshToken);
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** Skip the Authorization header (public endpoints). */
  anonymous?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { body, anonymous, headers, ...rest } = options;

  const buildHeaders = (): HeadersInit => ({
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(!anonymous && tokenStore.access
      ? { Authorization: `Bearer ${tokenStore.access}` }
      : {}),
    ...(headers as Record<string, string>),
  });

  const send = () =>
    fetch(`${API_URL}${path}`, {
      ...rest,
      headers: buildHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  let response = await send();

  // Transparently refresh an expired access token once, then retry.
  if (response.status === 401 && !anonymous && tokenStore.refresh) {
    const refreshed = await refreshAccessToken();
    if (refreshed) response = await send();
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const err = (payload as { error?: ApiError })?.error;
    throw new RequestError(
      response.status,
      err ?? {
        code: "REQUEST_FAILED",
        message: `Request failed with status ${response.status}`,
      },
    );
  }

  return payload as T;
}

/** Unwraps the `{ data }` envelope. */
export async function apiGet<T>(
  path: string,
  options?: RequestOptions,
): Promise<T> {
  const res = await apiRequest<{ data: T }>(path, {
    ...options,
    method: "GET",
  });
  return res.data;
}

/** Returns the full paginated envelope. */
export async function apiList<T>(
  path: string,
  options?: RequestOptions,
): Promise<Paginated<T>> {
  return apiRequest<Paginated<T>>(path, { ...options, method: "GET" });
}

export async function apiPost<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<T> {
  const res = await apiRequest<{ data: T }>(path, {
    ...options,
    method: "POST",
    body,
  });
  return res.data;
}

export async function apiPatch<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<T> {
  const res = await apiRequest<{ data: T }>(path, {
    ...options,
    method: "PATCH",
    body,
  });
  return res.data;
}

export async function apiDelete<T>(
  path: string,
  options?: RequestOptions,
): Promise<T> {
  const res = await apiRequest<{ data: T }>(path, {
    ...options,
    method: "DELETE",
  });
  return res.data;
}

/** Builds a query string, omitting empty values. */
export function qs(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : "";
}

/** Downloads a CSV report through the authenticated API. */
export async function downloadCsv(path: string, filename: string) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: tokenStore.access
      ? { Authorization: `Bearer ${tokenStore.access}` }
      : {},
  });
  if (!res.ok)
    throw new RequestError(res.status, {
      code: "DOWNLOAD_FAILED",
      message: "Could not download the report",
    });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Downloads any authenticated binary (PDF, XLSX, CSV) and saves it with the
 * given filename. Used by report cards, receipts and exports.
 */
export async function downloadFile(path: string, filename: string) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: tokenStore.access
      ? { Authorization: `Bearer ${tokenStore.access}` }
      : {},
  });
  if (!res.ok) {
    let message = "Could not download the file";
    try {
      const body = (await res.json()) as { error?: ApiError };
      if (body.error?.message) message = body.error.message;
    } catch {
      /* non-JSON error */
    }
    throw new RequestError(res.status, { code: "DOWNLOAD_FAILED", message });
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Opens an authenticated file in a new tab (e.g. a PDF to print). */
export async function openFile(path: string) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: tokenStore.access
      ? { Authorization: `Bearer ${tokenStore.access}` }
      : {},
  });
  if (!res.ok) throw new RequestError(res.status, { code: "OPEN_FAILED", message: "Could not open the file" });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Reads a File into a base64 string (without the data: prefix). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? result.split(",")[1] : result);
    };
    reader.onerror = () => reject(new Error("Could not read the file"));
    reader.readAsDataURL(file);
  });
}
