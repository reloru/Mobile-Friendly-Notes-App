import { useState } from "preact/hooks";
import { TASKS_FOR_TYPE, type AiResponse, type AiTask } from "../../shared/ai";
import type { Note } from "../../shared/note";
import { ApiError, NetworkError, api } from "../lib/api";
import { copyText } from "../lib/ui";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

const TASK_INFO: Record<AiTask, { label: string; hint: string }> = {
  improve: { label: "Improve prompt", hint: "Adds concrete detail while keeping your idea" },
  "song-style": { label: "Suggest a style of music", hint: "Genre, mood, tempo, instruments and vocals from your lyrics" },
  "title-tags": { label: "Suggest title & tags", hint: "A short title and a few tags" },
  summarize: { label: "Summarize transcript", hint: "Overview, key points, decisions and reusable prompts" },
};

export interface AiActions {
  saveVariant: (body: string) => void;
  replaceBody: (body: string) => void;
  setField: (key: string, value: string) => void;
  setTitle: (title: string) => void;
  addTags: (tags: string[]) => void;
}

export function AiSheet({ note, actions, onClose }: { note: Note; actions: AiActions; onClose: () => void }) {
  const [task, setTask] = useState<AiTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AiResponse | null>(null);

  async function run(t: AiTask) {
    setTask(t);
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(
        await api.ai({ task: t, type: note.type, title: note.title, body: note.body, fields: note.fields }),
      );
    } catch (err) {
      if (err instanceof NetworkError) setError("You're offline. AI needs a connection.");
      else if (err instanceof ApiError) setError(err.message);
      else setError("Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function done(action: () => void) {
    action();
    onClose();
  }

  const tasks = TASKS_FOR_TYPE[note.type];

  return (
    <Sheet title="AI assist" onClose={onClose}>
      {!task && (
        <div class="action-list">
          {tasks.map((t) => (
            <button key={t} class="action-row" onClick={() => void run(t)} disabled={!note.body.trim() && t !== "song-style"}>
              <Icon name="sparkle" />
              <span>
                <strong>{TASK_INFO[t].label}</strong>
                <small class="muted">{TASK_INFO[t].hint}</small>
              </span>
            </button>
          ))}
          <p class="fine-print muted">Runs on Workers AI in your Cloudflare account. Nothing changes until you choose.</p>
        </div>
      )}

      {task && busy && (
        <div class="ai-busy" aria-live="polite">
          <span class="spinner" aria-hidden="true" />
          <span>{TASK_INFO[task].label}…</span>
        </div>
      )}

      {task && error && (
        <div class="ai-result">
          <p class="error-text">{error}</p>
          <div class="button-row">
            <button class="btn" onClick={() => setTask(null)}>
              Back
            </button>
            <button class="btn btn-primary" onClick={() => void run(task)}>
              Try again
            </button>
          </div>
        </div>
      )}

      {task && result?.kind === "text" && (
        <div class="ai-result">
          <div class="ai-text">{result.text}</div>
          <div class="button-row wrap">
            <button class="btn" onClick={() => void copyText(result.text)}>
              <Icon name="copy" size={18} /> Copy
            </button>
            {task === "improve" && (
              <>
                <button class="btn" onClick={() => done(() => actions.replaceBody(result.text))}>
                  Replace prompt
                </button>
                <button class="btn btn-primary" onClick={() => done(() => actions.saveVariant(result.text))}>
                  Save as variant
                </button>
              </>
            )}
            {task === "song-style" && (
              <button class="btn btn-primary" onClick={() => done(() => actions.setField("style", result.text))}>
                Use as style
              </button>
            )}
            {task === "summarize" && (
              <button class="btn btn-primary" onClick={() => done(() => actions.setField("summary", result.text))}>
                Save as summary
              </button>
            )}
            <button class="btn" onClick={() => void run(task)}>
              Retry
            </button>
          </div>
        </div>
      )}

      {task && result?.kind === "title-tags" && (
        <div class="ai-result">
          {result.title && <div class="ai-title">{result.title}</div>}
          <div class="card-tags">
            {result.tags.map((t) => (
              <span class="tag" key={t}>
                #{t}
              </span>
            ))}
          </div>
          <div class="button-row wrap">
            {result.title && (
              <button class="btn" onClick={() => done(() => actions.setTitle(result.title))}>
                Use title
              </button>
            )}
            {result.tags.length > 0 && (
              <button class="btn" onClick={() => done(() => actions.addTags(result.tags))}>
                Add tags
              </button>
            )}
            <button
              class="btn btn-primary"
              onClick={() =>
                done(() => {
                  if (result.title) actions.setTitle(result.title);
                  actions.addTags(result.tags);
                })
              }
            >
              Use both
            </button>
            <button class="btn" onClick={() => void run(task)}>
              Retry
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
