import { MAX_NOTE_BYTES, byteLength, isNoteType, type NoteType } from "../shared/note";
import { AI_TASKS, type AiRequest, type AiResponse, type AiTask } from "../shared/ai";
import { BadRequest } from "./sync";

/** Gemma 4 26B on Workers AI: 256k-token context, low per-token price, thinking turned off for speed. */
export const AI_MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** Transcripts longer than this keep their start and end; the middle is dropped before summarizing. */
const SUMMARY_HEAD_CHARS = 160_000;
const SUMMARY_TAIL_CHARS = 80_000;

interface ChatMessage {
  role: "system" | "user";
  content: string;
}

interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export function parseAiRequest(body: unknown): AiRequest {
  if (typeof body !== "object" || body === null) throw new BadRequest("body must be an object");
  const b = body as Record<string, unknown>;
  if (typeof b.task !== "string" || !(AI_TASKS as readonly string[]).includes(b.task)) {
    throw new BadRequest("unknown task");
  }
  if (!isNoteType(b.type)) throw new BadRequest("invalid type");
  if (typeof b.title !== "string" || typeof b.body !== "string") throw new BadRequest("invalid note");
  if (typeof b.fields !== "object" || b.fields === null || Array.isArray(b.fields)) {
    throw new BadRequest("invalid fields");
  }
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.fields as Record<string, unknown>)) {
    if (typeof v === "string") fields[k] = v;
  }
  const request: AiRequest = { task: b.task as AiTask, type: b.type, title: b.title, body: b.body, fields };
  if (byteLength(JSON.stringify(request)) > MAX_NOTE_BYTES) throw new BadRequest("note too large for AI");
  if (!request.body.trim() && !(request.task === "song-style" && request.title.trim())) {
    throw new BadRequest("Write something first.");
  }
  return request;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n[…truncated…]` : text;
}

export function trimTranscript(text: string): string {
  if (text.length <= SUMMARY_HEAD_CHARS + SUMMARY_TAIL_CHARS) return text;
  return `${text.slice(0, SUMMARY_HEAD_CHARS)}\n\n[… middle of the transcript omitted for length …]\n\n${text.slice(-SUMMARY_TAIL_CHARS)}`;
}

function describeFields(fields: Record<string, string>, keys: string[]): string {
  return keys
    .filter((k) => fields[k]?.trim())
    .map((k) => `${k}: ${fields[k]?.trim()}`)
    .join("\n");
}

const TYPE_NAMES: Record<NoteType, string> = {
  image: "image-generation prompt",
  video: "video-generation prompt",
  song: "song (lyrics for Suno)",
  chat: "AI chat transcript",
  text: "note",
  snippet: "reusable prompt snippet",
};

export function buildMessages(req: AiRequest): { messages: ChatMessage[]; maxTokens: number; json: boolean } {
  const f = req.fields;
  switch (req.task) {
    case "improve": {
      const isVideo = req.type === "video";
      const system = isVideo
        ? "You improve prompts for AI video generators. Keep the user's subject and intent. Make the shot concrete: subject and action, setting, camera framing and movement, lighting, mood and how the scene changes over the clip. Keep it under 120 words. Reply with only the improved prompt as one paragraph: no preamble, no quotes, no markdown."
        : "You improve prompts for AI image generators. Keep the user's subject and intent. Add concrete detail where it helps: subject, composition, setting, lighting, color, style or medium, lens. Keep it under 90 words. Reply with only the improved prompt as one paragraph: no preamble, no quotes, no markdown.";
      const context = describeFields(f, ["tool", "camera", "aspect", "duration", "negative"]);
      return {
        messages: [
          { role: "system", content: system },
          { role: "user", content: `${context ? `${context}\n\n` : ""}Prompt:\n${clip(req.body, 8_000)}` },
        ],
        maxTokens: 400,
        json: false,
      };
    }
    case "song-style":
      return {
        messages: [
          {
            role: "system",
            content:
              "You write the 'Style of Music' field for Suno. Reply with only a comma-separated list of 8 to 12 short descriptors covering genre and subgenre, mood, tempo or BPM, key instruments, vocal type and production. Never name real artists or bands. No preamble, no quotes.",
          },
          {
            role: "user",
            content: [
              req.title.trim() && `Title: ${req.title.trim()}`,
              f.style?.trim() && `Current style: ${f.style.trim()}`,
              `Lyrics:\n${clip(req.body, 6_000) || "(none yet)"}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        ],
        maxTokens: 200,
        json: false,
      };
    case "title-tags":
      return {
        messages: [
          {
            role: "system",
            content:
              'Suggest a short, specific title (at most 8 words, no quotes) and 3 to 6 tags for the note. Tags are lowercase single words or hyphenated words. Reply as JSON: {"title": string, "tags": string[]}.',
          },
          {
            role: "user",
            content: `Kind: ${TYPE_NAMES[req.type]}\n${describeFields(f, ["style", "tool", "source"])}\n\n${clip(req.body, 8_000)}`,
          },
        ],
        maxTokens: 200,
        json: true,
      };
    case "summarize":
      return {
        messages: [
          {
            role: "system",
            content:
              "You analyze a pasted AI chat transcript for later reference. Write plain text with these sections, each starting with a heading line in capitals:\nOVERVIEW: 2 to 3 sentences.\nKEY POINTS: '-' bullets.\nDECISIONS: '-' bullets, or 'None'.\nREUSABLE PROMPTS: prompts or instructions worth reusing, quoted, or 'None'.\nOPEN QUESTIONS: '-' bullets, or 'None'.\nBe specific and concise. No markdown other than '-' bullets.",
          },
          {
            role: "user",
            content: `${f.source?.trim() ? `Source: ${f.source.trim()}\n\n` : ""}${trimTranscript(req.body)}`,
          },
        ],
        maxTokens: 1_200,
        json: false,
      };
  }
}

