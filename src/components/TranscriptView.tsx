import { useMemo, useState } from "preact/hooks";
import { parseTranscript, wordCount, type Turn } from "../lib/transcript";
import { copyText } from "../lib/ui";
import { Icon } from "./Icon";

const COLLAPSE_CHARS = 900;
const PAGE = 150;

function TurnBubble({ turn, index }: { turn: Turn; index: number }) {
  const [open, setOpen] = useState(turn.text.length <= COLLAPSE_CHARS);
  return (
    <li class={`turn turn-${turn.role}`}>
      <div class="turn-head">
        <span class="turn-speaker">{turn.speaker}</span>
        <button
          class="icon-btn icon-btn-sm"
          aria-label={`Copy message ${index + 1}`}
          onClick={() => void copyText(turn.text, "Message copied")}
        >
          <Icon name="copy" size={16} />
        </button>
      </div>
      <div class={`turn-text ${open ? "" : "turn-clamped"}`}>{open ? turn.text : `${turn.text.slice(0, COLLAPSE_CHARS)}…`}</div>
      {turn.text.length > COLLAPSE_CHARS && (
        <button class="link-btn" onClick={() => setOpen(!open)}>
          {open ? "Show less" : `Show all (${wordCount(turn.text).toLocaleString()} words)`}
        </button>
      )}
    </li>
  );
}

export function TranscriptView({ text }: { text: string }) {
  const turns = useMemo(() => parseTranscript(text), [text]);
  const words = useMemo(() => wordCount(text), [text]);
  const [find, setFind] = useState("");
  const [limit, setLimit] = useState(PAGE);

  if (!text.trim()) {
    return <p class="muted transcript-empty">Paste a transcript in Edit mode to read it here.</p>;
  }

  if (turns.length === 0) {
    return (
      <div class="transcript">
        <p class="muted transcript-stats">
          {words.toLocaleString()} words · no speaker labels found, so it's shown as plain text
        </p>
        <div class="turn-text plain-transcript">{text}</div>
      </div>
    );
  }

  const needle = find.trim().toLowerCase();
  const shown = needle ? turns.filter((t) => t.text.toLowerCase().includes(needle)) : turns;
  const counts = turns.reduce(
    (acc, t) => {
      acc[t.role] += 1;
      return acc;
    },
    { user: 0, assistant: 0, system: 0 },
  );

  return (
    <div class="transcript">
      <p class="muted transcript-stats">
        {turns.length} messages · {counts.user} from you · {counts.assistant} replies · {words.toLocaleString()} words
      </p>
      <input
        class="input"
        type="search"
        placeholder="Find in transcript"
        value={find}
        onInput={(e) => setFind(e.currentTarget.value)}
        autocomplete="off"
      />
      {needle && (
        <p class="muted transcript-stats">
          {shown.length} message{shown.length === 1 ? "" : "s"} contain “{find.trim()}”
        </p>
      )}
      <ol class="turns">
        {shown.slice(0, limit).map((t, i) => (
          <TurnBubble key={`${i}-${t.text.length}`} turn={t} index={i} />
        ))}
      </ol>
      {shown.length > limit && (
        <button class="btn btn-block" onClick={() => setLimit(limit + PAGE)}>
          Show {Math.min(PAGE, shown.length - limit)} more messages
        </button>
      )}
    </div>
  );
}
