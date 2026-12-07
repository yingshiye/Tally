// How good is a ranking? Each metric compares the ranked ids with the ids a person marked as relevant.
import type { Doc, Ranker } from "./types";

export type RetrievalCase = {
  id: string;
  /** What makes it hard: "exact" shares words with the right bullets, "paraphrase" says the same thing in other words. */
  kind: "exact" | "paraphrase";
  label: string;
  query: string;
  /** Bullets a careful person would put in a referral message for this role. Never empty. */
  relevant: readonly string[];
};

export type CaseScore = {
  caseId: string;
  kind: RetrievalCase["kind"];
  /** Share of the relevant bullets found in the top k. */
  recall: number;
  /** Share of the top k that are relevant. */
  precision: number;
  /** 1 if any relevant bullet is in the top k. */
  hit: number;
  /** 1 / rank of the first relevant bullet (0 when none is ranked). */
  rr: number;
  /** 1-based rank of each relevant bullet, in the order given. */
  ranks: number[];
};

export function scoreRanking(ranked: readonly string[], relevant: readonly string[], k: number): Omit<CaseScore, "caseId" | "kind"> {
  const rel = new Set(relevant);
  const top = ranked.slice(0, k);
  const found = top.filter((id) => rel.has(id)).length;
  const firstRank = ranked.findIndex((id) => rel.has(id)) + 1;
  return {
    recall: rel.size === 0 ? 0 : found / rel.size,
    precision: top.length === 0 ? 0 : found / top.length,
    hit: found > 0 ? 1 : 0,
    rr: firstRank > 0 ? 1 / firstRank : 0,
    ranks: relevant.map((id) => ranked.indexOf(id) + 1),
  };
}

export const mean = (xs: readonly number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

export type RankerSummary = { recall: number; precision: number; hit: number; mrr: number };

export function summarize(scores: readonly CaseScore[]): RankerSummary {
  return { recall: mean(scores.map((s) => s.recall)), precision: mean(scores.map((s) => s.precision)), hit: mean(scores.map((s) => s.hit)), mrr: mean(scores.map((s) => s.rr)) };
}

export async function evaluate(ranker: Ranker, docs: readonly Doc[], cases: readonly RetrievalCase[], k: number): Promise<CaseScore[]> {
  const out: CaseScore[] = [];
  for (const c of cases) out.push({ caseId: c.id, kind: c.kind, ...scoreRanking(await ranker(c.query, docs), c.relevant, k) });
  return out;
}
