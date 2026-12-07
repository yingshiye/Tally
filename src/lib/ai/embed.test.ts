import assert from "node:assert/strict";
import { test } from "node:test";
import { EMBED_BATCH_SIZE, EMBEDDING_DIMENSIONS, EmbedError, embedTexts, toVectorLiteral, withRole } from "./embed";
import type { AiTrace } from "./trace";

const vec = (seed: number) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? seed : 0));
const okFetch = (calls: { body: { requests: { content: { parts: { text: string }[] }; output_dimensionality: number }[] } }[] = []) =>
  (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ body });
    return new Response(JSON.stringify({ embeddings: body.requests.map((_: unknown, i: number) => ({ values: vec(i + 1) })) }), { status: 200 });
  }) as unknown as typeof fetch;

test("withRole prefixes documents and queries differently", () => {
  assert.equal(withRole("hello", "query"), "task: search result | query: hello");
  assert.equal(withRole("hello", "document"), "title: none | text: hello");
  assert.equal(withRole("hello", "document", " Acme "), "title: Acme | text: hello");
});

test("withRole truncates very long text", () => {
  assert.ok(withRole("x".repeat(100_000), "query").length < 25_000);
});

test("embedTexts returns vectors in order and sends the dimension", async () => {
  const calls: Parameters<typeof okFetch>[0] = [];
  const out = await embedTexts({ apiKey: "k", texts: ["a", "b"], role: "document", fetchImpl: okFetch(calls) });
  assert.equal(out.length, 2);
  assert.equal(out[1][0], 2);
  assert.equal(calls![0].body.requests[0].output_dimensionality, EMBEDDING_DIMENSIONS);
  assert.equal(calls![0].body.requests[0].content.parts[0].text, "title: none | text: a");
});

test("embedTexts splits large input into batches and keeps order", async () => {
  const calls: Parameters<typeof okFetch>[0] = [];
  const texts = Array.from({ length: EMBED_BATCH_SIZE + 3 }, (_, i) => `t${i}`);
  const out = await embedTexts({ apiKey: "k", texts, role: "query", fetchImpl: okFetch(calls) });
  assert.equal(out.length, texts.length);
  assert.equal(calls!.length, 2);
  assert.equal(calls![1].body.requests.length, 3);
});

test("embedTexts with no texts makes no request", async () => {
  let called = false;
  const out = await embedTexts({ apiKey: "k", texts: [], role: "document", fetchImpl: (async () => ((called = true), new Response("{}"))) as unknown as typeof fetch });
  assert.deepEqual(out, []);
  assert.equal(called, false);
});

test("an HTTP error becomes an EmbedError with a trace and no body text", async () => {
  const traces: AiTrace[] = [];
  const f = (async () => new Response("secret detail", { status: 429 })) as unknown as typeof fetch;
  await assert.rejects(
    embedTexts({ apiKey: "k", texts: ["a"], role: "document", fetchImpl: f, onTrace: (t) => traces.push(t) }),
    (e) => e instanceof EmbedError && e.status === 429 && e.trace?.outcome === "rate_limited" && !JSON.stringify(e).includes("secret"),
  );
  assert.equal(traces.length, 1);
});

test("a wrong vector size or count is rejected as bad output", async () => {
  const short = (async () => new Response(JSON.stringify({ embeddings: [{ values: [1, 2, 3] }] }), { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(embedTexts({ apiKey: "k", texts: ["a"], role: "document", fetchImpl: short }), (e) => e instanceof EmbedError && e.trace?.outcome === "bad_output");
  const missing = (async () => new Response(JSON.stringify({ embeddings: [] }), { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(embedTexts({ apiKey: "k", texts: ["a"], role: "document", fetchImpl: missing }), EmbedError);
});

test("a network failure is traced as network", async () => {
  const f = (async () => {
    throw new Error("down");
  }) as unknown as typeof fetch;
  await assert.rejects(embedTexts({ apiKey: "k", texts: ["a"], role: "document", fetchImpl: f }), (e) => e instanceof EmbedError && e.trace?.outcome === "network");
});

test("toVectorLiteral writes pgvector text form", () => {
  assert.equal(toVectorLiteral([0.5, -1, 2]), "[0.5,-1,2]");
});
