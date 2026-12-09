import type { NoteType } from "./note";

export const AI_TASKS = ["improve", "song-style", "title-tags", "summarize"] as const;
export type AiTask = (typeof AI_TASKS)[number];

export interface AiRequest {
  task: AiTask;
  type: NoteType;
  title: string;
  body: string;
  fields: Record<string, string>;
}

export type AiResponse = { kind: "text"; text: string } | { kind: "title-tags"; title: string; tags: string[] };

/** Which assist actions each note type offers, in menu order. */
export const TASKS_FOR_TYPE: Record<NoteType, AiTask[]> = {
  image: ["improve", "title-tags"],
  video: ["improve", "title-tags"],
  song: ["song-style", "title-tags"],
  chat: ["summarize", "title-tags"],
  text: ["title-tags"],
  snippet: [],
};