/** Pulls the reply text out of either response shape Workers AI uses. */
export function extractText(result: unknown): string {
  if (typeof result === "string") return result;
  if (typeof result !== "object" || result === null) return "";
  const r = result as {
    response?: unknown;
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  if (typeof r.response === "string") return r.response;
  if (typeof r.response === "object" && r.response !== null) return JSON.stringify(r.response);
  const content = r.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

export function parseTitleTags(text: string): { title: string; tags: string[] } {
  const match = /\{[\s\S]*\}/.exec(text);
  let data: unknown = null;
  try {
    data = JSON.parse(match ? match[0] : text);
  } catch {
    data = null;
  }
  const obj = (typeof data === "object" && data !== null ? data : {}) as { title?: unknown; tags?: unknown };
  const title = typeof obj.title === "string" ? obj.title.trim().replace(/^["']|["']$/g, "").slice(0, 120) : "";
  const tags = Array.isArray(obj.tags)
    ? [
        ...new Set(
          obj.tags
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-"))
            .filter((t) => t.length > 0 && t.length <= 40),
        ),
      ].slice(0, 8)
    : [];
  return { title, tags };
}

function cleanText(text: string): string {
  return text
    .trim()
    .replace(/^```[a-z]*\n?|```$/g, "")
    .replace(/^(?:here(?:'s| is)[^:\n]*:\s*)/i, "")
    .trim();
}

export async function runAi(ai: AiBinding, req: AiRequest): Promise<AiResponse> {
  const { messages, maxTokens, json } = buildMessages(req);
  const input: Record<string, unknown> = {
    messages,
    max_tokens: maxTokens,
    temperature: req.task === "summarize" ? 0.3 : 0.7,
    chat_template_kwargs: { enable_thinking: false },
  };
  if (json) {
    input.response_format = {
      type: "json_schema",
      json_schema: {
        type: "object",
        properties: { title: { type: "string" }, tags: { type: "array", items: { type: "string" } } },
        required: ["title", "tags"],
      },
    };
  }
  const text = extractText(await ai.run(AI_MODEL, input));
  if (req.task === "title-tags") {
    const parsed = parseTitleTags(text);
    if (!parsed.title && parsed.tags.length === 0) throw new Error("model returned no title or tags");
    return { kind: "title-tags", ...parsed };
  }
  const cleaned = req.task === "song-style" || req.task === "improve" ? cleanText(text).replace(/^"|"$/g, "") : text.trim();
  if (!cleaned) throw new Error("model returned an empty reply");
  return { kind: "text", text: cleaned };
}
