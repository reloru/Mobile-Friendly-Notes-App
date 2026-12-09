import { useSignal } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { Note, NoteType } from "../../shared/note";
import { TYPE_DEFS, TYPE_ORDER, displayTitle, matchesQuery, previewText } from "../lib/noteTypes";
import { createNote, liveNotes, pendingCount, syncProblems, syncState, updateNote } from "../lib/store";
import { requestSync } from "../lib/sync";
import { copyText, openNote, openSettings, relativeTime } from "../lib/ui";
import { Icon } from "./Icon";

type Filter = "all" | "pinned" | NoteType;

const FILTER_KEY = "notes.filter";

function readFilter(): Filter {
  try {
    const v = localStorage.getItem(FILTER_KEY);
    if (v === "all" || v === "pinned" || (v && v in TYPE_DEFS)) return v as Filter;
  } catch {
    // Storage can be unavailable in private mode.
  }
  return "all";
}

function SyncBadge() {
  const s = syncState.value;
  const pending = pendingCount.value;
  const problems = syncProblems.value.size;
  let label = "Synced";
  let tone = "ok";
  if (s.kind === "syncing") {
    label = "Syncing…";
    tone = "busy";
  } else if (s.kind === "offline") {
    label = pending ? `Offline · ${pending} waiting` : "Offline";
    tone = "warn";
  } else if (s.kind === "error") {
    label = "Sync error";
    tone = "bad";
  } else if (problems) {
    label = `${problems} can't sync`;
    tone = "bad";
  } else if (pending) {
    label = `${pending} waiting`;
    tone = "warn";
  }
  return (
    <button
      class={`sync-badge sync-${tone}`}
      onClick={() => void requestSync()}
      title={s.kind === "error" ? s.message : "Sync now"}
    >
      <Icon name="cloud" size={16} />
      <span>{label}</span>
    </button>
  );
}

function NoteCard({ note }: { note: Note }) {
  const def = TYPE_DEFS[note.type];
  const preview = previewText(note);
  return (
    <li class={`card type-${note.type}`}>
      <button class="card-main" onClick={() => openNote(note.id)}>
        <div class="card-top">
          <span class={`type-pill type-${note.type}`}>{def.short}</span>
          {note.pinned && (
            <span class="pin-mark" aria-label="Pinned">
              <Icon name="pin" size={14} />
            </span>
          )}
          <span class="card-time">{relativeTime(note.updatedAt)}</span>
        </div>
        <div class="card-title">{displayTitle(note)}</div>
        {preview && <div class="card-preview">{preview}</div>}
        {note.tags.length > 0 && (
          <div class="card-tags">
            {note.tags.slice(0, 5).map((t) => (
              <span class="tag" key={t}>
                #{t}
              </span>
            ))}
          </div>
        )}
      </button>
      <div class="card-actions">
        <button
          class="icon-btn"
          aria-label={`Copy ${def.bodyLabel.toLowerCase()}`}
          onClick={() => void copyText(note.body, `${def.bodyLabel} copied`)}
          disabled={!note.body}
        >
          <Icon name="copy" />
        </button>
        <button
          class={`icon-btn ${note.pinned ? "active" : ""}`}
          aria-label={note.pinned ? "Unpin" : "Pin"}
          onClick={() => void updateNote(note.id, { pinned: !note.pinned })}
        >
          <Icon name="pin" />
        </button>
      </div>
    </li>
  );
}

export function NoteList() {
  const query = useSignal("");
  const filter = useSignal<Filter>(readFilter());
  const picking = useSignal(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FILTER_KEY, filter.value);
    } catch {
      // Ignore storage failures.
    }
  }, [filter.value]);

  useEffect(() => {
    const y = history.state?.scrollY;
    if (typeof y === "number") requestAnimationFrame(() => window.scrollTo(0, y));
  }, []);

  const notes = liveNotes.value;
  const visible = useMemo(
    () =>
      notes.filter((n) => {
        // Snippets are building blocks, so "All" leaves them out; they have their own filter.
        if (filter.value === "all") {
          if (n.type === "snippet") return false;
        } else if (filter.value === "pinned") {
          if (!n.pinned) return false;
        } else if (n.type !== filter.value) {
          return false;
        }
        return matchesQuery(n, query.value);
      }),
    [notes, filter.value, query.value],
  );

  async function create(type: NoteType) {
    picking.value = false;
    const note = await createNote(type);
    openNote(note.id);
  }

  const filters: Array<{ id: Filter; label: string }> = [
    { id: "all", label: "All" },
    { id: "pinned", label: "Pinned" },
    ...TYPE_ORDER.map((t) => ({ id: t as Filter, label: TYPE_DEFS[t].short + (t === "snippet" ? "s" : "") })),
  ];

  return (
    <div class="screen">
      <header class="topbar list-topbar">
        <div class="topbar-row">
          <h1 class="app-title">Notes</h1>
          <SyncBadge />
          <button class="icon-btn" aria-label="Settings" onClick={openSettings}>
            <Icon name="settings" />
          </button>
        </div>
        <label class="search">
          <Icon name="search" size={18} />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search notes, or #tag"
            value={query.value}
            onInput={(e) => (query.value = e.currentTarget.value)}
            enterKeyHint="search"
            autocomplete="off"
          />
          {query.value && (
            <button class="search-clear" aria-label="Clear search" onClick={() => (query.value = "")}>
              <Icon name="x" size={16} />
            </button>
          )}
        </label>
        <nav class="chips" aria-label="Filter by type">
          {filters.map((f) => (
            <button
              key={f.id}
              class={`chip ${filter.value === f.id ? "chip-on" : ""} ${f.id in TYPE_DEFS ? `type-${f.id}` : ""}`}
              aria-pressed={filter.value === f.id}
              onClick={() => (filter.value = f.id)}
            >
              {f.label}
            </button>
          ))}
        </nav>
      </header>

      <main class="list-main">
        {visible.length === 0 ? (
          <div class="empty">
            {notes.length === 0 ? (
              <>
                <p class="empty-title">No notes yet</p>
                <p class="muted">Tap + to save an image or video prompt, a Suno song, or paste a chat transcript.</p>
              </>
            ) : (
              <p class="muted">Nothing matches.</p>
            )}
          </div>
        ) : (
          <ul class="cards">
            {visible.map((n) => (
              <NoteCard key={n.id} note={n} />
            ))}
          </ul>
        )}
      </main>

      <button class="fab" aria-label="New note" onClick={() => (picking.value = true)}>
        <Icon name="plus" size={28} />
      </button>

      {picking.value && (
        <div class="sheet-backdrop" onClick={() => (picking.value = false)}>
          <div class="sheet" role="dialog" aria-label="New note" onClick={(e) => e.stopPropagation()}>
            <div class="sheet-handle" />
            <h2 class="sheet-title">New</h2>
            <div class="type-grid">
              {TYPE_ORDER.map((t) => (
                <button key={t} class={`type-option type-${t}`} onClick={() => void create(t)}>
                  <span class={`type-dot type-${t}`} />
                  <span>{TYPE_DEFS[t].label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
