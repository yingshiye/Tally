import assert from "node:assert/strict";
import test from "node:test";
import type { Grade } from "./graders";
import { compareModes, formatDeltas, formatSummary, metricValues, modesIn, stat, summarizeMode, type EvalRecord } from "./summary";

const grade = (over: { pass?: boolean; copied?: number; consistent?: boolean; match?: boolean | null; failing?: string } = {}): Grade => ({
  hard: { grounding: [], length: [], markers: [], greeting: [], banned: [], format: [], ask: [], ...(over.failing ? { [over.failing]: ["x"] } : {}) },
  hardPass: over.pass ?? true,
  soft: {
    copiedRun: over.copied ?? 0,
    voiceGap: { avgSentenceWords: 2, contractionsPer100: 1, exclamationsPer100: 0 },
    signOffConsistent: over.consistent ?? true,
    signOffs: { ask: "dash", follow_up: "dash" },
    signOffMatchesExamples: over.match === undefined ? true : over.match,
  },
});
const rec = (mode: string, run: number, g: Grade | null, over: Partial<EvalRecord> = {}): EvalRecord => ({
  caseId: "c1", mode, run, ok: g !== null, latencyMs: 1000, ...(g ? { grade: g } : { error: "429" }), ...over,
});

test("stat computes mean and sample standard deviation", () => {
  assert.deepEqual(stat([2, 4, 6]), { mean: 4, sd: 2, n: 3 });
  assert.deepEqual(stat([5]), { mean: 5, sd: 0, n: 1 });
  assert.equal(stat([]).n, 0);
});

test("errors are counted but contribute no metric values", () => {
  const records = [rec("dry", 1, grade()), rec("dry", 2, null), rec("warm", 1, grade())];
  const s = summarizeMode("dry", records);
  assert.equal(s.samples, 1);
  assert.equal(s.errors, 1);
  assert.equal(metricValues(records).hardPass.length, 2);
  assert.deepEqual(modesIn(records), ["dry", "warm"]);
});

test("hard failures are tallied by check, and a null example match is left out", () => {
  const s = summarizeMode("baseline", [
    rec("baseline", 1, grade({ pass: false, failing: "grounding", match: null })),
    rec("baseline", 2, grade({ pass: false, failing: "grounding" })),
    rec("baseline", 3, grade()),
  ]);
  assert.deepEqual(s.hardFailures, { grounding: 2 });
  assert.equal(s.metrics.hardPass.mean, 1 / 3);
  assert.equal(s.metrics.signOffMatch.n, 2);
});

test("a change is real only when it beats the run-to-run noise", () => {
  const noisy = (copied: number[]) => summarizeMode("m", copied.map((c, i) => rec("m", i, grade({ copied: c }))));
  // Same spread, small shift: noise.
  assert.equal(compareModes(noisy([0, 8, 2, 6]), noisy([1, 9, 3, 7])).find((d) => d.metric === "copiedRun")!.real, false);
  // Tight samples, big shift: real.
  const d = compareModes(noisy([1, 1, 1, 1, 1, 1]), noisy([6, 7, 6, 7, 6, 7])).find((x) => x.metric === "copiedRun")!;
  assert.equal(d.real, true);
  assert.equal(d.change, 5.5);
  // One sample each can't show a real change.
  assert.equal(compareModes(noisy([1]), noisy([9])).find((x) => x.metric === "copiedRun")!.real, false);
});

test("formatting shows failures and marks real changes with a star", () => {
  const before = summarizeMode("dry", [rec("dry", 1, grade({ pass: false, failing: "banned" })), rec("dry", 2, grade())]);
  assert.match(formatSummary(before), /hard failures: banned 1/);
  const flat = Array.from({ length: 6 }, (_, i) => rec("dry", i, grade({ copied: 1 })));
  const up = Array.from({ length: 6 }, (_, i) => rec("dry", i, grade({ copied: 6 + (i % 2) })));
  const out = formatDeltas("dry", compareModes(summarizeMode("dry", flat), summarizeMode("dry", up)));
  assert.match(out, /\* Longest copied word run: 1\.00 -> 6\.50 \(\+5\.50\)/);
  assert.match(out, / {3}Contraction gap/); // unchanged metrics get no star
});

