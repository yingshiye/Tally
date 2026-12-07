// Rankers built on embeddings, plus a way to combine rankers. Pure except for the injected `embed` function, so
// they are testable without a network. The eval script passes the real Gemini client; tests pass a fake.
import type { Doc, Ranker } from "./types";

export type Embed = (texts: readonly string[], role: "document" | "query") => Promise<number[][]>;

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** Closest documents first. Ties keep library order, so a result never depends on sort stability. */
export function rankByVectors(query: readonly number[], docs: readonly Doc[], vectors: readonly (readonly number[])[]): string[] {
  return docs
    .map((d, i) => ({ id: d.id, i, score: cosine(query, vectors[i]) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.id);
}

/** Ranks by meaning. Document vectors are computed once per distinct library and reused for every query. */
export function embeddingRanker(embed: Embed): Ranker {
  const cache = new Map<string, Promise<number[][]>>();
  return async (query, docs) => {
    const key = docs.map((d) => `${d.id}\u0000${d.text}`).join("\u0001");
    if (!cache.has(key)) cache.set(key, embed(docs.map((d) => d.text), "document"));
    const [vectors, [q]] = await Promise.all([cache.get(key)!, embed([query], "query")]);
    return rankByVectors(q, docs, vectors);
  };
}

/**
 * Reciprocal rank fusion: each ranker votes 1/(60 + rank) for a document; the sums decide. It needs no score scaling,
 * so keyword scores and cosine similarities can be combined as they are.
 */
export function hybridRanker(rankers: readonly Ranker[], k = 60): Ranker {
  return async (query, docs) => {
    const lists = await Promise.all(rankers.map((r) => r(query, docs)));
    const score = new Map<string, number>();
    for (const list of lists) list.forEach((id, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (k + rank + 1)));
    const order = new Map(docs.map((d, i) => [d.id, i]));
    return [...score.entries()].sort((a, b) => b[1] - a[1] || (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0)).map(([id]) => id);
  };
}
