import { useRef, useState } from "preact/hooks";
import { api } from "../lib/api";
import * as db from "../lib/db";
import { auth, importNotes, liveNotes, notesById, pendingCount, syncState } from "../lib/store";
import { requestSync } from "../lib/sync";
import { goBack, relativeTime, toast } from "../lib/ui";
import { Icon } from "./Icon";

function exportFile(): File {
  const data = {
    app: "notes",
    version: 1,
    exportedAt: new Date().toISOString(),
    notes: liveNotes.value,
  };
  const stamp = new Date().toISOString().slice(0, 10);
  return new File([JSON.stringify(data, null, 2)], `notes-export-${stamp}.json`, { type: "application/json" });
}

export function Settings() {
  const s = syncState.value;
  const pending = pendingCount.value;
  const fileInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const canShareFiles = (() => {
    try {
      return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File(["{}"], "x.json", { type: "application/json" })] });
    } catch {
      return false;
    }
  })();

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

  function download() {
    const file = exportFile();
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function share() {
    try {
      await navigator.share({ files: [exportFile()], title: "Notes export" });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) download();
    }
  }

  async function onImport(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const result = await importNotes(JSON.parse(await file.text()));
      const parts = [`${result.added} added`, `${result.updated} updated`];
      if (result.unchanged) parts.push(`${result.unchanged} already here`);
      if (result.invalid) parts.push(`${result.invalid} skipped`);
      toast(`Import: ${parts.join(", ")}`, undefined, 5000);
    } catch (err) {
      toast(err instanceof SyntaxError ? "That file isn't valid JSON." : err instanceof Error ? err.message : "Import failed");
    } finally {
      setImporting(false);
    }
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
          <h2>Backup</h2>
          <p class="muted">Export every note as a JSON file, or restore from one. Restored notes sync to your other devices.</p>
          <div class="button-row wrap">
            {canShareFiles && (
              <button class="btn btn-primary" onClick={() => void share()}>
                <Icon name="share" size={18} /> Export…
              </button>
            )}
            <button class={`btn ${canShareFiles ? "" : "btn-primary"}`} onClick={download}>
              Download export
            </button>
            <button class="btn" onClick={() => fileInput.current?.click()} disabled={importing}>
              {importing ? "Importing…" : "Import file"}
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => void onImport(e)}
            aria-label="Import file"
          />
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
