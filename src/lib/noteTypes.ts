import type { Note, NoteType } from "../../shared/note";

export interface FieldDef {
  key: string;
  label: string;
  kind: "text" | "textarea" | "choice";
  placeholder?: string;
  /** Preset values offered as tap-to-fill chips; the field still accepts free text. */
  options?: string[];
  /** Offer previously used values for this field as suggestions. */
  suggest?: boolean;
  copy?: boolean;
  /** Shows a character counter. Advisory only; nothing is cut off. */
  counter?: boolean;
}

export interface TypeDef {
  type: NoteType;
  label: string;
  short: string;
  bodyLabel: string;
  bodyPlaceholder: string;
  /** Monospace body: transcripts keep their spacing. */
  monoBody?: boolean;
  fields: FieldDef[];
}

const RESULTS: FieldDef = {
  key: "results",
  label: "Results & notes",
  kind: "textarea",
  placeholder: "What came out, what to change next time, links to outputs…",
};

const ASPECTS = ["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2", "21:9"];

export const TYPE_DEFS: Record<NoteType, TypeDef> = {
  image: {
    type: "image",
    label: "Image prompt",
    short: "Image",
    bodyLabel: "Prompt",
    bodyPlaceholder: "Describe the image: subject, setting, style, lighting, camera…",
    fields: [
      { key: "negative", label: "Negative prompt", kind: "textarea", copy: true, placeholder: "Things to avoid" },
      { key: "tool", label: "Tool / model", kind: "text", suggest: true, placeholder: "e.g. Midjourney, Flux, GPT Image" },
      { key: "aspect", label: "Aspect ratio", kind: "choice", options: ASPECTS },
      { key: "params", label: "Parameters", kind: "text", copy: true, placeholder: "Seed, stylize, steps, --flags…" },
      RESULTS,
    ],
  },
  video: {
    type: "video",
    label: "Video prompt",
    short: "Video",
    bodyLabel: "Prompt",
    bodyPlaceholder: "Describe the shot: subject, action, setting, mood…",
    fields: [
      { key: "camera", label: "Camera & motion", kind: "textarea", copy: true, placeholder: "Slow dolly in, handheld, drone orbit…" },
      { key: "negative", label: "Negative prompt", kind: "textarea", copy: true, placeholder: "Things to avoid" },
      { key: "tool", label: "Tool / model", kind: "text", suggest: true, placeholder: "e.g. Veo, Sora, Kling, Runway" },
      { key: "aspect", label: "Aspect ratio", kind: "choice", options: ASPECTS },
      { key: "duration", label: "Duration", kind: "choice", options: ["4s", "5s", "8s", "10s", "15s"] },
      RESULTS,
    ],
  },
  song: {
    type: "song",
    label: "Song (Suno)",
    short: "Song",
    bodyLabel: "Lyrics",
    bodyPlaceholder: "[Verse]\nFirst line…\n\n[Chorus]\n…",
    fields: [
      { key: "style", label: "Style of music", kind: "textarea", copy: true, counter: true, placeholder: "Genre, mood, instruments, vocals, tempo…" },
      { key: "exclude", label: "Exclude styles", kind: "text", copy: true, placeholder: "Styles to keep out" },
      { key: "tool", label: "Tool / model", kind: "text", suggest: true, placeholder: "e.g. Suno" },
      RESULTS,
    ],
  },
  chat: {
    type: "chat",
    label: "Chat transcript",
    short: "Chat",
    bodyLabel: "Transcript",
    bodyPlaceholder: "Paste the conversation here…",
    monoBody: false,
    fields: [
      { key: "source", label: "Source", kind: "text", suggest: true, placeholder: "e.g. ChatGPT, Claude, Gemini" },
      { key: "link", label: "Link", kind: "text", copy: true, placeholder: "Share link to the original chat" },
      { key: "summary", label: "Summary", kind: "textarea", copy: true, placeholder: "Write one, or use AI → Summarize" },
      { key: "analysis", label: "Analysis notes", kind: "textarea", placeholder: "What stood out, what to follow up on…" },
    ],
  },
  text: {
    type: "text",
    label: "Note",
    short: "Note",
    bodyLabel: "Note",
    bodyPlaceholder: "Write anything…",
    fields: [],
  },
  snippet: {
    type: "snippet",
    label: "Snippet",
    short: "Snippet",
    bodyLabel: "Snippet",
    bodyPlaceholder: "A reusable phrase, e.g. \"cinematic lighting, 35mm film grain\"",
    fields: [],
  },
};

/** Suno section tags offered as one-tap buttons above the lyrics. */
export const LYRIC_TAGS = [
  "[Intro]",
  "[Verse]",
  "[Pre-Chorus]",
  "[Chorus]",
  "[Post-Chorus]",
  "[Bridge]",
  "[Hook]",
  "[Break]",
  "[Instrumental]",
  "[Solo]",
  "[Outro]",
  "[End]",
];

/** Order of the type picker and the filter chips. */
export const TYPE_ORDER: NoteType[] = ["image", "video", "song", "chat", "text", "snippet"];

export function displayTitle(note: Note): string {
  if (note.title.trim()) return note.title.trim();
  const firstLine = note.body.split("\n").find((l) => l.trim());
  if (firstLine) return firstLine.trim().slice(0, 80);
  return `Untitled ${TYPE_DEFS[note.type].short.toLowerCase()}`;
}

export function previewText(note: Note): string {
  const text = note.title.trim() ? note.body : note.body.split("\n").slice(1).join("\n");
  return text.replace(/\s+/g, " ").trim().slice(0, 160);
}

/** Text for the "copy everything" action, laid out for pasting into a generator. */
export function copyAllText(note: Note): string {
  const f = note.fields;
  const parts: string[] = [];
  switch (note.type) {
    case "image":
    case "video":
      parts.push(note.body.trim());
      if (f.camera?.trim()) parts.push(`Camera: ${f.camera.trim()}`);
      if (f.negative?.trim()) parts.push(`Negative prompt: ${f.negative.trim()}`);
      if (f.aspect?.trim()) parts.push(`Aspect ratio: ${f.aspect.trim()}`);
      if (f.duration?.trim()) parts.push(`Duration: ${f.duration.trim()}`);
      if (f.params?.trim()) parts.push(f.params.trim());
      break;
    case "song":
      if (note.title.trim()) parts.push(`Title: ${note.title.trim()}`);
      if (f.style?.trim()) parts.push(`Style: ${f.style.trim()}`);
      if (f.exclude?.trim()) parts.push(`Exclude: ${f.exclude.trim()}`);
      parts.push(note.body.trim());
      break;
    default:
      if (note.title.trim()) parts.push(note.title.trim());
      parts.push(note.body.trim());
  }
  return parts.filter(Boolean).join("\n\n");
}

export function searchText(note: Note): string {
  return [note.title, note.body, note.tags.join(" "), ...Object.values(note.fields)]
    .join("\n")
    .toLowerCase();
}

export function matchesQuery(note: Note, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = searchText(note);
  return terms.every((t) => (t.startsWith("#") ? note.tags.includes(t.slice(1)) : haystack.includes(t)));
}