test("baseline drafts are compared with each voice through gapVs", async () => {
  const { baselineVsVoice } = await import("./summary");
  const gap = (n: number) => ({ avgSentenceWords: n, contractionsPer100: n, exclamationsPer100: 0 });
  const records: EvalRecord[] = [
    { ...rec("baseline", 1, grade({ match: null })), gapVs: { dry: gap(10) } },
    { ...rec("baseline", 2, grade({ match: null })), gapVs: { dry: gap(14) } },
    rec("dry", 1, grade()),
  ];
  const r = baselineVsVoice(records, "dry");
  assert.equal(r.sentenceWords.baseline.mean, 12);
  assert.equal(r.sentenceWords.styled.mean, 2); // the grade() helper's fixed gap
});

test("with no examples there is no voice gap, so those metrics stay empty", () => {
  const g = grade();
  const s = summarizeMode("baseline", [rec("baseline", 1, { ...g, soft: { ...g.soft, voiceGap: null, signOffMatchesExamples: null } })]);
  assert.equal(s.metrics.sentenceGap.n, 0);
  assert.equal(s.metrics.hardPass.n, 1);
});

const tr = (over: Partial<import("../../ai/trace").AiTrace> = {}): import("../../ai/trace").AiTrace => ({
  feature: "eval", model: "m", outcome: "ok", httpStatus: 200, latencyMs: 1000, promptTokens: 1000, outputTokens: 100, thinkingTokens: null,
  totalTokens: 1100, promptChars: 4000, finishReason: "STOP", requestId: null, ...over,
});

test("percentile interpolates and copes with no values", async () => {
  const { percentile } = await import("./summary");
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30);
  assert.equal(percentile([10, 20], 50), 15);
  assert.ok(Math.abs(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 100], 95) - 59.05) < 1e-9);
  assert.equal(percentile([7], 95), 7);
  assert.ok(Number.isNaN(percentile([], 50)));
});

test("outcomes, retries, ok-only latency percentiles and token metrics are summarized; timeouts don't inflate latency", () => {
  const records: EvalRecord[] = [
    rec("m", 1, grade(), { trace: tr({ latencyMs: 1000 }) }),
    rec("m", 2, grade(), { trace: tr({ latencyMs: 2000, promptTokens: 1200 }), attempts: 2 }),
    rec("m", 3, grade(), { trace: tr({ latencyMs: 3000, thinkingTokens: 40 }) }),
    rec("m", 4, null, { trace: tr({ outcome: "timeout", httpStatus: null, latencyMs: 30000, promptTokens: null, outputTokens: null }) }),
  ];
  const s = summarizeMode("m", records);
  assert.deepEqual(s.outcomes, { ok: 3, timeout: 1 });
  assert.equal(s.retried, 1);
  assert.deepEqual(s.latency, { p50: 2000, p95: 2900, max: 3000 });
  assert.equal(s.metrics.promptTokens.mean, 1066.6666666666667);
  assert.equal(s.metrics.promptTokens.n, 3);
  assert.equal(s.metrics.thinkingTokens.n, 1);
  assert.match(formatSummary(s), /calls: ok 3, timeout 1; 1 retried/);
  assert.match(formatSummary(s), /latency of ok calls: p50 2000 ms, p95 2900 ms, max 3000 ms/);
});

test("runs saved before tracing still summarize, with empty token metrics", () => {
  const s = summarizeMode("m", [rec("m", 1, grade())]);
  assert.deepEqual(s.outcomes, {});
  assert.equal(s.metrics.promptTokens.n, 0);
  assert.equal(s.metrics.latencyMs.n, 1);
  assert.ok(Number.isNaN(s.latency.p50));
  assert.doesNotMatch(formatSummary(s), /latency of ok calls/);
});

test("exampleCost is the extra prompt tokens a voice adds over the baseline, per case", async () => {
  const { exampleCost } = await import("./summary");
  const at = (mode: string, caseId: string, promptTokens: number) => rec(mode, 1, grade(), { caseId, trace: tr({ promptTokens }) });
  const records = [at("baseline", "a", 1000), at("baseline", "a", 1020), at("dry", "a", 1300), at("baseline", "b", 2000), at("dry", "b", 2250), at("dry", "c", 900)];
  assert.deepEqual(exampleCost(records, "dry"), { tokens: 270, cases: 2 }); // (1300-1010 + 2250-2000) / 2; case c has no baseline
  assert.equal(exampleCost(records, "warm"), null);
});
