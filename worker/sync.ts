import {
  MAX_CHANGES_PER_SYNC,
  PULL_PAGE_BYTES,
  PULL_PAGE_SIZE,
  validateNote,
  type Note,
  type SyncResponse,
} from "../shared/note";

const UPSERT_SQL = `
INSERT INTO notes (id, data, updated_at, deleted, seq)
VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(seq), 0) + 1 FROM notes))
ON CONFLICT (id) DO UPDATE SET
  data = excluded.data,
  updated_at = excluded.updated_at,
  deleted = excluded.deleted,
  seq = excluded.seq
WHERE excluded.updated_at > notes.updated_at`;

export class BadRequest extends Error {}

export function parseSyncRequest(body: unknown): { since: number; changes: Note[] } {
  if (typeof body !== "object" || body === null) throw new BadRequest("body must be an object");
  const { since, changes } = body as { since?: unknown; changes?: unknown };
  if (typeof since !== "number" || !Number.isSafeInteger(since) || since < 0) {
    throw new BadRequest("since must be a non-negative integer");
  }
  if (!Array.isArray(changes)) throw new BadRequest("changes must be an array");
  if (changes.length > MAX_CHANGES_PER_SYNC) {
    throw new BadRequest(`send at most ${MAX_CHANGES_PER_SYNC} changes per request`);
  }
  const notes: Note[] = [];
  const seen = new Set<string>();
  for (const change of changes) {
    const result = validateNote(change);
    if (!result.ok) throw new BadRequest(result.error);
    if (seen.has(result.note.id)) throw new BadRequest(`duplicate id ${result.note.id}`);
    seen.add(result.note.id);
    notes.push(result.note);
  }
  return { since, changes: notes };
}

function placeholders(count: number): string {
  return Array.from({ length: count }, (_, i) => `?${i + 1}`).join(", ");
}

/**
 * Applies `changes` with last-write-wins on `updatedAt`, then returns one page
 * of notes written after `since`. Notes this request just stored are left out
 * of the page (the client already has them), and changes the server refused
 * because it holds a newer copy come back in `current`.
 */
export async function sync(db: D1Database, since: number, changes: Note[]): Promise<SyncResponse> {
  const acceptedSeqs = new Set<number>();
  let current: Note[] = [];

  if (changes.length > 0) {
    const upsert = db.prepare(UPSERT_SQL);
    await db.batch(
      changes.map((n) => upsert.bind(n.id, JSON.stringify(n), n.updatedAt, n.deleted ? 1 : 0)),
    );

    const ids = changes.map((n) => n.id);
    const stored = await db
      .prepare(`SELECT id, updated_at, seq FROM notes WHERE id IN (${placeholders(ids.length)})`)
      .bind(...ids)
      .all<{ id: string; updated_at: number; seq: number }>();
    const sent = new Map(changes.map((n) => [n.id, n.updatedAt]));
    const refused: string[] = [];
    for (const row of stored.results) {
      if (row.updated_at === sent.get(row.id)) acceptedSeqs.add(row.seq);
      else refused.push(row.id);
    }
    if (refused.length > 0) {
      const rows = await db
        .prepare(`SELECT data FROM notes WHERE id IN (${placeholders(refused.length)})`)
        .bind(...refused)
        .all<{ data: string }>();
      current = rows.results.map((r) => JSON.parse(r.data) as Note);
    }
  }

  const index = await db
    .prepare(
      "SELECT seq, length(CAST(data AS BLOB)) AS size FROM notes WHERE seq > ?1 ORDER BY seq LIMIT ?2",
    )
    .bind(since, PULL_PAGE_SIZE + 1)
    .all<{ seq: number; size: number }>();

  const taken: number[] = [];
  let bytes = 0;
  for (const row of index.results) {
    if (taken.length === PULL_PAGE_SIZE) break;
    if (taken.length > 0 && bytes + row.size > PULL_PAGE_BYTES) break;
    taken.push(row.seq);
    bytes += row.size;
  }
  const more = index.results.length > taken.length;
  const cursor = taken.length > 0 ? (taken[taken.length - 1] ?? since) : since;

  const wanted = taken.filter((seq) => !acceptedSeqs.has(seq));
  let notes: Note[] = [];
  if (wanted.length > 0) {
    const rows = await db
      .prepare(`SELECT data FROM notes WHERE seq IN (${placeholders(wanted.length)}) ORDER BY seq`)
      .bind(...wanted)
      .all<{ data: string }>();
    notes = rows.results.map((r) => JSON.parse(r.data) as Note);
  }

  return { notes, current, cursor, more };
}
