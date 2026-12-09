/**
 * Inserts `snippet` into `value` at a selection, adding a separator so prompt
 * phrases stay comma-separated: "a cat" + "neon" → "a cat, neon".
 */
export function insertPhrase(value: string, start: number, end: number, snippet: string): { value: string; caret: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const text = snippet.trim();
  let lead = "";
  if (before.length > 0 && !/[\s,(\n]$/.test(before)) lead = ", ";
  else if (before.length > 0 && /,$/.test(before)) lead = " ";
  let tail = "";
  if (after.length > 0 && !/^[\s,.)\n]/.test(after)) tail = ", ";
  const next = before + lead + text + tail + after;
  return { value: next, caret: (before + lead + text).length };
}

/** Inserts `line` (e.g. "[Chorus]") on a line of its own at the selection. */
export function insertLine(value: string, start: number, end: number, line: string): { value: string; caret: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  let lead = "";
  if (before.length > 0 && !before.endsWith("\n")) lead = "\n";
  if (before.length > 0 && !/\n\s*\n$/.test(before + lead) && /\S/.test(before)) lead += "\n";
  const tail = after.startsWith("\n") ? "" : "\n";
  const next = before + lead + line + tail + after;
  return { value: next, caret: (before + lead + line + tail).length };
}
