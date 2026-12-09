import {
  MAX_CHANGES_PER_SYNC,
  PUSH_BATCH_BYTES,
  byteLength,
  validateNote,
  type Note,
} from "../../shared/note";
import { ApiError, NetworkError, api } from "./api";
import * as db from "./db";
import { applyNotes, auth, pendingCount, syncProblems, syncState } from "./store";

const CURSOR_KEY = "cursor";

let running: Promise<void> | null = null;
let again = false;

/** Runs a sync now, or once more after the one in flight finishes. */
export function requestSync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

let debounceTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSync(delayMs = 1500): void {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void requestSync(), delayMs);
}

/**
 * Picks the next batch of queued notes, bounded by count and size. Notes the
 * server would refuse stay queued but are left out, so one bad note cannot
 * hold back the rest; they are reported through `syncProblems`.
 */
export async function nextBatch(entries: Array<[string, number]>): Promise<Note[]> {
  const batch: Note[] = [];
  const problems = new Map<string, string>();
  let bytes = 0;
  for (const [id] of entries) {
    if (batch.length >= MAX_CHANGES_PER_SYNC) break;
    const note = await db.getNote(id);
    if (!note) continue;
    const check = validateNote(note);
    if (!check.ok) {
      problems.set(id, check.error);
      continue;
    }
    const size = byteLength(JSON.stringify(note));
    if (batch.length > 0 && bytes + size > PUSH_BATCH_BYTES) break;
    batch.push(note);
    bytes += size;
  }
  syncProblems.value = problems;
  return batch;
}

/**
 * Applies server copies, skipping any note that has a newer local edit queued
 * (that edit wins and gets pushed on the next round).
 */
async function applyFromServer(notes: Note[]): Promise<void> {
  if (notes.length === 0) return;
  const queued = new Map(await db.outboxEntries());
  const accepted = notes.filter((n) => {
    const local = queued.get(n.id);
    return local === undefined || local <= n.updatedAt;
  });
  await db.saveFromServer(accepted);
  await db.clearOutbox(accepted.map((n) => ({ id: n.id, updatedAt: n.updatedAt })));
  applyNotes(accepted);
}

async function syncOnce(): Promise<void> {
  if (auth.value === "signed-out") return;
  syncState.value = { kind: "syncing" };
  try {
    let cursor = (await db.getMeta<number>(CURSOR_KEY)) ?? 0;
    // Push every queued edit, pulling alongside each push.
    for (;;) {
      const entries = await db.outboxEntries();
      const batch = await nextBatch(entries);
      const res = await api.sync({ since: cursor, changes: batch });
      await db.clearOutbox(batch.map((n) => ({ id: n.id, updatedAt: n.updatedAt })));
      await applyFromServer([...res.notes, ...res.current]);
      cursor = res.cursor;
      await db.setMeta(CURSOR_KEY, cursor);
      pendingCount.value = (await db.outboxEntries()).length;
      if (batch.length === 0 && !res.more) break;
    }
    auth.value = "signed-in";
    syncState.value = { kind: "idle", at: Date.now() };
  } catch (err) {
    if (err instanceof NetworkError) {
      syncState.value = { kind: "offline" };
    } else if (err instanceof ApiError && err.status === 401) {
      auth.value = "signed-out";
      syncState.value = { kind: "idle" };
    } else {
      syncState.value = { kind: "error", message: err instanceof Error ? err.message : String(err) };
    }
  }
}

/** Keeps the app in sync while it is open: on focus, when back online, and every minute. */
export function startBackgroundSync(): void {
  window.addEventListener("online", () => void requestSync());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void requestSync();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void requestSync();
  }, 60_000);
}
