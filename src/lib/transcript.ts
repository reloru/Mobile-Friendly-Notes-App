export type Role = "user" | "assistant" | "system";

export interface Turn {
  role: Role;
  /** The speaker label as written in the paste, e.g. "ChatGPT" or "You". */
  speaker: string;
  text: string;
}

const USER_NAMES = ["you", "user", "me", "human", "prompt", "q", "question"];
const SYSTEM_NAMES = ["system"];
const ASSISTANT_NAMES = [
  "assistant",
  "ai",
  "bot",
  "model",
  "answer",
  "a",
  "chatgpt",
  "gpt",
  "openai",
  "claude",
  "gemini",
  "bard",
  "copilot",
  "grok",
  "llama",
  "mistral",
  "deepseek",
  "perplexity",
  "qwen",
];

const NAME_PATTERN = [...USER_NAMES, ...SYSTEM_NAMES, ...ASSISTANT_NAMES]
  .sort((a, b) => b.length - a.length)
  .join("|");

/** Version words that can follow a model name, as in "GPT-4o mini" or "Gemini 2.5 Pro". */
const VERSION_WORD = String.raw`(?:[\w.]*\d[\w.]*|o\d\w*|pro|flash|mini|turbo|sonnet|opus|haiku|ultra|nano|max|plus|thinking|preview|lite|instruct|chat)`;

/**
 * A speaker label at the start of a line, in the shapes chat apps produce when
 * copied: "User:", "You said:", "ChatGPT said:", "**Claude:**", "## Assistant",
 * "GPT-4o:", optionally followed by text on the same line.
 */
const LABEL_RE = new RegExp(
  String.raw`^\s*(?:#{1,6}\s*)?(?:\*\*|__)?\s*((?:${NAME_PATTERN})(?:[\s-]${VERSION_WORD}){0,4})(?:\s+said)?\s*(?:\*\*|__)?\s*(:|：)?\s*(?:\*\*|__)?\s*(.*)$`,
  "i",
);

function roleFor(speaker: string): Role {
  const base = speaker.toLowerCase().split(/[\s-]/)[0] ?? "";
  if (USER_NAMES.includes(base)) return "user";
  if (SYSTEM_NAMES.includes(base)) return "system";
  return "assistant";
}

function matchLabel(line: string): { speaker: string; rest: string } | null {
  const m = LABEL_RE.exec(line);
  if (!m) return null;
  const speaker = m[1] ?? "";
  const colon = m[2];
  const rest = (m[3] ?? "").trim();
  const said = /\bsaid\b/i.test(line);
  const markdownHeading = /^\s*#{1,6}\s/.test(line) || /^\s*(\*\*|__)/.test(line);
  // Without a colon, "said" or heading markup, a line like "A cat on a roof" must not count.
  if (!colon && !said && !markdownHeading) return null;
  // Single-letter names only count as "Q:" / "A:" with a colon.
  if (speaker.length === 1 && !colon) return null;
  if (!colon && rest) return null;
  return { speaker: speaker.trim(), rest };
}

/**
 * Splits a pasted chat into turns. Returns an empty array when fewer than two
 * labelled turns are found, so callers can fall back to showing plain text.
 */
export function parseTranscript(text: string): Turn[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const turns: Turn[] = [];
  let current: { speaker: string; lines: string[] } | null = null;
  const preamble: string[] = [];

  const push = () => {
    if (!current) return;
    const body = current.lines.join("\n").trim();
    turns.push({ role: roleFor(current.speaker), speaker: normalizeSpeaker(current.speaker), text: body });
  };

  for (const line of lines) {
    const label = matchLabel(line);
    if (label) {
      push();
      current = { speaker: label.speaker, lines: label.rest ? [label.rest] : [] };
    } else if (current) {
      current.lines.push(line);
    } else {
      preamble.push(line);
    }
  }
  push();

  const nonEmpty = turns.filter((t) => t.text.length > 0);
  if (nonEmpty.length < 2) return [];
  const intro = preamble.join("\n").trim();
  if (intro) nonEmpty.unshift({ role: "system", speaker: "Note", text: intro });
  return nonEmpty;
}

function normalizeSpeaker(raw: string): string {
  const s = raw.trim();
  if (s.length <= 1) return s.toUpperCase();
  if (/^(you|user|me|human)$/i.test(s)) return "You";
  if (/^gpt|^chatgpt/i.test(s)) return s.replace(/^chatgpt/i, "ChatGPT").replace(/^gpt/i, "GPT");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function wordCount(text: string): number {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}
