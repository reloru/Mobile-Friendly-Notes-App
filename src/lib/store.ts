import { computed, signal } from "@preact/signals";
import type { Note, NoteType } from "../../shared/note";
import * as db from "./db";

export type AuthState = "checking" | "signed-in" | "signed-out" | "offline";
export type SyncState =
  | { kind: "idle"; at?: number }
  | { kind: "syncing" }
  | { kind: "offline" }
  | { kind: "error"; message: string };

export const notesById = signal<Map<string, Note>>(new Map());
export const auth = signal<AuthState>("checking");
export const syncState = signal<SyncState>({ kind: "idle" });
export const pendingCount = signal(0);
/** Queued notes the server would refuse, by id, with the reason. */
export const syncProblems = signal<Map<string, string>>(new Map());

export const liveNotes = computed(() =>
  [...notesById.value.values()]
    .filter((n) => !n.deleted)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
);

export const allTags = computed(() => {
  const counts = new Map<string, number>();
  for (const n of liveNotes.value) for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
});

/** Previously used values of a field across all notes, most frequent first. */
export function fieldSuggestions(key: string): string[] {
  const counts = new Map<string, number>();
  for (const n of liveNotes.value) {
    const v = n.fields[key]?.trim();
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 12);
}

let onLocalChange: () => void = () => {};
export function setLocalChangeHandler(fn: () => void): void {
  onLocalChange = fn;
}

export function applyNotes(notes: Note[]): void {
  if (notes.length === 0) return;
  const next = new Map(notesById.value);
  for (const n of notes) next.set(n.id, n);
  notesById.value = next;
}

export async function loadLocal(): Promise<void> {
  const notes = await db.loadAll();
  notesById.value = new Map(notes.map((n) => [n.id, n]));
  pendingCount.value = (await db.outboxEntries()).length;
}

/** Monotonic clock so two quick edits never share a timestamp. */
let lastStamp = 0;
function stamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

function newId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

async function persist(note: Note): Promise<void> {
  applyNotes([note]);
  await db.saveLocal(note);
  pendingCount.value = (await db.outboxEntries()).length;
  onLocalChange();
}

export async function createNote(type: NoteType, init: Partial<Note> = {}): Promise<Note> {
  const now = stamp();
  const note: Note = {
    id: newId(),
    type,
    title: "",
    body: "",
    fields: {},
    tags: [],
    pinned: false,
    createdAt: now,
    updatedAt: now,
    deleted: false,
    ...init,
  };
  note.createdAt = now;
  note.updatedAt = now;
  await persist(note);
  return note;
}

export async function updateNote(id: string, patch: Partial<Omit<Note, "id" | "createdAt">>): Promise<void> {
  const existing = notesById.value.get(id);
  if (!existing) return;
  await persist({ ...existing, ...patch, updatedAt: stamp() });
}

export async function duplicateNote(id: string): Promise<Note | undefined> {
  const source = notesById.value.get(id);
  if (!source) return undefined;
  const title = source.title.trim() ? `${source.title.trim()} (variant)` : "";
  return createNote(source.type, {
    title,
    body: source.body,
    fields: { ...source.fields },
    tags: [...source.tags],
    parentId: source.id,
  });
}

export async function deleteNote(id: string): Promise<void> {
  await updateNote(id, { deleted: true, pinned: false });
}

export async function restoreNote(id: string): Promise<void> {
  await updateNote(id, { deleted: false });
}
