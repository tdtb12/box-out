import { describe, expect, it } from "vitest";
import type { Unit } from "../../src/core/effective";
import { claudeClient, ClaudeReviewer } from "../../src/llm/claude";
import { estimate } from "../../src/llm/estimate";
import { geminiClient, GeminiReviewer } from "../../src/llm/gemini";
import { ProviderError, type Reviewer } from "../../src/llm/provider";
import { runReview } from "../../src/llm/review";
import { asset } from "./helpers";

type Call = { url: string; body: any; headers: Headers };

/** A fetch that answers from a script of [status, body] and records each request. */
function fakeFetch(script: [number, unknown][]) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push({ url: req.url, body: init?.body ? JSON.parse(String(init.body)) : null, headers: req.headers });
    const [status, body] = script.shift() ?? [500, { error: { message: "script exhausted" } }];
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fn, calls };
}

const items = (verdicts: [string, string, string][]) => ({
  items: verdicts.map(([action, category, reason], index) => ({ index, action, category, reason })),
});

const geminiOk = (body: object) => [200, {
  candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(body) }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 40 },
}] as [number, unknown];

const claudeOk = (body: object) => [200, {
  id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5",
  content: [{ type: "text", text: JSON.stringify(body) }],
  stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 700, output_tokens: 50 },
}] as [number, unknown];

const singles = (...names: string[]): Unit[] =>
  names.map((n) => ({ kind: "single", rows: [asset(n)], sig: "", hints: new Map([[n, ["sharpness=500"]]]) }));

const group = (sig: string, specs: [string, number][]): Unit => ({
  kind: "group",
  rows: specs.map(([n, sharpness]) => asset(n, { sharpness })),
  sig,
  hints: new Map(),
});

const jpeg = async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
const noSleep = async () => {};

async function run(reviewer: Reviewer, units: Unit[]) {
  const results: { relPath: string; action: string; reason: string; groupSig: string }[] = [];
  const stats = await runReview(units, {
    reviewer,
    language: "English",
    image: jpeg,
    signal: new AbortController().signal,
    retry: { sleep: noSleep },
    onResults: async (r) => void results.push(...r.map((x) => ({ relPath: x.relPath, groupSig: x.groupSig, ...x.verdict }))),
  });
  return { stats, results };
}

