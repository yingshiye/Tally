import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { GeminiError, type Content, type ToolCall, type ToolTurn } from "@/lib/ai/gemini";
import type { AiTrace } from "@/lib/ai/trace";
import { callKey, defineTool, runAgent, ToolError, type Model, type Tool } from "./loop";

const trace = (over: Partial<AiTrace> = {}): AiTrace => ({
  feature: "t", model: "m", outcome: "ok", httpStatus: 200, latencyMs: 10, promptTokens: 100, outputTokens: 10, thinkingTokens: null,
  totalTokens: 110, promptChars: 1, finishReason: "STOP", requestId: null, ...over,
});
// A model turn that calls tools. The signature part proves the loop echoes content untouched.
const calls = (...cs: ToolCall[]): ToolTurn => ({
  content: { role: "model", parts: cs.map((c) => ({ functionCall: { name: c.name, args: c.args, ...(c.id ? { id: c.id } : {}) }, thoughtSignature: "SIG" })) },
  calls: cs, text: "", trace: trace(),
});
const says = (text: string): ToolTurn => ({ content: { role: "model", parts: [{ text }] }, calls: [], text, trace: trace() });
const call = (name: string, args: Record<string, unknown> = {}, id?: string): ToolCall => ({ name, args, ...(id ? { id } : {}) });

// A scripted model: returns the next prepared turn (or throws it), and records every request it saw.
function script(...turns: (ToolTurn | Error)[]) {
  const seen: { contents: Content[]; toolMode: string }[] = [];
  let i = 0;
  const model: Model = async (req) => {
    seen.push({ contents: structuredClone(req.contents), toolMode: req.toolMode });
    const t = turns[Math.min(i++, turns.length - 1)];
    if (t instanceof Error) throw t;
    return t;
  };
  return { model, seen, used: () => i };
}

const echo = defineTool({
  declaration: { name: "echo", description: "e", parameters: { type: "object", properties: {} } },
  args: z.object({ n: z.number() }),
  run: async ({ n }) => ({ n }),
});
const tools: Tool[] = [echo];
const fast = { sleep: async () => {} };
const gErr = (outcome: AiTrace["outcome"], status: number) => new GeminiError("x", status, "", trace({ outcome, httpStatus: status || null, promptTokens: null, outputTokens: null, totalTokens: null }));

test("a plain answer ends the run in one step", async () => {
  const r = await runAgent({ model: script(says("hi")).model, tools, task: "go", ...fast });
  assert.equal(r.reason, "done");
  assert.equal(r.finalText, "hi");
  assert.equal(r.steps.length, 1);
  assert.equal(r.tokens, 110);
});

test("tools run, results go back in one user turn, and the model's content is echoed unchanged", async () => {
  const s = script(calls(call("echo", { n: 1 }, "a"), call("echo", { n: 2 }, "b")), says("done"));
  const r = await runAgent({ model: s.model, tools, task: "go", ...fast });
  assert.equal(r.reason, "done");
  assert.equal(r.toolCalls, 2);
  assert.deepEqual(r.steps[0].calls.map((c) => c.outcome), ["ok", "ok"]);
  const second = s.seen[1].contents;
  assert.equal(second.length, 3);
  assert.equal(second[1].parts[0].thoughtSignature, "SIG");
  assert.deepEqual(second[2], { role: "user", parts: [
    { functionResponse: { name: "echo", id: "a", response: { n: 1 } } },
    { functionResponse: { name: "echo", id: "b", response: { n: 2 } } },
  ] });
  assert.equal(s.seen[1].toolMode, "AUTO");
});

test("bad arguments, unknown tools and tool failures come back as errors the model can read; the run goes on", async () => {
  const boom = defineTool({ declaration: { name: "boom", description: "b", parameters: {} }, args: z.object({}), run: async () => { throw new Error("db password is hunter2"); } });
  const polite = defineTool({ declaration: { name: "polite", description: "p", parameters: {} }, args: z.object({}), run: async () => { throw new ToolError("No such ask."); } });
  const s = script(calls(call("echo", { n: "x" }), call("nope"), call("boom"), call("polite")), says("ok"));
  const r = await runAgent({ model: s.model, tools: [echo, boom, polite], task: "go", ...fast });
  assert.equal(r.reason, "done");
  assert.deepEqual(r.steps[0].calls.map((c) => c.outcome), ["error", "error", "error", "error"]);
  const answers = s.seen[1].contents[2].parts.map((p) => (p.functionResponse as { response: { error: string } }).response.error);
  assert.match(answers[0], /Invalid arguments: n/);
  assert.match(answers[1], /Unknown tool "nope"/);
  assert.equal(answers[2], "The tool failed."); // internals are not leaked
  assert.equal(answers[3], "No such ask.");
  assert.ok(!JSON.stringify(r.contents).includes("hunter2"));
});

