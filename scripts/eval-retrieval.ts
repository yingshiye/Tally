// Retrieval eval: how well does each ranker put the right bullets at the top for a job description? Fictional data only.
// Offline by default (no keys, no network, no database). With --embeddings it also sends the fictional bullets and job
// descriptions to Gemini's embedding model (GEMINI_API_KEY or .env.local) and adds the embedding and hybrid rankers.
//   npm run eval:retrieval                    # every ranker, top 5
//   npm run eval:retrieval -- --k 3 --label bm25-v1
//   npm run eval:retrieval -- --embeddings --label embeddings-v1
// With --label the run is saved to evals/referrals/results/ (git-ignored). Compare runs only when `libraryHash`
// and `casesHash` match.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { embedTexts, EMBEDDING_MODEL } from "../src/lib/ai/embed";
import { bm25Ranker, topOfLibraryRanker } from "../src/lib/referrals/retrieval/bm25";
import { embeddingRanker, hybridRanker } from "../src/lib/referrals/retrieval/embedding";
import { evaluate, summarize, type CaseScore } from "../src/lib/referrals/retrieval/metrics";
import type { Ranker } from "../src/lib/referrals/retrieval/types";
import { CASES, LIBRARY } from "../evals/referrals/retrieval-cases";

const RESULTS_DIR = path.join(__dirname, "..", "evals", "referrals", "results");
const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 12);
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const pct = (x: number) => `${Math.round(x * 100)}%`;

function geminiKey(): string {
  const fromEnv = process.env.GEMINI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(__dirname, "..", ".env.local");
  const m = existsSync(file) ? /^GEMINI_API_KEY=(.*)$/m.exec(readFileSync(file, "utf8")) : null;
  const key = m?.[1]?.trim().replace(/^["']|["']$/g, "");
  if (!key) throw new Error("No GEMINI_API_KEY in the environment or .env.local");
  return key;
}

function rankers(withEmbeddings: boolean): { name: string; rank: Ranker }[] {
  const base = [
    { name: "top of library (floor)", rank: topOfLibraryRanker },
    { name: "bm25 keywords", rank: bm25Ranker },
  ];
  if (!withEmbeddings) return base;
  const apiKey = geminiKey();
  const embedding = embeddingRanker((texts, role) => embedTexts({ apiKey, texts, role, feature: "eval_retrieval" }));
  return [...base, { name: `embeddings (${EMBEDDING_MODEL})`, rank: embedding }, { name: "hybrid bm25 + embeddings", rank: hybridRanker([bm25Ranker, embedding]) }];
}

async function main() {
  const RANKERS = rankers(process.argv.includes("--embeddings"));
  const k = Math.max(1, Number(arg("k") ?? 5) || 5);
  const label = (arg("label") ?? "").replace(/[^a-z0-9-_]/gi, "-");
  const meta = { createdAt: new Date().toISOString(), k, libraryHash: sha(LIBRARY), casesHash: sha(CASES), docs: LIBRARY.length, cases: CASES.length };
  console.log(`${CASES.length} job descriptions, ${LIBRARY.length} bullets, top ${k}. libraryHash ${meta.libraryHash}, casesHash ${meta.casesHash}\n`);

  const results: Record<string, CaseScore[]> = {};
  for (const r of RANKERS) results[r.name] = await evaluate(r.rank, LIBRARY, CASES, k);

  const header = ["ranker", "recall", "precision", "hit", "MRR", "recall (exact)", "recall (paraphrase)"];
  const rows = RANKERS.map((r) => {
    const s = results[r.name];
    const all = summarize(s);
    return [
      r.name,
      pct(all.recall),
      pct(all.precision),
      pct(all.hit),
      all.mrr.toFixed(2),
      pct(summarize(s.filter((x) => x.kind === "exact")).recall),
      pct(summarize(s.filter((x) => x.kind === "paraphrase")).recall),
    ];
  });
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join("  ");
  console.log(line(header));
  for (const r of rows) console.log(line(r));

  console.log(`\nRank of each right bullet (1 = best; "-" = not in the top ${k}):`);
  for (const c of CASES) {
    const cells = RANKERS.map((r) => {
      const sc = results[r.name].find((x) => x.caseId === c.id)!;
      return `${r.name.split(" ")[0]}: ${sc.ranks.map((n) => (n > 0 && n <= k ? String(n) : "-")).join(" ")}`;
    });
    console.log(`  ${c.id.padEnd(18)} [${c.kind.padEnd(10)}] ${cells.join("   ")}`);
  }

  if (label) {
    mkdirSync(RESULTS_DIR, { recursive: true });
    const file = path.join(RESULTS_DIR, `${meta.createdAt.replace(/[:.]/g, "-")}-retrieval-${label}.json`);
    writeFileSync(file, JSON.stringify({ meta: { ...meta, label }, results }, null, 2));
    console.log(`\nSaved ${path.relative(process.cwd(), file)}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
