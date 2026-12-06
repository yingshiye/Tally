// Turns a list of graded eval samples into per-mode numbers, and compares two runs while telling real
// differences from run-to-run noise. Pure; the runner script only adds the network and the files.
import type { AiTrace } from "../../ai/trace";
import type { Drafts } from "../ai";
import type { Grade, VoiceProfile } from "./graders";

export type EvalRecord = {
  caseId: string;
  /** "baseline" (no examples) or a voice id. */
  mode: string;
  run: number;
  ok: boolean;
  error?: string;
  /** Wall-clock time for the sample, including any waiting before a retry. */
  latencyMs: number;
  /** The final call's trace (timing, tokens, outcome). Absent in runs saved before tracing. */
  trace?: AiTrace;
  /** Calls made for this sample; more than 1 means it was retried after a rate limit or overload. */
  attempts?: number;
  drafts?: Drafts;
  grade?: Grade;
  /** Baseline samples only: how far the draft sits from each voice, so styled drafts can be compared with it. */
  gapVs?: Record<string, VoiceProfile>;
};

export type Stat = { mean: number; sd: number; n: number };

/** Names, in display order. Each is one number per successful sample. */
export const METRICS = [
  ["hardPass", "Passed every hard check (1 = yes)"],
  ["copiedRun", "Longest copied word run"],
  ["sentenceGap", "Sentence length gap vs examples (words)"],
  ["contractionGap", "Contraction gap (per 100 words)"],
  ["exclamationGap", "Exclamation gap (per 100 words)"],
  ["signOffConsistent", "Ask and follow-up end the same way (1 = yes)"],
  ["signOffMatch", "Ask ends like the examples (1 = yes)"],
  ["promptTokens", "Prompt tokens"],
  ["outputTokens", "Output tokens"],
  ["thinkingTokens", "Thinking tokens"],
  ["latencyMs", "Latency (ms)"],
] as const;
export type MetricName = (typeof METRICS)[number][0];

/** The p-th percentile (0 to 100) by linear interpolation. NaN for no values. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const v = [...values].sort((a, b) => a - b);
  const i = (p / 100) * (v.length - 1);
  const lo = Math.floor(i);
  return v[lo] + (v[Math.ceil(i)] - v[lo]) * (i - lo);
}

/** How long the model call took: the final call's own time, not any wait before a retry. */
const callLatency = (r: EvalRecord) => r.trace?.latencyMs ?? r.latencyMs;

