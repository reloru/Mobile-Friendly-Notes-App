import { useState } from "preact/hooks";
import { ApiError, NetworkError, api } from "../lib/api";
import { auth } from "../lib/store";
import { requestSync } from "../lib/sync";

export function Login() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: Event) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setMessage("");
    try {
      await api.login(password);
      auth.value = "signed-in";
      void requestSync();
    } catch (err) {
      if (err instanceof NetworkError) setMessage("You're offline. Connect and try again.");
      else if (err instanceof ApiError) setMessage(err.message);
      else setMessage("Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="login">
      <div class="login-card">
        <div class="login-logo" aria-hidden="true">✦</div>
        <h1>Notes</h1>
        <p class="muted">Prompts, lyrics and transcripts, synced to your own Cloudflare account.</p>
        <form onSubmit={submit}>
          {/* Lets iOS Keychain save and fill the password for this site. */}
          <input type="text" name="username" autocomplete="username" value="notes" hidden readOnly />
          <label class="field-label" for="password">
            Password
          </label>
          <input
            id="password"
            class="input"
            type="password"
            name="password"
            autocomplete="current-password"
            value={password}
            onInput={(e) => setPassword(e.currentTarget.value)}
            autoFocus
          />
          {message && <p class="error-text">{message}</p>}
          <button class="btn btn-primary btn-block" type="submit" disabled={busy || !password}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </main>
  );
}