test("an oversized tool result is replaced by an error", async () => {
  const big = defineTool({ declaration: { name: "big", description: "b", parameters: {} }, args: z.object({}), run: async () => ({ text: "x".repeat(500) }) });
  const r = await runAgent({ model: script(calls(call("big")), says("ok")).model, tools: [big], task: "go", limits: { maxResultChars: 100 }, ...fast });
  assert.equal(r.steps[0].calls[0].outcome, "error");
  assert.match(r.steps[0].calls[0].error!, /too large/);
});

test("max steps stops the run with no further model call, and the summary is written in code", async () => {
  const s = script(calls(call("echo", { n: 1 })), calls(call("echo", { n: 2 })), says("never asked"));
  const r = await runAgent({ model: s.model, tools, task: "go", limits: { maxSteps: 2 }, ...fast });
  assert.equal(r.reason, "max_steps");
  assert.equal(r.steps.length, 2);
  assert.equal(s.used(), 2);
  assert.match(r.finalText, /step limit after 2 steps and 2 tool calls \(echo x2\)/);
});

test("too many tool calls: the batch is not run and is not counted in the summary", async () => {
  const s = script(calls(call("echo", { n: 1 })), calls(call("echo", { n: 2 }), call("echo", { n: 3 })), says("never asked"));
  const r = await runAgent({ model: s.model, tools, task: "go", limits: { maxToolCalls: 2 }, ...fast });
  assert.equal(r.reason, "max_tool_calls");
  assert.equal(r.toolCalls, 1);
  assert.deepEqual(r.steps[1].calls.map((c) => c.outcome), ["not_run", "not_run"]);
  assert.equal(s.used(), 2);
  assert.match(r.finalText, /tool-call limit after 2 steps and 1 tool calls \(echo\)/);
});

test("the same call twice in a row stops the run, and is not run the second time", async () => {
  let runs = 0;
  const counted = defineTool({ declaration: { name: "echo", description: "e", parameters: {} }, args: z.object({ n: z.number() }), run: async () => { runs++; return {}; } });
  const s = script(calls(call("echo", { n: 1 })), calls(call("echo", { n: 1 })), says("loop detected"));
  const r = await runAgent({ model: s.model, tools: [counted], task: "go", ...fast });
  assert.equal(r.reason, "repeat");
  assert.equal(runs, 1);
  assert.equal(r.steps[1].calls[0].outcome, "not_run");
  // A repeat inside one batch counts too, and key order does not hide it.
  assert.equal(callKey(call("a", { x: 1, y: 2 })), callKey(call("a", { y: 2, x: 1 })));
  const r2 = await runAgent({ model: script(calls(call("echo", { n: 1 }), call("echo", { n: 1 })), says("s")).model, tools: [counted], task: "go", ...fast });
  assert.equal(r2.reason, "repeat");
  // The same call after a different one is fine.
  const r3 = await runAgent({ model: script(calls(call("echo", { n: 1 })), calls(call("echo", { n: 2 })), calls(call("echo", { n: 1 })), says("ok")).model, tools, task: "go", ...fast });
  assert.equal(r3.reason, "done");
});

test("the token budget and the wall clock stop the run between steps", async () => {
  const many = Array.from({ length: 10 }, (_, i) => calls(call("echo", { n: i })));
  const rt = await runAgent({ model: script(...many, says("s")).model, tools, task: "go", limits: { maxTokens: 250 }, ...fast });
  assert.equal(rt.reason, "token_budget");
  assert.equal(rt.steps.length, 3); // 110 + 110 + 110 >= 250 only after the third
  let t = 0;
  const rw = await runAgent({ model: script(...many, says("s")).model, tools, task: "go", limits: { maxWallMs: 1000 }, now: () => (t += 400), ...fast });
  assert.equal(rw.reason, "time");
});

test("a model failure that may pass is retried once; a permanent one ends the run", async () => {
  const s = script(gErr("rate_limited", 429), says("ok"));
  const r = await runAgent({ model: s.model, tools, task: "go", ...fast });
  assert.equal(r.reason, "done");
  assert.equal(r.retries, 1);
  assert.deepEqual(r.traces.map((t) => t.outcome), ["rate_limited", "ok"]);
  const twice = script(gErr("timeout", 0), gErr("timeout", 0), says("never"));
  const r2 = await runAgent({ model: twice.model, tools, task: "go", ...fast });
  assert.equal(r2.reason, "model_error");
  assert.equal(twice.used(), 2);
  const bad = script(gErr("http_error", 400), says("never"));
  const r3 = await runAgent({ model: bad.model, tools, task: "go", ...fast });
  assert.equal(r3.reason, "model_error");
  assert.equal(bad.used(), 1);
  assert.equal(r3.retries, 0);
});
