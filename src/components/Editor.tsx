import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { MAX_NOTE_BYTES, byteLength, formatBytes, type Note } from "../../shared/note";
import { TYPE_DEFS, copyAllText, displayTitle, type FieldDef } from "../lib/noteTypes";
import {
  allTags,
  deleteNote,
  duplicateNote,
  fieldSuggestions,
  notesById,
  restoreNote,
  syncProblems,
  updateNote,
} from "../lib/store";
import { copyText, goBack, openNote, relativeTime, replaceNote, shareText, toast } from "../lib/ui";
import { Icon } from "./Icon";

type Draft = Pick<Note, "title" | "body" | "fields" | "tags">;

/** Above this length the textarea scrolls internally instead of growing, to keep typing fast. */
const AUTOGROW_LIMIT = 40_000;
const SAVE_DELAY_MS = 400;

function AutoTextarea(props: {
  id: string;
  value: string;
  placeholder?: string;
  onInput: (value: string) => void;
  mono?: boolean;
  minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const big = props.value.length > AUTOGROW_LIMIT;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (big) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value, big]);
  return (
    <textarea
      id={props.id}
      ref={ref}
      class={`input textarea ${props.mono ? "mono" : ""} ${big ? "textarea-big" : ""}`}
      rows={props.minRows ?? 3}
      value={props.value}
      placeholder={props.placeholder}
      onInput={(e) => props.onInput(e.currentTarget.value)}
      spellcheck
    />
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  return (
    <button
      type="button"
      class="mini-btn"
      onClick={() => void copyText(text, `${label} copied`)}
      disabled={!text.trim()}
      aria-label={`Copy ${label.toLowerCase()}`}
    >
      <Icon name="copy" size={16} />
      <span>Copy</span>
    </button>
  );
}

