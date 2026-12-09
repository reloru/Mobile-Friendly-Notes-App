import type { AiRequest, AiResponse } from "../../shared/ai";
import type { SyncRequest, SyncResponse } from "../../shared/note";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Thrown when the request never reached the server (offline, DNS, etc.). */
export class NetworkError extends Error {}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : "network error");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON error page; fall through to the status check.
  }
  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const api = {
  session: () => request<{ authenticated: boolean }>("/api/session"),
  login: (password: string) => request<{ ok: true }>("/api/login", { password }),
  logout: () => request<{ ok: true }>("/api/logout", {}),
  sync: (body: SyncRequest) => request<SyncResponse>("/api/sync", body),
  ai: (body: AiRequest) => request<AiResponse>("/api/ai", body),
};
