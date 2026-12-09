import type { Ref } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { TASKS_FOR_TYPE } from "../../shared/ai";
import { MAX_NOTE_BYTES, byteLength, formatBytes, type Note } from "../../shared/note";
import { LYRIC_TAGS, TYPE_DEFS, copyAllText, displayTitle, type FieldDef } from "../lib/noteTypes";
import {
  allTags,
  createNote,
  deleteNote,
  duplicateNote,
  fieldSuggestions,
  notesById,
  restoreNote,
  syncProblems,
  updateNote,
} from "../lib/store";
import { insertLine, insertPhrase } from "../lib/text";
import { copyText, goBack, openNote, relativeTime, replaceNote, shareText, toast } from "../lib/ui";
import { AiSheet, type AiActions } from "./AiSheet";
import { Icon } from "./Icon";
import { SnippetSheet } from "./SnippetSheet";
import { TranscriptView } from "./TranscriptView";

type Draft = Pick<Note, "title" | "body" | "fields" | "tags">;
type TextEl = HTMLTextAreaElement | HTMLInputElement;
type Caret = { key: string; start: number; end: number };

/** Above this length the textarea scrolls internally instead of growing, to keep typing fast. */
const AUTOGROW_LIMIT = 40_000;
const SAVE_DELAY_MS = 400;

interface TextProps {
  id: string;
  fieldKey: string;
  value: string;
  placeholder?: string;
  onInput: (value: string) => void;
  onCaret: (key: string, el: TextEl) => void;
  elRef: (key: string, el: TextEl | null) => void;
}

function AutoTextarea(props: TextProps & { mono?: boolean; minRows?: number }) {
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
  const track = (e: Event) => props.onCaret(props.fieldKey, e.currentTarget as TextEl);
  return (
    <textarea
      id={props.id}
      ref={(el) => {
        ref.current = el;
        props.elRef(props.fieldKey, el);
      }}
      class={`input textarea ${props.mono ? "mono" : ""} ${big ? "textarea-big" : ""}`}
      rows={props.minRows ?? 3}
      value={props.value}
      placeholder={props.placeholder}
      onInput={(e) => {
        props.onInput(e.currentTarget.value);
        track(e);
      }}
      onSelect={track}
      onKeyUp={track}
      onClick={track}
      onBlur={track}
      spellcheck
    />
  );
}

function TextInput(props: TextProps) {
  const track = (e: Event) => props.onCaret(props.fieldKey, e.currentTarget as TextEl);
  return (
    <input
      id={props.id}
      ref={((el: HTMLInputElement | null) => props.elRef(props.fieldKey, el)) as Ref<HTMLInputElement>}
      class="input"
      type="text"
      value={props.value}
      placeholder={props.placeholder}
      onInput={(e) => {
        props.onInput(e.currentTarget.value);
        track(e);
      }}
      onSelect={track}
      onKeyUp={track}
      onClick={track}
      onBlur={track}
      autocomplete="off"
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

function SnippetButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" class="mini-btn" onClick={onClick} aria-label="Insert snippet">
      <Icon name="plus" size={16} />
      <span>Snippet</span>
    </button>
  );
}

