import { api } from "../lib/api";
import * as db from "../lib/db";
import { auth, liveNotes, notesById, pendingCount, syncState } from "../lib/store";
import { requestSync } from "../lib/sync";
import { goBack, relativeTime, toast } from "../lib/ui";
import { Icon } from "./Icon";

export function Settings() {
  const s = syncState.value;
  const pending = pendingCount.value;

  async function signOut() {
    if (pending > 0 && !confirm(`${pending} change(s) haven't synced yet and will be lost on this device. Sign out anyway?`)) {
      return;
    }
    try {
      await api.logout();
    } catch {
      // Signing out locally still matters when offline.
    }
    await db.wipe();
    notesById.value = new Map();
    pendingCount.value = 0;
    auth.value = "signed-out";
    goBack();
  }

  return (
    <div class="screen">
      <header class="topbar">
        <div class="topbar-row">
          <button class="icon-btn" aria-label="Back" onClick={goBack}>
            <Icon name="back" />
          </button>
          <h1 class="topbar-title">Settings</h1>
        </div>
      </header>
      <main class="settings">
        <section class="panel">
          <h2>Sync</h2>
          <p class="muted">
            {s.kind === "syncing" && "Syncing…"}
            {s.kind === "offline" && "Offline. Changes are saved on this device and sync when you're back online."}
            {s.kind === "error" && `Last sync failed: ${s.message}`}
            {s.kind === "idle" && (s.at ? `Last synced ${relativeTime(s.at)}.` : "Not synced yet this session.")}
          </p>
          <p class="muted">
            {liveNotes.value.length} notes · {pending} change(s) waiting to upload
          </p>
          <button
            class="btn"
            onClick={() => {
              void requestSync().then(() => toast("Sync finished"));
            }}
          >
            Sync now
          </button>
        </section>

        <section class="panel">
          <h2>Install on your iPhone</h2>
          <p class="muted">
            In Safari, tap Share, then Add to Home Screen. The home-screen app keeps its own sign-in, so you sign in
            once more there.
          </p>
        </section>

        <section class="panel">
          <h2>Account</h2>
          <button class="btn btn-danger" onClick={() => void signOut()}>
            Sign out of this device
          </button>
        </section>
      </main>
    </div>
  );
}
