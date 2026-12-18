import type { ApiResponse, AuthUser } from "@/types/auth";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    details?: Record<string, string[]>
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<{ user: AuthUser; accessToken: string } | null> | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export async function refreshAuthSession(): Promise<{
  user: AuthUser;
  accessToken: string;
} | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!res.ok) {
          inMemoryAccessToken = null;
          return null;
        }
        const json = (await res.json()) as ApiResponse<{
          user: AuthUser;
          accessToken: string;
        }>;
        inMemoryAccessToken = json.data.accessToken;
        return json.data;
      } catch {
        inMemoryAccessToken = null;
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function tryRefreshAccessToken(): Promise<string | null> {
  const session = await refreshAuthSession();
  return session?.accessToken ?? null;
}

interface FetchOptions extends RequestInit {
  skipAuthRefresh?: boolean;
}

function generateCorrelationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `mc-fe-${crypto.randomUUID()}`;
  }
  return `mc-fe-${Date.now()}`;
}

export async function apiFetch<T>(
  path: string,
  options: FetchOptions = {}
): Promise<ApiResponse<T>> {
  const { skipAuthRefresh = false, headers, ...rest } = options;

  if (!inMemoryAccessToken && refreshPromise && !skipAuthRefresh) {
    await refreshPromise;
  }

  const requestHeaders = new Headers(headers);
  if (!requestHeaders.has("X-Correlation-Id")) {
    requestHeaders.set("X-Correlation-Id", generateCorrelationId());
  }
  const isFormData = typeof FormData !== "undefined" && rest.body instanceof FormData;
  if (!isFormData && !requestHeaders.has("Content-Type") && rest.body) {
    requestHeaders.set("Content-Type", "application/json");
  }
  if (inMemoryAccessToken) {
    requestHeaders.set("Authorization", `Bearer ${inMemoryAccessToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: requestHeaders,
      credentials: "include",
    });
  } catch {
    throw new ApiClientError(
      "Unable to reach MilletConnect API server. Please ensure the backend is running.",
      0,
      "NETWORK_ERROR"
    );
  }

  if (response.status === 401 && !skipAuthRefresh) {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      requestHeaders.set("Authorization", `Bearer ${newToken}`);
      response = await fetch(`${API_BASE_URL}${path}`, {
        ...rest,
        headers: requestHeaders,
        credentials: "include",
      });
    }
  }

  const json = (await response.json().catch(() => null)) as ApiResponse<T> | null;

  if (!response.ok || !json?.success) {
    throw new ApiClientError(
      json?.message || `Request failed with status ${response.status}`,
      response.status,
      json?.code || "REQUEST_FAILED",
      json?.details
    );
  }

  return json;
}

export async function apiDownloadBlob(path: string): Promise<{ blob: Blob; filename: string }> {
  const headers = new Headers();
  headers.set("X-Correlation-Id", generateCorrelationId());
  if (inMemoryAccessToken) {
    headers.set("Authorization", `Bearer ${inMemoryAccessToken}`);
  }

  let response = await fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    headers,
    credentials: "include",
  });

  if (response.status === 401) {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      headers.set("Authorization", `Bearer ${newToken}`);
      response = await fetch(`${API_BASE_URL}${path}`, {
        method: "GET",
        headers,
        credentials: "include",
      });
    }
  }

  if (!response.ok) {
    const json = (await response.json().catch(() => null)) as ApiResponse<unknown> | null;
    throw new ApiClientError(
      json?.message || `Download failed (${response.status})`,
      response.status,
      json?.code || "DOWNLOAD_FAILED"
    );
  }

  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] || "kyc-document";
  const blob = await response.blob();
  return { blob, filename };
}
