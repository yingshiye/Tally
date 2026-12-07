// BM25: the standard keyword-ranking formula. A document scores for each query term it contains, more when the term
// is rare across the library and less when the document is long. Documents with no query term keep library order,
// after every document that scored, so a ranking is always complete and always repeatable.
import { terms } from "./text";
import type { Doc, Ranker } from "./types";

export const K1 = 1.5;
export const B = 0.75;

export function bm25Scores(query: string, docs: readonly Doc[], k1 = K1, b = B): number[] {
  const tokens = docs.map((d) => terms(d.text));
  const avgLen = tokens.reduce((n, t) => n + t.length, 0) / Math.max(1, tokens.length);
  const docFreq = new Map<string, number>();
  for (const t of tokens) for (const w of new Set(t)) docFreq.set(w, (docFreq.get(w) ?? 0) + 1);
  const q = [...new Set(terms(query))];
  return tokens.map((t) => {
    const counts = new Map<string, number>();
    for (const w of t) counts.set(w, (counts.get(w) ?? 0) + 1);
    let score = 0;
    for (const w of q) {
      const f = counts.get(w);
      if (!f) continue;
      const n = docFreq.get(w) ?? 0;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * t.length) / (avgLen || 1)));
    }
    return score;
  });
}

export const bm25Ranker: Ranker = async (query, docs) => {
  const scores = bm25Scores(query, docs);
  return docs
    .map((d, i) => ({ id: d.id, score: scores[i], i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.id);
};

/** The floor: the first documents in library order, which is what dumping the top of a resume gives. */
export const topOfLibraryRanker: Ranker = async (_query, docs) => docs.map((d) => d.id);