function FieldEditor({
  def,
  value,
  onChange,
}: {
  def: FieldDef;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `field-${def.key}`;
  const suggestions = def.suggest ? fieldSuggestions(def.key).filter((s) => s !== value) : [];
  return (
    <section class="field">
      <div class="field-head">
        <label class="field-label" for={id}>
          {def.label}
        </label>
        {def.counter && <span class="counter">{value.length} chars</span>}
        {def.copy && <CopyButton text={value} label={def.label} />}
      </div>
      {def.kind === "textarea" ? (
        <AutoTextarea id={id} value={value} placeholder={def.placeholder} onInput={onChange} minRows={2} />
      ) : (
        <input
          id={id}
          class="input"
          type="text"
          value={value}
          placeholder={def.placeholder}
          onInput={(e) => onChange(e.currentTarget.value)}
          autocomplete="off"
        />
      )}
      {(def.options || suggestions.length > 0) && (
        <div class="chips chips-wrap">
          {(def.options ?? suggestions.slice(0, 6)).map((opt) => (
            <button
              type="button"
              key={opt}
              class={`chip chip-small ${value === opt ? "chip-on" : ""}`}
              onClick={() => onChange(value === opt ? "" : opt)}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const suggestions = allTags.value.filter((t) => !tags.includes(t) && t.startsWith(text.toLowerCase())).slice(0, 8);

  function add(raw: string) {
    const parts = raw
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, "").trim().toLowerCase())
      .filter((t) => t && t.length <= 40);
    const next = [...tags];
    for (const p of parts) if (!next.includes(p)) next.push(p);
    if (next.length !== tags.length) onChange(next.slice(0, 30));
    setText("");
  }

  return (
    <section class="field">
      <label class="field-label" for="tag-input">
        Tags
      </label>
      <div class="tag-box">
        {tags.map((t) => (
          <button type="button" key={t} class="tag tag-removable" onClick={() => onChange(tags.filter((x) => x !== t))}>
            #{t} <Icon name="x" size={12} />
          </button>
        ))}
        <input
          id="tag-input"
          class="tag-input"
          type="text"
          value={text}
          placeholder={tags.length ? "Add tag" : "Add tags, e.g. portrait, lofi"}
          onInput={(e) => {
            const v = e.currentTarget.value;
            if (/[,\s]$/.test(v)) add(v);
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && tags.length) {
              onChange(tags.slice(0, -1));
            }
          }}
          onBlur={() => text && add(text)}
          autocapitalize="none"
          autocomplete="off"
          enterKeyHint="done"
        />
      </div>
      {suggestions.length > 0 && (
        <div class="chips chips-wrap">
          {suggestions.map((t) => (
            <button type="button" key={t} class="chip chip-small" onClick={() => add(t)}>
              #{t}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function Editor({ id }: { id: string }) {
  const note = notesById.value.get(id);
  const [draft, setDraft] = useState<Draft | null>(note ? pickDraft(note) : null);
  const [menuOpen, setMenuOpen] = useState(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef<Draft | null>(draft);
  latest.current = draft;

  function flush() {
    clearTimeout(timer.current);
    if (!dirty.current || !latest.current) return;
    dirty.current = false;
    void updateNote(id, latest.current);
  }

  // Take in server updates while there are no unsaved local edits.
  useEffect(() => {
    if (note && !dirty.current) setDraft(pickDraft(note));
  }, [note?.updatedAt]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [id]);

  if (!note || !draft) {
    return (
      <div class="screen">
        <header class="topbar">
          <div class="topbar-row">
            <button class="icon-btn" aria-label="Back" onClick={goBack}>
              <Icon name="back" />
            </button>
          </div>
        </header>
        <main class="empty">
          <p class="muted">This note isn't on this device yet. It may still be syncing.</p>
        </main>
      </div>
    );
  }

  const def = TYPE_DEFS[note.type];

  function patch(p: Partial<Draft>) {
    setDraft((d) => (d ? { ...d, ...p } : d));
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  }

  function setField(key: string, value: string) {
    const fields = { ...draft!.fields };
    if (value) fields[key] = value;
    else delete fields[key];
    patch({ fields });
  }

  const current: Note = { ...note, ...draft };
  const size = byteLength(current.body);
  const tooBig = size > MAX_NOTE_BYTES * 0.98;
  const problem = syncProblems.value.get(id);
  const parent = note.parentId ? notesById.value.get(note.parentId) : undefined;

  async function onDelete() {
    setMenuOpen(false);
    flush();
    await deleteNote(id);
    goBack();
    toast("Note deleted", { label: "Undo", run: () => void restoreNote(id) }, 6000);
  }

  async function onDuplicate() {
    setMenuOpen(false);
    flush();
    const copy = await duplicateNote(id);
    if (copy) {
      replaceNote(copy.id);
      toast("Variant created");
    }
  }

  return (
    <div class="screen">
      <header class="topbar">
        <div class="topbar-row">
          <button
            class="icon-btn"
            aria-label="Back"
            onClick={() => {
              flush();
              goBack();
            }}
          >
            <Icon name="back" />
          </button>
          <span class={`type-pill type-${note.type}`}>{def.label}</span>
          <div class="spacer" />
          <button
            class={`icon-btn ${note.pinned ? "active" : ""}`}
            aria-label={note.pinned ? "Unpin" : "Pin"}
            onClick={() => {
              flush();
              void updateNote(id, { pinned: !note.pinned });
            }}
          >
            <Icon name="pin" />
          </button>
          <button
            class="icon-btn"
            aria-label="Copy all"
            onClick={() => void copyText(copyAllText(current), "Everything copied")}
          >
            <Icon name="copy" />
          </button>
          <button class="icon-btn" aria-label="More actions" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <Icon name="more" />
          </button>
        </div>
        {menuOpen && (
          <div class="menu" role="menu">
            <button role="menuitem" onClick={() => void onDuplicate()}>
              <Icon name="dup" /> Duplicate as variant
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void shareText(displayTitle(current), copyAllText(current));
              }}
            >
              <Icon name="share" /> Share
            </button>
            <button role="menuitem" class="danger" onClick={() => void onDelete()}>
              <Icon name="trash" /> Delete
            </button>
          </div>
        )}
      </header>

      <main class="editor" onClick={() => menuOpen && setMenuOpen(false)}>
        {problem && <p class="banner banner-bad">This note can't sync: {problem}</p>}
        {tooBig && (
          <p class="banner banner-bad">
            This note is {formatBytes(size)}; notes sync up to {formatBytes(MAX_NOTE_BYTES)}. Split it into two notes.
          </p>
        )}
        <input
          class="title-input"
          type="text"
          value={draft.title}
          placeholder={note.type === "song" ? "Song title" : "Title"}
          onInput={(e) => patch({ title: e.currentTarget.value })}
          aria-label="Title"
          maxLength={300}
        />
        {note.type === "song" && draft.title && (
          <div class="title-copy">
            <CopyButton text={draft.title} label="Title" />
          </div>
        )}

        <section class="field">
          <div class="field-head">
            <label class="field-label" for="body">
              {def.bodyLabel}
            </label>
            <span class="counter">
              {draft.body.length.toLocaleString()} chars
              {size > 50_000 ? ` · ${formatBytes(size)}` : ""}
            </span>
            <CopyButton text={draft.body} label={def.bodyLabel} />
          </div>
          <AutoTextarea
            id="body"
            value={draft.body}
            placeholder={def.bodyPlaceholder}
            onInput={(body) => patch({ body })}
            mono={def.monoBody}
            minRows={note.type === "text" || note.type === "chat" ? 8 : 5}
          />
        </section>

        {def.fields.map((f) => (
          <FieldEditor key={f.key} def={f} value={draft.fields[f.key] ?? ""} onChange={(v) => setField(f.key, v)} />
        ))}

        <TagEditor tags={draft.tags} onChange={(tags) => patch({ tags })} />

        <footer class="meta">
          {parent && !parent.deleted && (
            <button class="link-btn" onClick={() => openNote(parent.id)}>
              Variant of “{displayTitle(parent)}”
            </button>
          )}
          <span>Edited {relativeTime(note.updatedAt)}</span>
          <span>Created {new Date(note.createdAt).toLocaleString()}</span>
        </footer>
      </main>
    </div>
  );
}

function pickDraft(note: Note): Draft {
  return { title: note.title, body: note.body, fields: { ...note.fields }, tags: [...note.tags] };
}
