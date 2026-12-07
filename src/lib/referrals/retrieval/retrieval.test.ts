import assert from "node:assert/strict";
import test from "node:test";
import { bm25Ranker, bm25Scores, topOfLibraryRanker } from "./bm25";
import { evaluate, mean, scoreRanking, summarize, type RetrievalCase } from "./metrics";
import { stem, terms } from "./text";
import type { Doc } from "./types";

test("terms: lowercases, drops filler and one-letter words, and folds common endings", () => {
  assert.deepEqual(terms("The Pipelines are running, and you will build a pipeline!"), ["pipeline", "runn", "build", "pipeline"]);
  assert.deepEqual(terms("A/B tests on PostgreSQL"), ["test", "postgresql"]);
  assert.equal(stem("batches"), "batch");
  assert.equal(stem("pipelines"), "pipeline");
  assert.equal(stem("classes"), "class");
  assert.equal(stem("queries"), "query");
  // Short words are left alone rather than stripped to nothing.
  assert.equal(stem("is"), "is");
  assert.equal(stem("bus"), "bus");
});

const docs: Doc[] = [
  { id: "a", text: "Built a Python pipeline for sales reports" },
  { id: "b", text: "Ran weekly labs for students" },
  { id: "c", text: "Python Python Python pipeline pipeline" },
  { id: "d", text: "Managed a budget" },
];

test("bm25: documents that share rare words rank first, and the ranking is complete and repeatable", async () => {
  const ranked = await bm25Ranker("python pipeline for sales", docs);
  assert.equal(ranked.length, docs.length);
  assert.equal(ranked[0], "a");
  assert.deepEqual(await bm25Ranker("python pipeline for sales", docs), ranked);
  // Documents with no matching term come last, in library order.
  assert.deepEqual(ranked.slice(-2), ["b", "d"]);
});

test("bm25: a term in every document counts for less than a rare one, and no match scores zero", () => {
  const shared = bm25Scores("python", [{ id: "x", text: "python tools" }, { id: "y", text: "python lab" }]);
  const rare = bm25Scores("python", [{ id: "x", text: "python tools" }, { id: "y", text: "go lab" }]);
  assert.ok(rare[0] > shared[0]);
  assert.deepEqual(bm25Scores("zebra", docs), [0, 0, 0, 0]);
  assert.deepEqual(bm25Scores("", docs), [0, 0, 0, 0]);
});

test("top of library keeps library order whatever the query", async () => {
  assert.deepEqual(await topOfLibraryRanker("anything", docs), ["a", "b", "c", "d"]);
});

test("scoreRanking: recall, precision, hit, reciprocal rank and per-bullet ranks", () => {
  const s = scoreRanking(["x", "r1", "y", "r2", "z"], ["r1", "r2", "r3"], 3);
  assert.equal(s.recall, 1 / 3);
  assert.equal(s.precision, 1 / 3);
  assert.equal(s.hit, 1);
  assert.equal(s.rr, 1 / 2);
  assert.deepEqual(s.ranks, [2, 4, 0]);
  const miss = scoreRanking(["x", "y"], ["r"], 2);
  assert.deepEqual({ recall: miss.recall, hit: miss.hit, rr: miss.rr }, { recall: 0, hit: 0, rr: 0 });
});

test("evaluate and summarize average over cases", async () => {
  const cases: RetrievalCase[] = [
    { id: "c1", kind: "exact", label: "", query: "python pipeline for sales reports", relevant: ["a"] },
    { id: "c2", kind: "paraphrase", label: "", query: "weekly labs", relevant: ["d"] },
  ];
  const scores = await evaluate(bm25Ranker, docs, cases, 1);
  assert.deepEqual(scores.map((s) => s.hit), [1, 0]);
  assert.equal(summarize(scores).hit, 0.5);
  assert.equal(mean([]), 0);
});
