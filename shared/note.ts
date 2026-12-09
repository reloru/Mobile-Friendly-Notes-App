export const NOTE_TYPES = ["image", "video", "song", "chat", "text", "snippet"] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

export interface Note {
  id: string;
  type: NoteType;
  title: string;
  /** Main text: the prompt, the lyrics, the pasted transcript, the note body or the snippet. */
  body: string;
  /** Type-specific extra fields, keyed by the field ids in FIELD_DEFS. */
  fields: Record<string, string>;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  /** Client clock in ms. Sync keeps whichever copy has the larger value. */
  updatedAt: number;
  deleted: boolean;
  /** Set when the note was duplicated from another note as a variant. */
  parentId?: string;
}

/** D1 rows top out at 2,000,000 bytes; keep headroom for the JSON wrapper and other columns. */
export const MAX_NOTE_BYTES = 1_800_000;
export const MAX_TAGS = 30;
export const MAX_TAG_LENGTH = 40;
export const MAX_TITLE_LENGTH = 300;
export const MAX_FIELDS = 30;
export const MAX_FIELD_KEY_LENGTH = 40;

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function isNoteType(value: unknown): value is NoteType {
  return typeof value === "string" && (NOTE_TYPES as readonly string[]).includes(value);
}

export type ValidationResult = { ok: true; note: Note } | { ok: false; error: string };

/**
 * Checks an untrusted value against the Note shape and returns a clean copy
 * containing only known keys.
 */
export function validateNote(input: unknown): ValidationResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "note must be an object" };
  }
  const n = input as Record<string, unknown>;
  if (typeof n.id !== "string" || !ID_RE.test(n.id)) return { ok: false, error: "invalid id" };
  if (!isNoteType(n.type)) return { ok: false, error: `invalid type for ${n.id}` };
  if (typeof n.title !== "string" || n.title.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: `invalid title for ${n.id}` };
  }
  if (typeof n.body !== "string") return { ok: false, error: `invalid body for ${n.id}` };
  if (typeof n.fields !== "object" || n.fields === null || Array.isArray(n.fields)) {
    return { ok: false, error: `invalid fields for ${n.id}` };
  }
  const fieldEntries = Object.entries(n.fields as Record<string, unknown>);
  if (fieldEntries.length > MAX_FIELDS) return { ok: false, error: `too many fields for ${n.id}` };
  const fields: Record<string, string> = {};
  for (const [key, value] of fieldEntries) {
    if (key.length === 0 || key.length > MAX_FIELD_KEY_LENGTH || typeof value !== "string") {
      return { ok: false, error: `invalid field ${key} for ${n.id}` };
    }
    fields[key] = value;
  }
  if (!Array.isArray(n.tags) || n.tags.length > MAX_TAGS) {
    return { ok: false, error: `invalid tags for ${n.id}` };
  }
  const tags: string[] = [];
  for (const tag of n.tags) {
    if (typeof tag !== "string" || tag.length === 0 || tag.length > MAX_TAG_LENGTH) {
      return { ok: false, error: `invalid tag for ${n.id}` };
    }
    tags.push(tag);
  }
  if (typeof n.pinned !== "boolean") return { ok: false, error: `invalid pinned for ${n.id}` };
  if (typeof n.deleted !== "boolean") return { ok: false, error: `invalid deleted for ${n.id}` };
  if (!isTimestamp(n.createdAt) || !isTimestamp(n.updatedAt)) {
    return { ok: false, error: `invalid timestamps for ${n.id}` };
  }
  if (n.parentId !== undefined && (typeof n.parentId !== "string" || !ID_RE.test(n.parentId))) {
    return { ok: false, error: `invalid parentId for ${n.id}` };
  }

  const note: Note = {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    fields,
    tags,
    pinned: n.pinned,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    deleted: n.deleted,
  };
  if (typeof n.parentId === "string") note.parentId = n.parentId;

  const bytes = byteLength(JSON.stringify(note));
  if (bytes > MAX_NOTE_BYTES) {
    return {
      ok: false,
      error: `note ${n.id} is ${formatBytes(bytes)}; the limit is ${formatBytes(MAX_NOTE_BYTES)}`,
    };
  }
  return { ok: true, note };
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface SyncRequest {
  since: number;
  changes: Note[];
}

export interface SyncResponse {
  /** Notes written on the server after `since`, oldest first. */
  notes: Note[];
  /** The server's copy of every note sent in `changes`, after merging. */
  current: Note[];
  cursor: number;
  more: boolean;
}

export const MAX_CHANGES_PER_SYNC = 50;
/** Clients stop adding notes to one push once it reaches this size (a single larger note still goes alone). */
export const PUSH_BATCH_BYTES = 6 * 1024 * 1024;
/** D1 allows at most 100 bound parameters per query; the pull fetches a page with one `IN (...)`. */
export const PULL_PAGE_SIZE = 100;
export const PULL_PAGE_BYTES = 8 * 1024 * 1024;
