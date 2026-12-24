interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? "").replace(
  /\/$/,
  ""
);

let authRefreshHandler: (() => Promise<string | null>) | null = null;
let pendingRefreshPromise: Promise<string | null> | null = null;
const inFlightGetRequests = new Map<string, Promise<unknown>>();

export function registerAuthRefreshHandler(
  handler: (() => Promise<string | null>) | null
): void {
  authRefreshHandler = handler;
}

async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (!authRefreshHandler) return null;
  if (!pendingRefreshPromise) {
    pendingRefreshPromise = authRefreshHandler().finally(() => {
      pendingRefreshPromise = null;
    });
  }
  return pendingRefreshPromise;
}

async function executeRequest<T>(
  path: string,
  init: RequestInit = {},
  allowAuthRetry = true
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: init.credentials ?? "include",
    headers,
  });

  // Transparently recover from 15-minute access token expiry on authenticated endpoints
  if (
    response.status === 401 &&
    allowAuthRetry &&
    typeof headers.Authorization === "string" &&
    headers.Authorization.startsWith("Bearer ") &&
    !path.startsWith("/api/v1/auth/refresh") &&
    !path.startsWith("/api/v1/auth/login")
  ) {
    const newAccessToken = await refreshAccessTokenSingleFlight();
    if (newAccessToken) {
      return executeRequest<T>(
        path,
        {
          ...init,
          headers: {
            ...headers,
            Authorization: `Bearer ${newAccessToken}`,
          },
        },
        false
      );
    }
  }

  if (!response.ok) {
    let message = "Something went wrong. Please try again.";
    let code = "REQUEST_FAILED";
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error?.message) message = body.error.message;
      if (body.error?.code) code = body.error.code;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(message, code, response.status);
  }

  return response.json() as Promise<T>;
}

export async function request<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const isDeduplicableGet = method === "GET" && !init.signal && !init.body;
  if (!isDeduplicableGet) {
    return executeRequest<T>(path, init, true);
  }

  const authHeader =
    (init.headers as Record<string, string> | undefined)?.Authorization ?? "";
  const key = `${path}|${authHeader}`;
  const existing = inFlightGetRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const promise = executeRequest<T>(path, init, true).finally(() => {
    inFlightGetRequests.delete(key);
  });
  inFlightGetRequests.set(key, promise);
  return promise;
}
