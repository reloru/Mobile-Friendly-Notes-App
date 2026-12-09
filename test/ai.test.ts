import { describe, expect, it } from "vitest";
import type { AiRequest } from "../shared/ai";
import { buildMessages, extractText, parseAiRequest, parseTitleTags, runAi, trimTranscript } from "../worker/ai";

const base: AiRequest = { task: "improve", type: "image", title: "", body: "a cat on a roof", fields: {} };

function fakeAi(reply: unknown) {
  const calls: Array<{ model: string; input: Record<string, unknown> }> = [];
  return {
    calls,
    run: async (model: string, input: Record<string, unknown>) => {
      calls.push({ model, input });
      return reply;
    },
  };
}

describe("parseAiRequest", () => {
  it("accepts a valid request and drops non-string fields", () => {
    const req = parseAiRequest({ ...base, fields: { tool: "Flux", junk: 3 } });
    expect(req.fields).toEqual({ tool: "Flux" });
  });

  it("rejects unknown tasks and empty notes", () => {
    expect(() => parseAiRequest({ ...base, task: "hack" })).toThrow(/unknown task/);
    expect(() => parseAiRequest({ ...base, body: "  " })).toThrow(/Write something/);
  });
});

describe("extractText", () => {
  it("reads both response shapes", () => {
    expect(extractText({ response: "hi" })).toBe("hi");
    expect(extractText({ choices: [{ message: { content: "yo" } }] })).toBe("yo");
    expect(extractText({ response: { title: "x", tags: [] } })).toBe('{"title":"x","tags":[]}');
    expect(extractText(null)).toBe("");
  });
});

describe("parseTitleTags", () => {
  it("parses JSON wrapped in prose or fences", () => {
    expect(parseTitleTags('Sure:\n```json\n{"title": "Neon Run", "tags": ["Synthwave", "#night drive"]}\n```')).toEqual({
      title: "Neon Run",
      tags: ["synthwave", "night-drive"],
    });
  });

  it("survives garbage", () => {
    expect(parseTitleTags("no json here")).toEqual({ title: "", tags: [] });
  });
});

describe("trimTranscript", () => {
  it("keeps short transcripts whole and trims the middle of long ones", () => {
    expect(trimTranscript("short")).toBe("short");
    const long = `${"a".repeat(200_000)}${"b".repeat(100_000)}`;
    const trimmed = trimTranscript(long);
    expect(trimmed.length).toBeLessThan(long.length);
    expect(trimmed).toContain("omitted");
    expect(trimmed.endsWith("b")).toBe(true);
  });
});

describe("runAi", () => {
  it("turns off thinking and strips a preamble from improved prompts", async () => {
    const ai = fakeAi({ choices: [{ message: { content: 'Here is the improved prompt: "A sleek black cat"' } }] });
    const res = await runAi(ai, base);
    expect(res).toEqual({ kind: "text", text: "A sleek black cat" });
    expect(ai.calls[0]?.input.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it("asks for JSON for titles and tags", async () => {
    const ai = fakeAi({ response: '{"title":"Roof Cat","tags":["cats","night"]}' });
    const res = await runAi(ai, { ...base, task: "title-tags" });
    expect(res).toEqual({ kind: "title-tags", title: "Roof Cat", tags: ["cats", "night"] });
    expect(ai.calls[0]?.input.response_format).toBeDefined();
  });

  it("fails on an empty reply", async () => {
    await expect(runAi(fakeAi({ response: "" }), base)).rejects.toThrow(/empty/);
  });

  it("builds a video prompt with camera context", () => {
    const { messages } = buildMessages({ ...base, type: "video", fields: { camera: "slow dolly in" } });
    expect(messages[0]?.content).toMatch(/video/);
    expect(messages[1]?.content).toContain("camera: slow dolly in");
  });
});
