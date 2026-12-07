import assert from "node:assert/strict";
import test from "node:test";
import { generateWithToolsClaude, toClaudeMessages } from "./claude";
import { toolResultsContent, type Content } from "./gemini";

const tools = [{ name: "echo", description: "e", parameters: { type: "object", properties: { n: { type: "number" } } } }];
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const msg = (content: unknown[], over: Record<string, unknown> = {}) => ({
  id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason: "tool_use", stop_sequence: null,
  usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, ...over,
});
const base = { apiKey: "k", tools, feature: "t", contents: [{ role: "user", parts: [{ text: "go" }] }] as Content[] };

test("a tool_use reply becomes calls with ids, and its blocks are kept verbatim for the next request", async () => {
  const blocks = [{ type: "thinking", thinking: "", signature: "SIG" }, { type: "tool_use", id: "toolu_1", name: "echo", input: { n: 1 } }];
  const turn = await generateWithToolsClaude({ ...base, fetchImpl: reply(msg(blocks)) as never });
  assert.deepEqual(turn.calls, [{ name: "echo", args: { n: 1 }, id: "toolu_1" }]);
  assert.deepEqual(turn.content.parts, blocks.map((b) => ({ anthropic: b })));
  assert.equal(turn.trace.outcome, "ok");
  assert.equal(turn.trace.promptTokens, 100);
  assert.equal(turn.trace.totalTokens, 120);
  assert.equal(turn.trace.finishReason, "tool_use");
});

test("the history converts: model blocks pass through, tool answers become tool_result blocks before any text", () => {
  const model: Content = { role: "model", parts: [{ anthropic: { type: "tool_use", id: "t1", name: "echo", input: {} } }] };
  const answers = toolResultsContent([{ name: "echo", id: "t1", response: { n: 1 } }, { name: "echo", id: "t2", response: { error: "nope" } }]);
  const out = toClaudeMessages([{ role: "user", parts: [{ text: "go" }] }, model, { role: "user", parts: [{ text: "note" }, ...answers.parts] }]);
  assert.deepEqual(out[1], { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "echo", input: {} }] });
  assert.deepEqual(out[2].content.map((b) => b.type), ["tool_result", "tool_result", "text"]);
  assert.equal(out[2].content[0].is_error, undefined);
  assert.equal(out[2].content[1].is_error, true);
  assert.equal(out[2].content[1].tool_use_id, "t2");
});

test("a text answer has no calls; NONE sends tool_choice none", async () => {
  let sent: Record<string, unknown> = {};
  const fetchImpl = async (_u: unknown, init?: { body?: string }) => {
    sent = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(msg([{ type: "text", text: "done" }], { stop_reason: "end_turn" })), { status: 200, headers: { "content-type": "application/json" } });
  };
  const turn = await generateWithToolsClaude({ ...base, system: "S", toolMode: "NONE", fetchImpl: fetchImpl as never });
  assert.equal(turn.text, "done");
  assert.equal(turn.calls.length, 0);
  assert.deepEqual(sent.tool_choice, { type: "none" });
  assert.equal(sent.system, "S");
  assert.equal(sent.model, "claude-haiku-5-5");
});

test("HTTP failures carry a trace: 429 rate_limited, 529 overloaded, 400 http_error", async () => {
  for (const [status, outcome] of [[429, "rate_limited"], [529, "overloaded"], [400, "http_error"]] as const) {
    await assert.rejects(
      generateWithToolsClaude({ ...base, fetchImpl: reply({ type: "error", error: { type: "x", message: "m" } }, status) as never }),
      (e: { name: string; status: number; trace: { outcome: string; httpStatus: number } }) => e.name === "ClaudeError" && e.status === status && e.trace.outcome === outcome && e.trace.httpStatus === status,
    );
  }
});

test("a network failure is a network trace; a refusal or an empty reply is bad_output", async () => {
  await assert.rejects(
    generateWithToolsClaude({ ...base, fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as never }),
    (e: { trace: { outcome: string } }) => e.trace.outcome === "network",
  );
  for (const m of [msg([], { stop_reason: "refusal" }), msg([{ type: "text", text: "  " }], { stop_reason: "end_turn" })]) {
    await assert.rejects(generateWithToolsClaude({ ...base, fetchImpl: reply(m) as never }), (e: { trace: { outcome: string } }) => e.trace.outcome === "bad_output");
  }
});
