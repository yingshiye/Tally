// Referral-drafting eval. Fictional cases only; calls Gemini, so it spends the same free-tier quota as the app.
//
//   npm run eval:referrals -- --label baseline                  # all cases, baseline + both voices, 3 runs each
//   npm run eval:referrals -- --runs 1 --cases alumni-data --voices dry --label smoke
//   npm run eval:referrals -- --dry-run                         # print the plan; no key, no network
//   npm run eval:referrals -- regrade evals/referrals/results/a.json   # re-score saved drafts with the current checks; no calls
//   npm run eval:referrals -- compare evals/referrals/results/a.json evals/referrals/results/b.json
//
// Results are saved to evals/referrals/results/ (git-ignored). Only runs with the same `casesHash` are comparable.
// The key comes from GEMINI_API_KEY or .env.local and is never printed. Nothing here touches Supabase.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GEMINI_MODEL, GeminiError, generateJsonTraced } from "../src/lib/ai/gemini";
import type { AiTrace } from "../src/lib/ai/trace";
import { buildDraftPrompt, DRAFT_RESPONSE_SCHEMA, validateDrafts } from "../src/lib/referrals/ai";
import { gradeDrafts, voiceGap } from "../src/lib/referrals/eval/graders";
import { baselineVsVoice, compareModes, exampleCost, formatDeltas, formatSummary, modesIn, summarizeMode, type EvalRecord } from "../src/lib/referrals/eval/summary";
import { CASES, VOICES } from "../evals/referrals/cases";

const RESULTS_DIR = path.join(__dirname, "..", "evals", "referrals", "results");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

type Saved = {
  meta: { createdAt: string; label: string; model: string; runs: number; casesHash: string; promptHash: string };
  records: EvalRecord[];
};

function args(argv: string[]) {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    runs: Math.max(1, Number(get("runs") ?? 3) || 3),
    cases: get("cases")?.split(",").filter(Boolean),
    voices: get("voices")?.split(",").filter(Boolean),
    label: (get("label") ?? "run").replace(/[^a-z0-9-_]/gi, "-"),
    delayMs: Math.max(0, Number(get("delay-ms") ?? 4500)),
    dryRun: argv.includes("--dry-run"),
  };
}

function apiKey(): string {
  const fromEnv = process.env.GEMINI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(__dirname, "..", ".env.local");
  const m = existsSync(file) ? /^GEMINI_API_KEY=(.*)$/m.exec(readFileSync(file, "utf8")) : null;
  const key = m?.[1]?.trim().replace(/^["']|["']$/g, "");
  if (!key) throw new Error("No GEMINI_API_KEY in the environment or .env.local");
  return key;
}

async function generateWithRetry(key: string, prompt: string): Promise<{ data: unknown; trace: AiTrace; attempts: number }> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await generateJsonTraced({ apiKey: key, prompt, schema: DRAFT_RESPONSE_SCHEMA, feature: "eval_referral_draft" });
      return { ...r, attempts: attempt + 1 };
    } catch (e) {
      // Rate limited or briefly unavailable: wait and try again, twice at most.
      const retryable = e instanceof GeminiError && (e.status === 429 || e.status === 503);
      if (!retryable || attempt >= 2) throw Object.assign(e as Error, { attempts: attempt + 1 });
      console.error(`  ${e.status}, waiting 30s before retrying…`);
      await sleep(30_000);
    }
  }
}

