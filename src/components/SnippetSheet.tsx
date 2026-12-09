import { useState } from "preact/hooks";
import { displayTitle, matchesQuery } from "../lib/noteTypes";
import { liveNotes } from "../lib/store";
import { Sheet } from "./Sheet";

export function SnippetSheet({
  target,
  onPick,
  onClose,
}: {
  target: string;
  onPick: (text: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const snippets = liveNotes.value.filter((n) => n.type === "snippet" && n.body.trim() && matchesQuery(n, query));
  const total = liveNotes.value.filter((n) => n.type === "snippet").length;

  return (
    <Sheet title={`Insert snippet into ${target}`} onClose={onClose}>
      {total === 0 ? (
        <p class="muted">
          No snippets yet. Save reusable phrases such as “cinematic lighting, 35mm film grain” with + → Snippet, then
          insert them here with one tap.
        </p>
      ) : (
        <>
          {total > 6 && (
            <input
              class="input"
              type="search"
              placeholder="Filter snippets"
              value={query}
              onInput={(e) => setQuery(e.currentTarget.value)}
              autocomplete="off"
            />
          )}
          <div class="action-list">
            {snippets.map((s) => (
              <button
                key={s.id}
                class="action-row snippet-row"
                onClick={() => {
                  onPick(s.body);
                  onClose();
                }}
              >
                <span>
                  {s.title.trim() && <strong>{displayTitle(s)}</strong>}
                  <small class={s.title.trim() ? "muted" : ""}>{s.body.trim().slice(0, 200)}</small>
                </span>
              </button>
            ))}
            {snippets.length === 0 && <p class="muted">No snippet matches.</p>}
          </div>
        </>
      )}
    </Sheet>
  );
}
