import assert from "node:assert/strict";
import { test } from "node:test";
import { cosine, embeddingRanker, hybridRanker, rankByVectors, type Embed } from "./embedding";
import type { Doc, Ranker } from "./types";

const docs: Doc[] = [{ id: "a", text: "alpha" }, { id: "b", text: "beta" }, { id: "c", text: "gamma" }];

test("cosine: same direction 1, orthogonal 0, zero vector 0", () => {
  assert.ok(Math.abs(cosine([1, 2], [2, 4]) - 1) < 1e-9);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0, 0], [1, 1]), 0);
});

test("rankByVectors puts the closest first and keeps library order on ties", () => {
  assert.deepEqual(rankByVectors([1, 0], docs, [[0, 1], [1, 0], [1, 0]]), ["b", "c", "a"]);
});

test("embeddingRanker embeds the library once and each query once", async () => {
  const calls: string[] = [];
  const vec: Record<string, number[]> = { alpha: [1, 0], beta: [0, 1], gamma: [1, 1], q1: [0, 1], q2: [1, 0] };
  const embed: Embed = async (texts, role) => (calls.push(`${role}:${texts.length}`), texts.map((t) => vec[t]));
  const rank = embeddingRanker(embed);
  assert.equal((await rank("q1", docs))[0], "b");
  assert.equal((await rank("q2", docs))[0], "a");
  assert.deepEqual(calls.filter((c) => c.startsWith("document")), ["document:3"]);
  assert.equal(calls.filter((c) => c.startsWith("query")).length, 2);
});

test("hybridRanker rewards documents both rankers like, and keeps everything", async () => {
  const r1: Ranker = async () => ["a", "b", "c"];
  const r2: Ranker = async () => ["b", "a", "c"];
  const r3: Ranker = async () => ["c", "b", "a"];
  const out = await hybridRanker([r1, r2, r3])("q", docs);
  assert.equal(out[0], "b");
  assert.equal(out.length, 3);
});

test("hybridRanker breaks exact ties by library order", async () => {
  const r1: Ranker = async () => ["a", "b"];
  const r2: Ranker = async () => ["b", "a"];
  assert.deepEqual(await hybridRanker([r1, r2])("q", docs), ["a", "b"]);
});