async function run(argv: string[]) {
  const a = args(argv);
  const cases = CASES.filter((c) => !a.cases || a.cases.includes(c.id));
  const modes = [
    ...(!a.voices || a.voices.includes("baseline") || a.voices.includes("none") ? [{ id: "baseline", examples: [] as (typeof VOICES)[number]["examples"] }] : []),
    ...VOICES.filter((v) => !a.voices || a.voices.includes(v.id)).map((v) => ({ id: v.id, examples: v.examples })),
  ];
  if (cases.length === 0 || modes.length === 0) throw new Error("No cases or modes selected. Cases: " + CASES.map((c) => c.id).join(", ") + "; voices: baseline, " + VOICES.map((v) => v.id).join(", "));

  const calls = cases.length * modes.length * a.runs;
  const prompts = cases.flatMap((c) => modes.map((m) => buildDraftPrompt({ ...c.input, examples: m.examples })));
  const meta = {
    createdAt: new Date().toISOString(),
    label: a.label,
    model: GEMINI_MODEL,
    runs: a.runs,
    casesHash: sha(JSON.stringify({ CASES, VOICES })),
    promptHash: sha(prompts.join("\n---\n")),
  };
  console.log(`${cases.length} cases x ${modes.length} modes (${modes.map((m) => m.id).join(", ")}) x ${a.runs} runs = ${calls} calls, about ${Math.ceil((calls * (a.delayMs + 2500)) / 60_000)} min`);
  console.log(`casesHash ${meta.casesHash}, promptHash ${meta.promptHash}, model ${meta.model}`);
  if (a.dryRun) return;

  const key = apiKey();
  mkdirSync(RESULTS_DIR, { recursive: true });
  const records: EvalRecord[] = [];
  let n = 0;
  for (const c of cases) {
    for (const m of modes) {
      for (let r = 1; r <= a.runs; r++) {
        n++;
        const started = Date.now();
        let rec: EvalRecord;
        try {
          const input = { ...c.input, examples: m.examples };
          const { data: raw, trace, attempts } = await generateWithRetry(key, buildDraftPrompt(input));
          const latencyMs = Date.now() - started;
          const checked = validateDrafts(raw, input);
          rec = checked.ok
            ? { caseId: c.id, mode: m.id, run: r, ok: true, latencyMs, trace, attempts, drafts: checked.drafts, grade: gradeDrafts(c.input, checked.drafts, m.examples), ...(m.id === "baseline" ? { gapVs: Object.fromEntries(VOICES.map((v) => [v.id, voiceGap(Object.values(checked.drafts), v.examples)])) } : {}) }
            : { caseId: c.id, mode: m.id, run: r, ok: false, latencyMs, trace, attempts, error: checked.error };
        } catch (e) {
          const trace = e instanceof GeminiError ? (e.trace ?? undefined) : undefined;
          const attempts = (e as { attempts?: number }).attempts;
          rec = { caseId: c.id, mode: m.id, run: r, ok: false, latencyMs: Date.now() - started, trace, attempts, error: trace ? trace.outcome : e instanceof GeminiError ? `Gemini ${e.status}` : "request failed" };
        }
        records.push(rec);
        console.log(`[${n}/${calls}] ${c.id} / ${m.id} / run ${r}: ${rec.ok ? (rec.grade!.hardPass ? "pass" : "HARD FAIL") : `error (${rec.error})`}`);
        if (n < calls) await sleep(a.delayMs);
      }
    }
  }

  const file = path.join(RESULTS_DIR, `${meta.createdAt.replace(/[:.]/g, "-")}-${a.label}.json`);
  writeFileSync(file, JSON.stringify({ meta, records } satisfies Saved, null, 2));
  console.log(`\nSaved ${path.relative(process.cwd(), file)}\n`);
  for (const mode of modesIn(records)) console.log(formatSummary(summarizeMode(mode, records)) + "\n");
  if (modes.some((m) => m.id === "baseline")) {
    for (const v of VOICES.filter((v) => modes.some((m) => m.id === v.id))) {
      const cost = exampleCost(records, v.id);
      if (cost) console.log(`Prompt tokens the "${v.id}" examples add per case: ${cost.tokens >= 0 ? "+" : ""}${cost.tokens.toFixed(0)} (over ${cost.cases} cases)`);
    }
    for (const v of VOICES.filter((v) => modes.some((m) => m.id === v.id))) {
      const g = baselineVsVoice(records, v.id);
      const row = (label: string, x: { baseline: { mean: number }; styled: { mean: number } }) => `${label} ${x.baseline.mean.toFixed(2)} -> ${x.styled.mean.toFixed(2)}`;
      console.log(`Distance from the "${v.id}" voice, unstyled -> styled (smaller is closer): ${row("sentence words", g.sentenceWords)}; ${row("contractions/100w", g.contractionsPer100)}; ${row("exclamations/100w", g.exclamationsPer100)}`);
    }
    console.log("");
  }
  const bad = records.filter((r) => r.ok && !r.grade!.hardPass);
  for (const r of bad.slice(0, 10)) {
    const problems = Object.entries(r.grade!.hard).flatMap(([k, v]) => v.map((x) => `${k}: ${x}`));
    console.log(`HARD FAIL ${r.caseId}/${r.mode}/run ${r.run}: ${problems.join("; ")}`);
  }
}

