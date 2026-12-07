import assert from "node:assert/strict";
import test from "node:test";
import { GeminiError, generateWithTools, toolResultsContent, type Content } from "./gemini";

const tools = [{ name: "list_due", description: "d", parameters: { type: "object", properties: {} } }];
const user: Content = { role: "user", parts: [{ text: "what is due?" }] };
const usage = { promptTokenCount: 40, candidatesTokenCount: 6, totalTokenCount: 46 };
const base = { apiKey: "KEY-123", contents: [user], tools, feature: "agent_test" };

// Records the request body and replies with `body`.
const spy = (body: unknown, status = 200) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const seen: { url: string; headers: Record<string, string>; body: Record<string, any> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { seen, fetchImpl };
};

const callPart = { functionCall: { name: "list_due", args: { limit: 3 }, id: "c1" }, thoughtSignature: "SIG-ABC" };

test("a tool request comes back as calls, with the model's parts untouched (signature included)", async () => {
  const { fetchImpl, seen } = spy({ candidates: [{ content: { role: "model", parts: [callPart] }, finishReason: "STOP" }], usageMetadata: usage });
  const turn = await generateWithTools({ ...base, fetchImpl, requestId: "r1" });
  assert.deepEqual(turn.calls, [{ name: "list_due", args: { limit: 3 }, id: "c1" }]);
  assert.equal(turn.text, "");
  assert.deepEqual(turn.content, { role: "model", parts: [callPart] });
  assert.equal(turn.trace.outcome, "ok");
  assert.equal(turn.trace.promptTokens, 40);
  assert.equal(turn.trace.requestId, "r1");
  // Request shape: key in a header, tools declared, mode AUTO.
  assert.equal(seen[0].headers["x-goog-api-key"], "KEY-123");
  assert.ok(!seen[0].url.includes("KEY-123"));
  assert.deepEqual(seen[0].body.tools, [{ functionDeclarations: tools }]);
  assert.deepEqual(seen[0].body.toolConfig, { functionCallingConfig: { mode: "AUTO" } });
});

test("parallel calls are all returned, and a final answer is text with no calls", async () => {
  const two = { candidates: [{ content: { role: "model", parts: [callPart, { functionCall: { name: "list_due", args: {} } }] } }] };
  const t = await generateWithTools({ ...base, fetchImpl: spy(two).fetchImpl });
  assert.equal(t.calls.length, 2);
  assert.deepEqual(t.calls[1], { name: "list_due", args: {} });
  const final = await generateWithTools({ ...base, fetchImpl: spy({ candidates: [{ content: { parts: [{ text: "Done " }, { text: "now." }] } }] }).fetchImpl });
  assert.deepEqual(final.calls, []);
  assert.equal(final.text, "Done now.");
});

test("thought parts are not part of the answer text, but stay in the echoed content", async () => {
  const parts = [{ text: "hidden reasoning", thought: true }, { text: "Answer." }];
  const t = await generateWithTools({ ...base, fetchImpl: spy({ candidates: [{ content: { parts } }] }).fetchImpl });
  assert.equal(t.text, "Answer.");
  assert.equal(t.content.parts.length, 2);
});

test("system text, ANY mode and allowed names go into the request; the history is sent as given", async () => {
  const { fetchImpl, seen } = spy({ candidates: [{ content: { parts: [callPart] } }] });
  const history: Content[] = [user, { role: "model", parts: [callPart] }, toolResultsContent([{ name: "list_due", id: "c1", response: { items: [] } }])];
  await generateWithTools({ ...base, contents: history, system: "Be brief.", toolMode: "ANY", allowedFunctionNames: ["list_due"], fetchImpl });
  assert.deepEqual(seen[0].body.systemInstruction, { parts: [{ text: "Be brief." }] });
  assert.deepEqual(seen[0].body.toolConfig, { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["list_due"] } });
  assert.deepEqual(seen[0].body.contents[1].parts[0].thoughtSignature, "SIG-ABC");
});

test("toolResultsContent answers every call in one user turn, keeping ids", () => {
  const c = toolResultsContent([{ name: "a", id: "1", response: { x: 1 } }, { name: "b", response: { y: 2 } }]);
  assert.deepEqual(c, { role: "user", parts: [{ functionResponse: { name: "a", id: "1", response: { x: 1 } } }, { functionResponse: { name: "b", response: { y: 2 } } }] });
});

test("failures throw GeminiError with a trace: http error, timeout, and output with nothing usable", async () => {
  await assert.rejects(generateWithTools({ ...base, fetchImpl: spy({ error: "quota" }, 429).fetchImpl }), (e: unknown) => e instanceof GeminiError && e.status === 429 && e.trace?.outcome === "rate_limited");
  const timeout = (async () => {
    throw new DOMException("timed out", "TimeoutError");
  }) as unknown as typeof fetch;
  await assert.rejects(generateWithTools({ ...base, fetchImpl: timeout }), (e: unknown) => e instanceof GeminiError && e.trace?.outcome === "timeout");
  for (const body of [{ candidates: [{ finishReason: "MALFORMED_FUNCTION_CALL" }], usageMetadata: usage }, { candidates: [{ content: { parts: [{}] } }] }]) {
    await assert.rejects(generateWithTools({ ...base, fetchImpl: spy(body).fetchImpl }), (e: unknown) => e instanceof GeminiError && e.trace?.outcome === "bad_output");
  }
});

test("the trace holds numbers and labels only, never the prompt, tool args or the key", async () => {
  const secret = "SECRET-PROMPT";
  const { fetchImpl } = spy({ candidates: [{ content: { parts: [callPart] } }], usageMetadata: usage });
  const t = await generateWithTools({ ...base, contents: [{ role: "user", parts: [{ text: secret }] }], fetchImpl });
  const flat = JSON.stringify(t.trace);
  assert.ok(!flat.includes(secret) && !flat.includes("KEY-123") && !flat.includes("SIG-ABC") && !flat.includes("limit"));
  assert.ok(t.trace.promptChars > secret.length);
});
