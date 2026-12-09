import { auth, liveNotes } from "../lib/store";
import { dismissToast, route, toasts } from "../lib/ui";
import { Editor } from "./Editor";
import { Login } from "./Login";
import { NoteList } from "./NoteList";
import { Settings } from "./Settings";

function Toasts() {
  return (
    <div class="toasts" aria-live="polite">
      {toasts.value.map((t) => (
        <div class="toast" key={t.id}>
          <span>{t.message}</span>
          {t.action && (
            <button
              class="toast-action"
              onClick={() => {
                t.action?.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function App() {
  const state = auth.value;
  if (state === "checking" && liveNotes.value.length === 0) {
    return <div class="splash" aria-busy="true" />;
  }
  if (state === "signed-out") {
    return (
      <>
        <Login />
        <Toasts />
      </>
    );
  }
  const r = route.value;
  return (
    <>
      {r.name === "note" && <Editor key={r.id} id={r.id} />}
      {r.name === "settings" && <Settings />}
      {r.name === "list" && <NoteList />}
      <Toasts />
    </>
  );
}
