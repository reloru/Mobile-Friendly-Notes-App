import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Note } from "../../shared/note";

interface NotesDB extends DBSchema {
  notes: { key: string; value: Note };
  /** Notes edited locally and not yet accepted by the server, keyed by id, valued by the edit's updatedAt. */
  outbox: { key: string; value: number };
  meta: { key: string; value: number | string };
}

let dbPromise: Promise<IDBPDatabase<NotesDB>> | null = null;

function db(): Promise<IDBPDatabase<NotesDB>> {
  dbPromise ??= openDB<NotesDB>("notes-app", 1, {
    upgrade(database) {
      database.createObjectStore("notes", { keyPath: "id" });
      database.createObjectStore("outbox");
      database.createObjectStore("meta");
    },
  });
  return dbPromise;
}

export async function loadAll(): Promise<Note[]> {
  return (await db()).getAll("notes");
}

/** Saves a local edit and queues it for upload. */
export async function saveLocal(note: Note): Promise<void> {
  const tx = (await db()).transaction(["notes", "outbox"], "readwrite");
  await Promise.all([tx.objectStore("notes").put(note), tx.objectStore("outbox").put(note.updatedAt, note.id), tx.done]);
}

/** Stores copies that came from the server without queuing them. */
export async function saveFromServer(notes: Note[]): Promise<void> {
  if (notes.length === 0) return;
  const tx = (await db()).transaction("notes", "readwrite");
  await Promise.all([...notes.map((n) => tx.store.put(n)), tx.done]);
}

export async function outboxEntries(): Promise<Array<[string, number]>> {
  const database = await db();
  const tx = database.transaction("outbox");
  const keys = await tx.store.getAllKeys();
  const values = await tx.store.getAll();
  await tx.done;
  return keys.map((k, i) => [k, values[i] ?? 0]);
}

export async function getNote(id: string): Promise<Note | undefined> {
  return (await db()).get("notes", id);
}

/** Removes outbox entries whose queued edit has been handled, unless a newer edit happened since. */
export async function clearOutbox(handled: Array<{ id: string; updatedAt: number }>): Promise<void> {
  const tx = (await db()).transaction("outbox", "readwrite");
  for (const { id, updatedAt } of handled) {
    const queued = await tx.store.get(id);
    if (queued !== undefined && queued <= updatedAt) await tx.store.delete(id);
  }
  await tx.done;
}

export async function getMeta<T extends number | string>(key: string): Promise<T | undefined> {
  return (await db()).get("meta", key) as Promise<T | undefined>;
}

export async function setMeta(key: string, value: number | string): Promise<void> {
  await (await db()).put("meta", value, key);
}

export async function wipe(): Promise<void> {
  const tx = (await db()).transaction(["notes", "outbox", "meta"], "readwrite");
  await Promise.all([
    tx.objectStore("notes").clear(),
    tx.objectStore("outbox").clear(),
    tx.objectStore("meta").clear(),
    tx.done,
  ]);
}