function compare(fileA: string | undefined, fileB: string | undefined) {
  if (!fileA || !fileB) throw new Error("Usage: compare <before.json> <after.json>");
  const [a, b] = [fileA, fileB].map((f) => JSON.parse(readFileSync(f, "utf8")) as Saved);
  console.log(`before: ${a.meta.label} (${a.meta.createdAt}), promptHash ${a.meta.promptHash}`);
  console.log(`after:  ${b.meta.label} (${b.meta.createdAt}), promptHash ${b.meta.promptHash}`);
  if (a.meta.casesHash !== b.meta.casesHash) {
    console.log("\nThe cases or voices changed between these runs, so the numbers are not comparable.");
    return;
  }
  console.log(a.meta.promptHash === b.meta.promptHash ? "\nSame prompt: any difference is run-to-run noise.\n" : "\nThe prompt changed. A * marks a change bigger than twice the noise.\n");
  for (const mode of modesIn(b.records).filter((m) => modesIn(a.records).includes(m))) {
    console.log(formatDeltas(mode, compareModes(summarizeMode(mode, a.records), summarizeMode(mode, b.records))) + "\n");
  }
}

/** Score saved drafts again with today's checks, so a changed check doesn't look like a changed model. */
function regrade(file: string | undefined) {
  if (!file) throw new Error("Usage: regrade <results.json>");
  const saved = JSON.parse(readFileSync(file, "utf8")) as Saved;
  if (saved.meta.casesHash !== sha(JSON.stringify({ CASES, VOICES }))) throw new Error("The cases or voices changed since this run, so it can't be re-graded.");
  const records = saved.records.map((r) => {
    const c = CASES.find((x) => x.id === r.caseId);
    if (!r.ok || !r.drafts || !c) return r;
    const examples = VOICES.find((v) => v.id === r.mode)?.examples ?? [];
    const gapVs = r.mode === "baseline" ? { gapVs: Object.fromEntries(VOICES.map((v) => [v.id, voiceGap(Object.values(r.drafts!), v.examples)])) } : {};
    return { ...r, grade: gradeDrafts(c.input, r.drafts, examples), ...gapVs };
  });
  const meta = { ...saved.meta, label: `${saved.meta.label}-regraded` };
  const out = file.replace(/\.json$/, "-regraded.json");
  writeFileSync(out, JSON.stringify({ meta, records } satisfies Saved, null, 2));
  console.log(`Saved ${path.relative(process.cwd(), out)}`);
  for (const mode of modesIn(records)) console.log(formatSummary(summarizeMode(mode, records)) + "\n");
}

const [first, ...rest] = process.argv.slice(2);
(first === "compare"
  ? Promise.resolve().then(() => compare(rest[0], rest[1]))
  : first === "regrade"
    ? Promise.resolve().then(() => regrade(rest[0]))
    : run(process.argv.slice(2))
).catch((e) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exit(1);
});
