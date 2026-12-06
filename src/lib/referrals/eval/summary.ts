// Turns a list of graded eval samples into per-mode numbers, and compares two runs while telling real
// differences from run-to-run noise. Pure; the runner script only adds the network and the files.
import type { Drafts } from "../ai";
import type { Grade, VoiceProfile } from "./graders";

export type EvalRecord = {
  caseId: string;
  /** "baseline" (no examples) or a voice id. */
  mode: string;
  run: number;
  ok: boolean;
  error?: string;
  latencyMs: number;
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
  ["latencyMs", "Latency (ms)"],
] as const;
export type MetricName = (typeof METRICS)[number][0];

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
    hardPass: [], copiedRun: [], sentenceGap: [], contractionGap: [], exclamationGap: [], signOffConsistent: [], signOffMatch: [], latencyMs: [],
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
    out.latencyMs.push(r.latencyMs);
  }
  return out;
}

export type ModeSummary = {
  mode: string;
  samples: number;
  errors: number;
  /** How many samples failed each hard check. */
  hardFailures: Record<string, number>;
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
  return { mode, samples: mine.filter((r) => r.ok).length, errors: mine.filter((r) => !r.ok).length, hardFailures, metrics };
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
