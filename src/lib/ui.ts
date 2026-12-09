import { signal } from "@preact/signals";

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

export const toasts = signal<Toast[]>([]);
let nextToastId = 1;

/** Shows a short message, replacing any message already on screen. */
export function toast(message: string, action?: Toast["action"], ms = 2500): void {
  const id = nextToastId++;
  toasts.value = [{ id, message, action }];
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, ms);
}

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

/** Copies text. Must be called from the tap handler itself for iOS to allow it. */
export async function copyText(text: string, label = "Copied"): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
    return;
  } catch {
    // Fall back to a hidden textarea for browsers without the async clipboard.
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  const ok = document.execCommand("copy");
  area.remove();
  toast(ok ? label : "Copy failed: select the text and copy it manually");
}

export async function shareText(title: string, text: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }
  await copyText(text, "Sharing isn't available here, so it was copied instead");
}

/** Current route from the URL hash: `#/` (list), `#/n/<id>` (editor), `#/settings`. */
export type Route = { name: "list" } | { name: "note"; id: string } | { name: "settings" };

function parseRoute(): Route {
  const hash = location.hash.replace(/^#/, "");
  const noteMatch = /^\/n\/([A-Za-z0-9_-]+)$/.exec(hash);
  if (noteMatch?.[1]) return { name: "note", id: noteMatch[1] };
  if (hash === "/settings") return { name: "settings" };
  return { name: "list" };
}

export const route = signal<Route>(parseRoute());
window.addEventListener("hashchange", () => {
  route.value = parseRoute();
});

export function navigate(to: string, replace = false): void {
  if (replace) {
    history.replaceState(null, "", to);
    route.value = parseRoute();
  } else {
    location.hash = to.replace(/^#/, "");
  }
}

/** Returns to the list, using history when the list is the previous entry. */
export function goBack(): void {
  if (history.state?.fromList) history.back();
  else navigate("#/", true);
}

/** Opens a screen on top of the list, remembering the list's scroll position. */
function pushFromList(hash: string): void {
  history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
  history.pushState({ fromList: true }, "", hash);
  route.value = parseRoute();
}

export function openNote(id: string): void {
  pushFromList(`#/n/${id}`);
}

export function openSettings(): void {
  pushFromList("#/settings");
}

/** Swaps the open note for another without adding a history entry. */
export function replaceNote(id: string): void {
  history.replaceState({ fromList: Boolean(history.state?.fromList) }, "", `#/n/${id}`);
  route.value = parseRoute();
}

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return "just now";
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
