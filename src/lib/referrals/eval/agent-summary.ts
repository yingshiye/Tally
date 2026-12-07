// Summaries of agent eval runs: pass rates, where the hard checks failed, and what a run costs. Pure.
import type { StopReason } from "../agent/loop";
import type { AiTrace } from "@/lib/ai/trace";
import type { AgentGrade, RunFacts } from "./agent-graders";
import { percentile, stat, type Stat } from "./summary";

export type AgentRecord = {
  scenarioId: string;
  run: number;
  facts: RunFacts;
  grade: AgentGrade;
  /** Outcome of every model call in the run. */
  outcomes: AiTrace["outcome"][];
  /** The tool names in order, e.g. "list_due_asks > get_ask+get_job_description". Easy to read in the saved file. */
  path: string;
};

export type ScenarioSummary = {
  scenarioId: string;
  runs: number;
  passRate: number;
  hardFailures: Record<string, number>;
  stops: Partial<Record<StopReason, number>>;
  outcomes: Record<string, number>;
  steps: Stat;
  toolCalls: Stat;
  tokens: Stat;
  redundantCalls: Stat;
  toolErrors: Stat;
  searchCalls: Stat;
  resumeMatch: Stat;
  seconds: { p50: number; p95: number };
};

export function pathOf(steps: RunFacts["steps"]): string {
  return steps.map((s) => (s.calls.length ? s.calls.map((c) => c.name).join("+") : "answer")).join(" > ");
}

export function summarizeScenario(scenarioId: string, records: readonly AgentRecord[]): ScenarioSummary {
  const rs = records.filter((r) => r.scenarioId === scenarioId);
  const tally = <T extends string>(xs: readonly T[]) => xs.reduce<Partial<Record<T, number>>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
  const hardFailures: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.grade.hard)) if (v.length) hardFailures[k] = (hardFailures[k] ?? 0) + 1;
  const resume = rs.map((r) => r.grade.soft.resumeMatch).filter((x): x is number => x !== null);
  return {
    scenarioId,
    runs: rs.length,
    passRate: rs.length ? rs.filter((r) => r.grade.hardPass).length / rs.length : NaN,
    hardFailures,
    stops: tally(rs.map((r) => r.facts.reason)),
    outcomes: tally(rs.flatMap((r) => r.outcomes)),
    steps: stat(rs.map((r) => r.grade.soft.steps)),
    toolCalls: stat(rs.map((r) => r.grade.soft.toolCalls)),
    tokens: stat(rs.map((r) => r.facts.tokens)),
    redundantCalls: stat(rs.map((r) => r.grade.soft.redundantCalls)),
    toolErrors: stat(rs.map((r) => r.grade.soft.toolErrors)),
    searchCalls: stat(rs.map((r) => r.grade.soft.searchCalls ?? 0)),
    resumeMatch: stat(resume),
    seconds: { p50: percentile(rs.map((r) => r.facts.elapsedMs / 1000), 50), p95: percentile(rs.map((r) => r.facts.elapsedMs / 1000), 95) },
  };
}

const f = (s: Stat, d = 1) => (s.n === 0 ? "-" : `${s.mean.toFixed(d)}±${s.sd.toFixed(d)}`);
const tallyText = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ") || "none";

export function formatScenario(s: ScenarioSummary): string {
  return [
    `${s.scenarioId}: ${s.runs} runs, hard-check pass ${(s.passRate * 100).toFixed(0)}%`,
    `  stops: ${tallyText(s.stops)}; model calls: ${tallyText(s.outcomes)}`,
    `  steps ${f(s.steps)}, tool calls ${f(s.toolCalls)}, tool errors ${f(s.toolErrors)}, redundant ${f(s.redundantCalls)}, tokens ${f(s.tokens, 0)}, seconds p50 ${s.seconds.p50.toFixed(1)} p95 ${s.seconds.p95.toFixed(1)}`,
    ...(s.searchCalls.mean > 0 ? [`  searches per run: ${f(s.searchCalls)}`] : []),
    ...(s.resumeMatch.n ? [`  right resume chosen: ${(s.resumeMatch.mean * 100).toFixed(0)}%`] : []),
    ...(Object.keys(s.hardFailures).length ? [`  hard failures: ${tallyText(s.hardFailures)}`] : []),
  ].join("\n");
}

export type GateResult = { pass: boolean; failing: { scenarioId: string; passRate: number; hardFailures: Record<string, number> }[] };

/**
 * The regression gate: every scenario must pass its hard checks in at least `minPass` of its runs. An empty set of
 * scenarios fails, so a typo in --cases can't look like a pass.
 */
export function gate(summaries: readonly ScenarioSummary[], minPass: number): GateResult {
  const failing = summaries
    .filter((s) => !(s.runs > 0 && s.passRate >= minPass))
    .map((s) => ({ scenarioId: s.scenarioId, passRate: s.passRate, hardFailures: s.hardFailures }));
  return { pass: summaries.length > 0 && failing.length === 0, failing };
}
