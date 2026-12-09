import { beforeEach, describe, expect, it } from "vitest";
import { MAX_NOTE_BYTES, PULL_PAGE_SIZE, type Note, type SyncResponse } from "../shared/note";
import worker, { type Env } from "../worker/index";
import { FakeD1 } from "./fake-d1";

const ORIGIN = "https://notes.example.com";
const PASSWORD = "correct-horse-battery";

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: `note_${Math.random().toString(36).slice(2, 12)}`,
    type: "image",
    title: "A cat",
    body: "a cat on a roof at night",
    fields: { negative: "blurry" },
    tags: ["cats"],
    pinned: false,
    createdAt: 1_000,
    updatedAt: 1_000,
    deleted: false,
    ...overrides,
  };
}

let db: FakeD1;
let env: Env;

beforeEach(() => {
  db = new FakeD1();
  env = {
    DB: db.asD1(),
    ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher,
    APP_PASSWORD: PASSWORD,
  };
});

async function call(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; origin?: string | null } = {},
): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json" });
  const origin = init.origin === undefined ? ORIGIN : init.origin;
  if (origin) headers.set("Origin", origin);
  if (init.cookie) headers.set("Cookie", init.cookie);
  const request = new Request(`${ORIGIN}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return worker.fetch(request as Parameters<typeof worker.fetch>[0], env);
}

async function login(): Promise<string> {
  const res = await call("/api/login", { body: { password: PASSWORD } });
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("Set-Cookie") ?? "";
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("Secure");
  expect(setCookie).toContain("SameSite=Strict");
  return setCookie.split(";")[0] ?? "";
}

async function syncCall(cookie: string, since: number, changes: Note[]): Promise<SyncResponse> {
  const res = await call("/api/sync", { body: { since, changes }, cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as SyncResponse;
}

describe("auth", () => {
  it("fails closed when no password is configured", async () => {
    env.APP_PASSWORD = undefined;
    const res = await call("/api/login", { body: { password: "" } });
    expect(res.status).toBe(503);
  });

  it("rejects a wrong password", async () => {
    const res = await call("/api/login", { body: { password: "nope-nope-nope" } });
    expect(res.status).toBe(401);
  });

  it("refuses sync without a session", async () => {
    const res = await call("/api/sync", { body: { since: 0, changes: [] } });
    expect(res.status).toBe(401);
  });

  it("refuses a forged session cookie", async () => {
    const res = await call("/api/sync", {
      body: { since: 0, changes: [] },
      cookie: "sid=v1.99999999999.forged",
    });
    expect(res.status).toBe(401);
  });

  it("refuses cross-origin writes", async () => {
    const cookie = await login();
    const evil = await call("/api/sync", {
      body: { since: 0, changes: [] },
      cookie,
      origin: "https://evil.example",
    });
    expect(evil.status).toBe(403);
    const missing = await call("/api/sync", { body: { since: 0, changes: [] }, cookie, origin: null });
    expect(missing.status).toBe(403);
  });

  it("reports session state and invalidates sessions when the password changes", async () => {
    const cookie = await login();
    const ok = await call("/api/session", { cookie });
    expect(await ok.json()).toEqual({ authenticated: true });
    env.APP_PASSWORD = "a-different-password";
    const after = await call("/api/session", { cookie });
    expect(await after.json()).toEqual({ authenticated: false });
  });

  it("applies the login rate limiter", async () => {
    env.LOGIN_LIMITER = { limit: async () => ({ success: false }) } as unknown as RateLimit;
    const res = await call("/api/login", { body: { password: PASSWORD } });
    expect(res.status).toBe(429);
  });
});

describe("sync", () => {
  it("stores notes and returns them to another device", async () => {
    const cookie = await login();
    const note = makeNote();
    const first = await syncCall(cookie, 0, [note]);
    expect(first.current).toEqual([]);
    expect(first.notes).toEqual([]); // the pushing device already has it
    expect(first.cursor).toBeGreaterThan(0);

    const other = await syncCall(cookie, 0, []);
    expect(other.notes).toEqual([note]);
    expect(other.cursor).toBe(first.cursor);

    const again = await syncCall(cookie, other.cursor, []);
    expect(again.notes).toEqual([]);
  });

  it("keeps the newer copy and returns it for a stale write", async () => {
    const cookie = await login();
    const note = makeNote({ updatedAt: 2_000, body: "newer" });
    await syncCall(cookie, 0, [note]);
    const stale = { ...note, updatedAt: 1_500, body: "older" };
    const res = await syncCall(cookie, 0, [stale]);
    expect(res.current).toEqual([note]);
    const pulled = await syncCall(cookie, 0, []);
    expect(pulled.notes[0]?.body).toBe("newer");
  });

  it("propagates deletions as tombstones", async () => {
    const cookie = await login();
    const note = makeNote();
    const first = await syncCall(cookie, 0, [note]);
    await syncCall(cookie, first.cursor, [{ ...note, deleted: true, updatedAt: 3_000 }]);
    const other = await syncCall(cookie, first.cursor, []);
    expect(other.notes).toHaveLength(1);
    expect(other.notes[0]?.deleted).toBe(true);
  });

  it("pages through more notes than fit in one response", async () => {
    const cookie = await login();
    const notes = Array.from({ length: PULL_PAGE_SIZE + 20 }, (_, i) =>
      makeNote({ id: `bulk_note_${String(i).padStart(4, "0")}`, updatedAt: 1_000 + i }),
    );
    for (let i = 0; i < notes.length; i += 50) {
      await syncCall(cookie, 0, notes.slice(i, i + 50));
    }
    const page1 = await syncCall(cookie, 0, []);
    expect(page1.notes).toHaveLength(PULL_PAGE_SIZE);
    expect(page1.more).toBe(true);
    const page2 = await syncCall(cookie, page1.cursor, []);
    expect(page2.notes).toHaveLength(20);
    expect(page2.more).toBe(false);
    const ids = new Set([...page1.notes, ...page2.notes].map((n) => n.id));
    expect(ids.size).toBe(notes.length);
  });

  it("round-trips a large transcript", async () => {
    const cookie = await login();
    const body = "User: hello\nAssistant: hi there\n".repeat(30_000); // about 1 MB
    const note = makeNote({ type: "chat", body });
    await syncCall(cookie, 0, [note]);
    const pulled = await syncCall(cookie, 0, []);
    expect(pulled.notes[0]?.body.length).toBe(body.length);
  });

  it("rejects a note over the size limit with a clear message", async () => {
    const cookie = await login();
    const note = makeNote({ body: "x".repeat(MAX_NOTE_BYTES + 10) });
    const res = await call("/api/sync", { body: { since: 0, changes: [note] }, cookie });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/limit/);
  });

  it("rejects malformed notes", async () => {
    const cookie = await login();
    const res = await call("/api/sync", {
      body: { since: 0, changes: [{ id: "bad id!", type: "image" }] },
      cookie,
    });
    expect(res.status).toBe(400);
  });
});

describe("static assets", () => {
  it("serves non-API paths from the asset binding", async () => {
    const res = await call("/", { method: "GET" });
    expect(await res.text()).toBe("asset");
  });
});