export function stat(values: readonly number[]): Stat {
  const n = values.length;
  if (n === 0) return { mean: NaN, sd: NaN, n: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = n < 2 ? 0 : Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { mean, sd, n };
}

const bit = (b: boolean) => (b ? 1 : 0);

export function metricValues(records: readonly EvalRecord[]): Record<MetricName, number[]> {
  const out: Record<MetricName, number[]> = {
    hardPass: [], copiedRun: [], sentenceGap: [], contractionGap: [], exclamationGap: [], signOffConsistent: [], signOffMatch: [],
    promptTokens: [], outputTokens: [], thinkingTokens: [], latencyMs: [],
  };
  for (const r of records) {
    if (!r.ok || !r.grade) continue;
    const g = r.grade;
    out.hardPass.push(bit(g.hardPass));
    out.copiedRun.push(g.soft.copiedRun);
    if (g.soft.voiceGap) {
      out.sentenceGap.push(g.soft.voiceGap.avgSentenceWords);
      out.contractionGap.push(g.soft.voiceGap.contractionsPer100);
      out.exclamationGap.push(g.soft.voiceGap.exclamationsPer100);
    }
    out.signOffConsistent.push(bit(g.soft.signOffConsistent));
    if (g.soft.signOffMatchesExamples !== null) out.signOffMatch.push(bit(g.soft.signOffMatchesExamples));
    const t = r.trace;
    if (t?.promptTokens != null) out.promptTokens.push(t.promptTokens);
    if (t?.outputTokens != null) out.outputTokens.push(t.outputTokens);
    if (t?.thinkingTokens != null) out.thinkingTokens.push(t.thinkingTokens);
    out.latencyMs.push(callLatency(r));
  }
  return out;
}

export type ModeSummary = {
  mode: string;
  samples: number;
  errors: number;
  /** How many samples failed each hard check. */
  hardFailures: Record<string, number>;
  /** How many samples ended each way, by the trace's outcome. Samples without a trace are not counted. */
  outcomes: Record<string, number>;
  /** Samples that needed more than one call. */
  retried: number;
  /** Latency of successful calls only, so timeouts don't hide the typical case. NaN when there are none. */
  latency: { p50: number; p95: number; max: number };
  metrics: Record<MetricName, Stat>;
};

export function summarizeMode(mode: string, records: readonly EvalRecord[]): ModeSummary {
  const mine = records.filter((r) => r.mode === mode);
  const values = metricValues(mine);
  const hardFailures: Record<string, number> = {};
  for (const r of mine) {
    if (!r.grade) continue;
    for (const [check, problems] of Object.entries(r.grade.hard)) if (problems.length > 0) hardFailures[check] = (hardFailures[check] ?? 0) + 1;
  }
  const metrics = Object.fromEntries(METRICS.map(([m]) => [m, stat(values[m])])) as Record<MetricName, Stat>;
  const outcomes: Record<string, number> = {};
  for (const r of mine) if (r.trace) outcomes[r.trace.outcome] = (outcomes[r.trace.outcome] ?? 0) + 1;
  const okLatency = mine.filter((r) => r.trace?.outcome === "ok").map(callLatency);
  return {
    mode,
    samples: mine.filter((r) => r.ok).length,
    errors: mine.filter((r) => !r.ok).length,
    hardFailures,
    outcomes,
    retried: mine.filter((r) => (r.attempts ?? 1) > 1).length,
    latency: { p50: percentile(okLatency, 50), p95: percentile(okLatency, 95), max: okLatency.length ? Math.max(...okLatency) : NaN },
    metrics,
  };
}

export function modesIn(records: readonly EvalRecord[]): string[] {
  return [...new Set(records.map((r) => r.mode))];
}

export type Delta = { metric: MetricName; before: Stat; after: Stat; change: number; /** Bigger than twice the combined standard error. */ real: boolean };

/** Change in each metric from `before` to `after`. A change counts as real only if it exceeds twice the noise. */
export function compareModes(before: ModeSummary, after: ModeSummary): Delta[] {
  return METRICS.map(([metric]) => {
    const a = before.metrics[metric];
    const b = after.metrics[metric];
    const change = b.mean - a.mean;
    const sem = (s: Stat) => (s.n > 1 ? s.sd / Math.sqrt(s.n) : Infinity);
    const noise = Math.sqrt(sem(a) ** 2 + sem(b) ** 2);
    return { metric, before: a, after: b, change, real: Number.isFinite(change) && change !== 0 && Math.abs(change) > 2 * noise };
  });
}

const f = (x: number, digits = 2) => (Number.isNaN(x) ? "–" : x.toFixed(digits));

export function formatSummary(s: ModeSummary): string {
  const failed = Object.entries(s.hardFailures).map(([k, n]) => `${k} ${n}`).join(", ") || "none";
  const lines = [`${s.mode}: ${s.samples} samples${s.errors ? `, ${s.errors} errors` : ""}`, `  hard failures: ${failed}`];
  const outcomes = Object.entries(s.outcomes).map(([k, n]) => `${k} ${n}`).join(", ");
  if (outcomes) lines.push(`  calls: ${outcomes}${s.retried ? `; ${s.retried} retried` : ""}`);
  if (!Number.isNaN(s.latency.p50)) lines.push(`  latency of ok calls: p50 ${f(s.latency.p50, 0)} ms, p95 ${f(s.latency.p95, 0)} ms, max ${f(s.latency.max, 0)} ms`);
  for (const [m, label] of METRICS) {
    const st = s.metrics[m];
    if (st.n > 0) lines.push(`  ${label}: ${f(st.mean, m === "latencyMs" ? 0 : 2)} ± ${f(st.sd, m === "latencyMs" ? 0 : 2)} (n=${st.n})`);
  }
  return lines.join("\n");
}

export function formatDeltas(mode: string, deltas: readonly Delta[]): string {
  const lines = [`${mode}:`];
  for (const d of deltas) {
    if (d.before.n === 0 || d.after.n === 0) continue;
    const label = METRICS.find(([m]) => m === d.metric)![1];
    const digits = d.metric === "latencyMs" ? 0 : 2;
    lines.push(`  ${d.real ? "*" : " "} ${label}: ${f(d.before.mean, digits)} -> ${f(d.after.mean, digits)} (${d.change >= 0 ? "+" : ""}${f(d.change, digits)})`);
  }
  return lines.join("\n");
}

/** For one voice: the mean voice gaps of unstyled (baseline) drafts and of drafts styled with that voice. */
export function baselineVsVoice(records: readonly EvalRecord[], voiceId: string) {
  const baseline = records.filter((r) => r.mode === "baseline" && r.gapVs?.[voiceId]);
  const styled = records.filter((r) => r.mode === voiceId && r.grade?.soft.voiceGap);
  const pick = (key: keyof VoiceProfile) => ({
    baseline: stat(baseline.map((r) => r.gapVs![voiceId][key])),
    styled: stat(styled.map((r) => r.grade!.soft.voiceGap![key])),
  });
  return { sentenceWords: pick("avgSentenceWords"), contractionsPer100: pick("contractionsPer100"), exclamationsPer100: pick("exclamationsPer100") };
}

/** Prompt tokens a voice adds per case: the voice's mean minus the baseline's mean for the same case, averaged over cases. */
export function exampleCost(records: readonly EvalRecord[], voiceId: string): { tokens: number; cases: number } | null {
  const mean = (mode: string, caseId: string) => {
    const v = records.filter((r) => r.mode === mode && r.caseId === caseId && r.trace?.promptTokens != null).map((r) => r.trace!.promptTokens!);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const diffs = [...new Set(records.map((r) => r.caseId))].flatMap((c) => {
    const base = mean("baseline", c);
    const styled = mean(voiceId, c);
    return base !== null && styled !== null ? [styled - base] : [];
  });
  return diffs.length ? { tokens: diffs.reduce((a, b) => a + b, 0) / diffs.length, cases: diffs.length } : null;
}
