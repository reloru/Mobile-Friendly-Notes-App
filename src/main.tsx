import { render } from "preact";
import { App } from "./components/App";
import { ApiError, NetworkError, api } from "./lib/api";
import { auth, loadLocal, setLocalChangeHandler } from "./lib/store";
import { requestSync, scheduleSync, startBackgroundSync } from "./lib/sync";
import "./styles.css";

async function boot(): Promise<void> {
  render(<App />, document.getElementById("app")!);
  try {
    await loadLocal();
  } catch (err) {
    console.error("could not open local storage", err);
  }
  setLocalChangeHandler(() => scheduleSync());

  try {
    const { authenticated } = await api.session();
    auth.value = authenticated ? "signed-in" : "signed-out";
  } catch (err) {
    // Offline or server trouble: keep working from the local copy.
    if (!(err instanceof NetworkError || err instanceof ApiError)) console.error(err);
    auth.value = "offline";
  }
  if (auth.value !== "signed-out") void requestSync();
  startBackgroundSync();

  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register("/sw.js").catch((err) => console.warn("service worker failed", err));
  }
}

void boot();
