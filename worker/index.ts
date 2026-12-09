import {
  MIN_PASSWORD_LENGTH,
  SESSION_COOKIE,
  clearedSessionCookie,
  constantTimeEqual,
  createSessionToken,
  readCookie,
  sessionCookie,
  verifySessionToken,
} from "./auth";
import { parseAiRequest, runAi } from "./ai";
import { BadRequest, parseSyncRequest, sync } from "./sync";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  LOGIN_LIMITER?: RateLimit;
  AI_LIMITER?: RateLimit;
  APP_PASSWORD?: string;
}

/** Sync bodies can carry several large transcripts. */
const MAX_BODY_BYTES = 20 * 1024 * 1024;

function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { ...init, headers });
}

function error(status: number, message: string): Response {
  return json({ error: message }, { status });
}

async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > MAX_BODY_BYTES) throw new BadRequest("request body too large");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new BadRequest("request body too large");
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequest("body is not valid JSON");
  }
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const password = env.APP_PASSWORD ?? "";
  if (password.length < MIN_PASSWORD_LENGTH) {
    return error(503, "The server has no APP_PASSWORD configured.");
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("Origin");
    if (origin !== url.origin) return error(403, "Cross-origin request refused.");
  }

  const route = `${request.method} ${url.pathname}`;

  if (route === "POST /api/login") {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    if (env.LOGIN_LIMITER) {
      const { success } = await env.LOGIN_LIMITER.limit({ key: `login:${ip}` });
      if (!success) return error(429, "Too many attempts. Wait a minute and try again.");
    }
    const body = (await readJson(request)) as { password?: unknown };
    if (typeof body.password !== "string" || !(await constantTimeEqual(body.password, password))) {
      return error(401, "Wrong password.");
    }
    const token = await createSessionToken(password, nowSeconds());
    return json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(token) } });
  }

  if (route === "POST /api/logout") {
    return json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie() } });
  }

  const token = readCookie(request, SESSION_COOKIE);
  const session = token
    ? await verifySessionToken(password, token, nowSeconds())
    : ({ valid: false } as const);

  if (route === "GET /api/session") {
    return json({ authenticated: session.valid });
  }

  if (!session.valid) return error(401, "Not signed in.");

  const headers = new Headers();
  if (session.refresh) {
    headers.append("Set-Cookie", sessionCookie(await createSessionToken(password, nowSeconds())));
  }

  if (route === "POST /api/sync") {
    const { since, changes } = parseSyncRequest(await readJson(request));
    return json(await sync(env.DB, since, changes), { headers });
  }

  if (route === "POST /api/ai") {
    if (!env.AI) return error(503, "AI is not configured on this server.");
    if (env.AI_LIMITER) {
      const { success } = await env.AI_LIMITER.limit({ key: "ai" });
      if (!success) return error(429, "Too many AI requests. Wait a minute.");
    }
    const aiRequest = parseAiRequest(await readJson(request));
    try {
      return json(await runAi(env.AI, aiRequest), { headers });
    } catch (err) {
      console.error("ai error", aiRequest.task, err);
      return error(502, "The AI request failed. Try again.");
    }
  }

  return error(404, "Not found.");
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        if (err instanceof BadRequest) return error(400, err.message);
        console.error("api error", url.pathname, err);
        return error(500, "Server error.");
      }
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
