import { describe, expect, it } from "vitest";
import { insertLine, insertPhrase } from "../src/lib/text";

describe("insertPhrase", () => {
  it("appends with a comma", () => {
    expect(insertPhrase("a cat", 5, 5, "neon lights")).toEqual({ value: "a cat, neon lights", caret: 18 });
  });

  it("inserts into an empty field without separators", () => {
    expect(insertPhrase("", 0, 0, " film grain ")).toEqual({ value: "film grain", caret: 10 });
  });

  it("adds a trailing separator when inserting before text", () => {
    expect(insertPhrase("a cat", 0, 0, "moody").value).toBe("moody, a cat");
  });

  it("reuses an existing comma", () => {
    expect(insertPhrase("a cat,", 6, 6, "neon").value).toBe("a cat, neon");
  });

  it("replaces a selection", () => {
    expect(insertPhrase("a big cat", 2, 5, "tiny").value).toBe("a tiny cat");
  });
});

describe("insertLine", () => {
  it("puts a section tag on its own line after a blank line", () => {
    const r = insertLine("[Verse]\nline one", 16, 16, "[Chorus]");
    expect(r.value).toBe("[Verse]\nline one\n\n[Chorus]\n");
    expect(r.caret).toBe(r.value.length);
  });

  it("starts an empty field with the tag", () => {
    expect(insertLine("", 0, 0, "[Intro]")).toEqual({ value: "[Intro]\n", caret: 8 });
  });
});
