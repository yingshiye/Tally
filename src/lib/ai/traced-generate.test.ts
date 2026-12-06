import assert from "node:assert/strict";
import test from "node:test";
import { GeminiError } from "./gemini";
import { tracedGenerator } from "./traced-generate";
import type { AiTrace } from "./trace";

const good = {
  candidates: [{ content: { parts: [{ text: '{"x":1}' }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 4, totalTokenCount: 24 },
};
const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const make = (fetchImpl: typeof fetch, sink: (t: AiTrace) => void | Promise<void>) =>
  tracedGenerator({ apiKey: "k", feature: "f", schema: {}, requestId: "00000000-0000-4000-8000-000000000001", sink, fetchImpl });

test("a successful call returns the data and reports its trace once", async () => {
  const seen: AiTrace[] = [];
  const out = await make(reply(good), (t) => void seen.push(t))("hi");
  assert.deepEqual(out, { x: 1 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].feature, "f");
  assert.equal(seen[0].outcome, "ok");
  assert.equal(seen[0].promptTokens, 20);
  assert.equal(seen[0].requestId, "00000000-0000-4000-8000-000000000001");
});

test("a failed call is reported with its outcome and still throws the original error", async () => {
  const seen: AiTrace[] = [];
  await assert.rejects(make(reply({}, 429), (t) => void seen.push(t))("hi"), (e: unknown) => e instanceof GeminiError && e.status === 429);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].outcome, "rate_limited");
});

test("a sink that throws or rejects never changes the result or the error", async () => {
  const boom = () => {
    throw new Error("db down");
  };
  assert.deepEqual(await make(reply(good), boom)("hi"), { x: 1 });
  assert.deepEqual(await make(reply(good), async () => Promise.reject(new Error("db down")))("hi"), { x: 1 });
  await assert.rejects(make(reply({}, 500), boom)("hi"), (e: unknown) => e instanceof GeminiError && e.status === 500);
});
