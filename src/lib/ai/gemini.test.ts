import assert from "node:assert/strict";
import test from "node:test";
import { GeminiError, generateJson, generateJsonTraced } from "./gemini";

const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
const good = {
  candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5, thoughtsTokenCount: 7, totalTokenCount: 62 },
};
const base = { apiKey: "k", prompt: "hello there", schema: {}, feature: "test_feature" };
// A clock that advances 250 ms per reading, so latency is predictable.
const clock = () => {
  let t = 0;
  return () => (t += 250);
};

test("a good call returns the data and a trace with timing and tokens", async () => {
  const { data, trace } = await generateJsonTraced({ ...base, fetchImpl: reply(good) as typeof fetch, clock: clock(), requestId: "req-1" });
  assert.deepEqual(data, { ok: true });
  assert.deepEqual(trace, {
    feature: "test_feature", model: "gemini-3.1-flash-lite", outcome: "ok", httpStatus: 200, latencyMs: 250,
    promptTokens: 50, outputTokens: 5, thinkingTokens: 7, totalTokens: 62, promptChars: 11, finishReason: "STOP", requestId: "req-1",
  });
});

test("a rate limit throws a GeminiError whose trace says so", async () => {
  await assert.rejects(generateJsonTraced({ ...base, fetchImpl: reply({ error: "quota" }, 429) as typeof fetch, clock: clock() }), (e: unknown) => {
    assert.ok(e instanceof GeminiError);
    assert.equal(e.status, 429);
    assert.equal(e.trace?.outcome, "rate_limited");
    assert.equal(e.trace?.httpStatus, 429);
    assert.equal(e.trace?.promptTokens, null);
    return true;
  });
});

test("a timeout is told apart from other network failures", async () => {
  const timeout = (async () => {
    throw new DOMException("The operation timed out", "TimeoutError");
  }) as unknown as typeof fetch;
  const dropped = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  await assert.rejects(generateJsonTraced({ ...base, fetchImpl: timeout }), (e: unknown) => e instanceof GeminiError && e.status === 0 && e.trace?.outcome === "timeout");
  await assert.rejects(generateJsonTraced({ ...base, fetchImpl: dropped }), (e: unknown) => e instanceof GeminiError && e.status === 0 && e.trace?.outcome === "network");
});

test("empty or malformed model output is bad_output, and still reports the tokens spent", async () => {
  const empty = { candidates: [{ content: { parts: [{}] } }], usageMetadata: { promptTokenCount: 9, totalTokenCount: 9 } };
  const malformed = { candidates: [{ content: { parts: [{ text: "{not json" }] } }], usageMetadata: { promptTokenCount: 9, totalTokenCount: 9 } };
  for (const body of [empty, malformed]) {
    await assert.rejects(generateJsonTraced({ ...base, fetchImpl: reply(body) as typeof fetch }), (e: unknown) => {
      assert.ok(e instanceof GeminiError);
      assert.equal(e.status, 0);
      assert.equal(e.trace?.outcome, "bad_output");
      assert.equal(e.trace?.httpStatus, 200);
      assert.equal(e.trace?.promptTokens, 9);
      return true;
    });
  }
});

test("the trace never contains the prompt, the answer or the key", async () => {
  const secret = "SECRET-PROMPT-TEXT";
  const { trace } = await generateJsonTraced({ ...base, prompt: secret, apiKey: "KEY-123", fetchImpl: reply(good) as typeof fetch });
  const flat = JSON.stringify(trace);
  assert.ok(!flat.includes(secret) && !flat.includes("KEY-123") && !flat.includes("true"));
  assert.equal(trace.promptChars, secret.length);
});

test("generateJson still returns just the data, and still throws GeminiError on failure", async () => {
  assert.deepEqual(await generateJson({ apiKey: "k", prompt: "p", schema: {}, fetchImpl: reply(good) as typeof fetch }), { ok: true });
  await assert.rejects(generateJson({ apiKey: "k", prompt: "p", schema: {}, fetchImpl: reply({}, 500) as typeof fetch }), (e: unknown) => e instanceof GeminiError && e.status === 500);
});