describe("Gemini contract", () => {
  it("sends the schema and images, parses verdicts, caps reasons at 20 words", async () => {
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
    const f = fakeFetch([geminiOk(items([["delete", "blurry", long], ["keep", "good", "Sharp portrait."]]))]);
    const { stats, results } = await run(new GeminiReviewer(geminiClient("k", f.fn), "gemini-test"), singles("a.jpg", "b.jpg"));

    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toContain("models/gemini-test:generateContent");
    expect(f.calls[0].headers.get("x-goog-api-key")).toBe("k");
    const req = f.calls[0].body;
    expect(req.generationConfig.responseMimeType).toBe("application/json");
    expect(req.generationConfig.responseJsonSchema.properties.items).toBeDefined();
    expect(req.contents[0].parts.filter((p: any) => p.inlineData)).toHaveLength(2);
    expect(results.map((r) => [r.relPath, r.action])).toEqual([["a.jpg", "delete"], ["b.jpg", "keep"]]);
    expect(results[0].reason.split(" ")).toHaveLength(20);
    expect(stats).toMatchObject({ requests: 1, judged: 2, inputTokens: 600, outputTokens: 40 });
  });

  it("retries 429 and empty answers, then succeeds", async () => {
    const f = fakeFetch([
      [429, { error: { code: 429, message: "quota", status: "RESOURCE_EXHAUSTED" } }],
      [200, { candidates: [{ content: { role: "model", parts: [] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 600 } }],
      geminiOk(items([["keep", "good", "Fine."]])),
    ]);
    const { stats, results } = await run(new GeminiReviewer(geminiClient("k", f.fn), "m"), singles("a.jpg"));
    expect(f.calls).toHaveLength(3);
    expect(stats.requests).toBe(3);
    expect(results).toHaveLength(1);
  });

  it("stops the whole run on a rejected key", async () => {
    const denied: [number, unknown] = [403, { error: { code: 403, message: "API key not valid", status: "PERMISSION_DENIED" } }];
    const f = fakeFetch([denied, denied, denied, denied]);
    const reviewer = new GeminiReviewer(geminiClient("bad", f.fn), "m");
    await expect(run(reviewer, singles(...Array.from({ length: 20 }, (_, i) => `x${i}.jpg`)))).rejects.toMatchObject({ kind: "fatal" });
    expect(f.calls.length).toBeLessThanOrEqual(3); // in-flight lanes only; nothing after the failure
  });
});

describe("Claude contract", () => {
  it("calls the Messages API from the browser with structured output", async () => {
    const f = fakeFetch([claudeOk(items([["keep", "good", "Clear group photo."]]))]);
    const { results } = await run(new ClaudeReviewer(claudeClient("sk-ant-test", f.fn), "claude-haiku-5-5"), singles("a.jpg"));

    expect(f.calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    // SDK 1.x sends the API key as a bearer token on API version 2026-10-21.
    expect(f.calls[0].headers.get("authorization") ?? f.calls[0].headers.get("x-api-key")).toContain("sk-ant-test");
    expect(f.calls[0].headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
    const req = f.calls[0].body;
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.output_config.effort).toBe("low");
    expect(req.output_config.format.type).toBe("json_schema");
    expect(req.messages[0].content.filter((c: any) => c.type === "image")).toHaveLength(1);
    expect(results).toEqual([{ relPath: "a.jpg", groupSig: "", action: "keep", category: "good", reason: "Clear group photo." }]);
  });

  it("treats 529 overload as retryable and 401 as fatal", async () => {
    const f = fakeFetch([[529, { type: "error", error: { type: "overloaded_error", message: "busy" } }], claudeOk(items([["keep", "good", "ok"]]))]);
    expect((await run(new ClaudeReviewer(claudeClient("k", f.fn), "m"), singles("a.jpg"))).results).toHaveLength(1);
    const bad = fakeFetch([[401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }]]);
    await expect(run(new ClaudeReviewer(claudeClient("k", bad.fn), "m"), singles("a.jpg"))).rejects.toBeInstanceOf(ProviderError);
  });
});

describe("group review", () => {
  it("keeps exactly one, sends at most six (sharpest first), and deletes the overflow", async () => {
    const specs: [string, number][] = Array.from({ length: 8 }, (_, i) => [`g${i}.jpg`, 100 + i * 10]);
    // Model picks index 2 of the sharpest-first order: g5.
    const answer = items(Array.from({ length: 6 }, (_, i): [string, string, string] => (i === 2 ? ["keep", "good", "Best smile."] : ["delete", "duplicate", "Eyes closed."])));
    const f = fakeFetch([geminiOk(answer)]);
    const { results } = await run(new GeminiReviewer(geminiClient("k", f.fn), "m"), [group("SIG", specs)]);

    expect(f.calls[0].body.contents[0].parts.filter((p: any) => p.inlineData)).toHaveLength(6);
    const keeps = results.filter((r) => r.action === "keep");
    expect(keeps.map((r) => r.relPath)).toEqual(["g5.jpg"]);
    expect(results).toHaveLength(8);
    expect(results.every((r) => r.groupSig === "SIG")).toBe(true);
    expect(results.find((r) => r.relPath === "g0.jpg")!.reason).toContain("keeper g5.jpg");
  });
});

describe("estimate", () => {
  it("counts requests and images the way the run sends them", () => {
    const e = estimate([...singles(...Array.from({ length: 9 }, (_, i) => `s${i}`)), group("G", Array.from({ length: 8 }, (_, i) => [`g${i}`, i]))], "gemini");
    expect(e).toMatchObject({ units: 10, requests: 3, images: 15 });
    expect(e.usd).toBeGreaterThan(0);
  });
});