function FieldEditor({
  def,
  value,
  onChange,
  text,
  onSnippet,
}: {
  def: FieldDef;
  value: string;
  onChange: (value: string) => void;
  text: Pick<TextProps, "onCaret" | "elRef">;
  onSnippet?: () => void;
}) {
  const id = `field-${def.key}`;
  const suggestions = def.suggest ? fieldSuggestions(def.key).filter((s) => s !== value) : [];
  const common = { id, fieldKey: def.key, value, placeholder: def.placeholder, onInput: onChange, ...text };
  return (
    <section class="field">
      <div class="field-head">
        <label class="field-label" for={id}>
          {def.label}
        </label>
        {def.counter && <span class="counter">{value.length} chars</span>}
        {onSnippet && <SnippetButton onClick={onSnippet} />}
        {def.copy && <CopyButton text={value} label={def.label} />}
      </div>
      {def.kind === "textarea" ? <AutoTextarea {...common} minRows={2} /> : <TextInput {...common} />}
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
  const [sheet, setSheet] = useState<null | { kind: "ai" } | { kind: "snippet"; key: string; label: string }>(null);
  const [readMode, setReadMode] = useState(() => note?.type === "chat" && note.body.trim().length > 0);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef<Draft | null>(draft);
  const caret = useRef<Caret | null>(null);
  const els = useRef(new Map<string, TextEl>());
  const pendingCaret = useRef<{ key: string; pos: number } | null>(null);

  function flush() {
    clearTimeout(timer.current);
    if (!dirty.current || !latest.current) return;
    dirty.current = false;
    void updateNote(id, latest.current);
  }

  // Take in server updates while there are no unsaved local edits.
  useEffect(() => {
    if (note && !dirty.current) {
      const next = pickDraft(note);
      latest.current = next;
      setDraft(next);
    }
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

  // Put the caret after text inserted by a button, when that field still has focus.
  useLayoutEffect(() => {
    const p = pendingCaret.current;
    if (!p) return;
    pendingCaret.current = null;
    const el = els.current.get(p.key);
    if (el && document.activeElement === el) el.setSelectionRange(p.pos, p.pos);
  });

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
    const next = { ...latest.current!, ...p };
    latest.current = next;
    setDraft(next);
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  }

  /** Applies a change and saves it right away (used for actions, not typing). */
  function commit(p: Partial<Draft>) {
    patch(p);
    flush();
  }

  function withField(fields: Record<string, string>, key: string, value: string): Record<string, string> {
    const next = { ...fields };
    if (value) next[key] = value;
    else delete next[key];
    return next;
  }

  function setField(key: string, value: string) {
    patch({ fields: withField(latest.current!.fields, key, value) });
  }

  function valueOf(key: string): string {
    const d = latest.current!;
    return key === "body" ? d.body : (d.fields[key] ?? "");
  }

  function insert(key: string, how: (value: string, start: number, end: number) => { value: string; caret: number }) {
    const value = valueOf(key);
    const c = caret.current?.key === key ? caret.current : { key, start: value.length, end: value.length };
    const r = how(value, Math.min(c.start, value.length), Math.min(c.end, value.length));
    if (key === "body") commit({ body: r.value });
    else commit({ fields: withField(latest.current!.fields, key, r.value) });
    caret.current = { key, start: r.caret, end: r.caret };
    pendingCaret.current = { key, pos: r.caret };
  }

  const textHandlers: Pick<TextProps, "onCaret" | "elRef"> = {
    onCaret: (key, el) => {
      caret.current = { key, start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 };
    },
    elRef: (key, el) => {
      if (el) els.current.set(key, el);
      else els.current.delete(key);
    },
  };

  const current: Note = { ...note, ...draft };
  const size = byteLength(current.body);
  const tooBig = size > MAX_NOTE_BYTES * 0.98;
  const problem = syncProblems.value.get(id);
  const parent = note.parentId ? notesById.value.get(note.parentId) : undefined;
  const aiTasks = TASKS_FOR_TYPE[note.type];
  const bodySnippets = note.type === "image" || note.type === "video";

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

  async function saveAsSnippet() {
    setMenuOpen(false);
    const el = caret.current ? els.current.get(caret.current.key) : undefined;
    const value = caret.current ? valueOf(caret.current.key) : "";
    const selected = caret.current && caret.current.end > caret.current.start ? value.slice(caret.current.start, caret.current.end) : "";
    const text = (selected || draft!.body).trim();
    if (!text) {
      toast("Nothing to save yet");
      return;
    }
    await createNote("snippet", { body: text, tags: [...draft!.tags] });
    el?.blur();
    toast(selected ? "Selection saved as a snippet" : "Saved as a snippet");
  }

  const aiActions: AiActions = {
    saveVariant: (body) => {
      flush();
      void createNote(note.type, {
        title: draft.title.trim() ? `${draft.title.trim()} (AI)` : "",
        body,
        fields: { ...draft.fields },
        tags: [...draft.tags],
        parentId: id,
      }).then((copy) => {
        replaceNote(copy.id);
        toast("Saved as a variant");
      });
    },
    replaceBody: (body) => {
      const old = latest.current!.body;
      commit({ body });
      toast("Prompt replaced", { label: "Undo", run: () => void updateNote(id, { body: old }) }, 6000);
    },
    setField: (key, value) => {
      const old = latest.current!.fields[key] ?? "";
      commit({ fields: withField(latest.current!.fields, key, value) });
      toast(old ? "Replaced" : "Saved", old ? { label: "Undo", run: () => void updateNote(id, { fields: withField(notesById.value.get(id)?.fields ?? {}, key, old) }) } : undefined, 6000);
    },
    setTitle: (title) => commit({ title }),
    addTags: (tags) => {
      const merged = [...latest.current!.tags];
      for (const t of tags) if (!merged.includes(t)) merged.push(t);
      commit({ tags: merged.slice(0, 30) });
    },
  };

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
          <span class={`type-pill type-${note.type}`}>{def.short}</span>
          <div class="spacer" />
          {aiTasks.length > 0 && (
            <button
              class="icon-btn ai-btn"
              aria-label="AI assist"
              onClick={() => {
                flush();
                setSheet({ kind: "ai" });
              }}
            >
              <Icon name="sparkle" />
            </button>
          )}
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
            {note.type !== "snippet" && (
              <button role="menuitem" onClick={() => void saveAsSnippet()}>
                <Icon name="plus" /> Save selection as snippet
              </button>
            )}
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
            {note.type === "chat" ? (
              <div class="segmented" role="group" aria-label="Transcript view">
                <button class={readMode ? "on" : ""} aria-pressed={readMode} onClick={() => setReadMode(true)}>
                  Read
                </button>
                <button class={readMode ? "" : "on"} aria-pressed={!readMode} onClick={() => setReadMode(false)}>
                  Edit
                </button>
              </div>
            ) : (
              <span class="counter">
                {draft.body.length.toLocaleString()} chars
                {size > 50_000 ? ` · ${formatBytes(size)}` : ""}
              </span>
            )}
            {bodySnippets && <SnippetButton onClick={() => setSheet({ kind: "snippet", key: "body", label: "the prompt" })} />}
            <CopyButton text={draft.body} label={def.bodyLabel} />
          </div>
          {note.type === "song" && (
            <div class="chips lyric-tags" aria-label="Insert section">
              {LYRIC_TAGS.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  class="chip chip-small chip-tag"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => insert("body", (v, s, e) => insertLine(v, s, e, tag))}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
          {note.type === "chat" && readMode ? (
            <TranscriptView text={draft.body} />
          ) : (
            <AutoTextarea
              id="body"
              fieldKey="body"
              value={draft.body}
              placeholder={def.bodyPlaceholder}
              onInput={(body) => patch({ body })}
              mono={def.monoBody}
              minRows={note.type === "text" || note.type === "chat" ? 8 : 5}
              {...textHandlers}
            />
          )}
          {note.type === "chat" && !readMode && draft.body.length > 0 && (
            <p class="counter field-foot">
              {draft.body.length.toLocaleString()} chars{size > 50_000 ? ` · ${formatBytes(size)}` : ""}
            </p>
          )}
        </section>

        {def.fields.map((f) => (
          <FieldEditor
            key={f.key}
            def={f}
            value={draft.fields[f.key] ?? ""}
            onChange={(v) => setField(f.key, v)}
            text={textHandlers}
            onSnippet={
              note.type === "song" && f.key === "style"
                ? () => setSheet({ kind: "snippet", key: "style", label: "the style" })
                : undefined
            }
          />
        ))}

        <TagEditor tags={draft.tags} onChange={(tags) => commit({ tags })} />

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

      {sheet?.kind === "ai" && <AiSheet note={current} actions={aiActions} onClose={() => setSheet(null)} />}
      {sheet?.kind === "snippet" && (
        <SnippetSheet
          target={sheet.label}
          onPick={(text) => insert(sheet.key, (v, s, e) => insertPhrase(v, s, e, text))}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

function pickDraft(note: Note): Draft {
  return { title: note.title, body: note.body, fields: { ...note.fields }, tags: [...note.tags] };
}
