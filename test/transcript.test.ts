import { describe, expect, it } from "vitest";
import { parseTranscript, wordCount } from "../src/lib/transcript";

describe("parseTranscript", () => {
  it("splits ChatGPT's copied format", () => {
    const turns = parseTranscript("You said:\nWrite a haiku\n\nChatGPT said:\nAutumn moonlight—\na worm digs silently\ninto the chestnut.");
    expect(turns.map((t) => [t.role, t.speaker])).toEqual([
      ["user", "You"],
      ["assistant", "ChatGPT"],
    ]);
    expect(turns[1]?.text).toContain("into the chestnut.");
  });

  it("handles labels with text on the same line", () => {
    const turns = parseTranscript("User: hi there\nAssistant: Hello! How can I help?\nUser: make it shorter\nAssistant: Hi!");
    expect(turns).toHaveLength(4);
    expect(turns[0]).toEqual({ role: "user", speaker: "You", text: "hi there" });
    expect(turns[3]?.text).toBe("Hi!");
  });

  it("handles markdown headings and bold labels", () => {
    const turns = parseTranscript("## Human\nQuestion one\n\n## Claude\nAnswer one\n\n**User:** follow up\n\n**Claude:** answer two");
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(turns[2]?.text).toBe("follow up");
  });

  it("recognizes model names with versions", () => {
    const turns = parseTranscript("Me: test\nGPT-4o: reply\nGemini 2.5 Pro: another");
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "assistant"]);
    expect(turns[1]?.speaker).toBe("GPT-4o");
  });

  it("keeps text before the first label as a note", () => {
    const turns = parseTranscript("Exported March 3\n\nUser: a\nAssistant: b");
    expect(turns[0]).toEqual({ role: "system", speaker: "Note", text: "Exported March 3" });
  });

  it("does not treat ordinary sentences as labels", () => {
    expect(parseTranscript("A cat on a roof\nAI art is fun\nYou know what I mean")).toEqual([]);
  });

  it("returns nothing for unlabelled text", () => {
    expect(parseTranscript("just some notes\nwith lines")).toEqual([]);
  });

  it("supports Q: and A: pairs", () => {
    const turns = parseTranscript("Q: what?\nA: this.");
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant"]);
  });
});

describe("wordCount", () => {
  it("counts words", () => {
    expect(wordCount("one two  three\nfour")).toBe(4);
    expect(wordCount("   ")).toBe(0);
  });
});
