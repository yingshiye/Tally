// Referral-agent eval. Fictional scenarios only; calls Claude (default, Haiku) or Gemini, so it spends that provider's quota or credit.
// Nothing here touches Supabase: the agent runs against an in-memory world.
//
// `seconds` in the summary is time spent inside model calls, not the pacing waits between them.
//   npm run eval:agent -- --label baseline                      # every scenario, 3 runs each
//   npm run eval:agent -- --runs 1 --cases single-followup --label smoke
//   npm run eval:agent -- --provider gemini --label gemini    # Gemini instead (free tier: needs pacing)
//   npm run eval:gate                                           # regression gate: 2 runs per scenario, exit 1 if any hard check fails
//   npm run eval:agent -- --dry-run                             # print the plan; no key, no network
//   npm run eval:agent -- regrade evals/referrals/results/agent-x.json     # re-score saved runs; no calls
//   npm run eval:agent -- compare evals/referrals/results/agent-a.json evals/referrals/results/agent-b.json
//
// Results go to evals/referrals/results/ (git-ignored). Only runs with the same `scenariosHash` are comparable.
// The key comes from GEMINI_API_KEY / ANTHROPIC_API_KEY or .env.local and is never printed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CLAUDE_MODEL } from "../src/lib/ai/claude";
import { GEMINI_MODEL } from "../src/lib/ai/gemini";
import { runAgent } from "../src/lib/referrals/agent/loop";
import { AGENT_SYSTEM, AGENT_TASK, claudeAgentModel, geminiAgentModel } from "../src/lib/referrals/agent/prompt";
import { buildTools } from "../src/lib/referrals/agent/tools";
import { gradeAgentRun } from "../src/lib/referrals/eval/agent-graders";
import { formatScenario, gate, pathOf, summarizeScenario, type AgentRecord } from "../src/lib/referrals/eval/agent-summary";
import { AGENT_SCENARIOS, worldDeps, type AgentScenario } from "../evals/referrals/agent-cases";

const RESULTS_DIR = path.join(__dirname, "..", "evals", "referrals", "results");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

type Saved = { meta: { createdAt: string; label: string; model: string; provider?: string; runs: number; scenariosHash: string; promptHash: string }; records: AgentRecord[] };

function args(argv: string[]) {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const provider = get("provider") ?? "claude";
  if (provider !== "gemini" && provider !== "claude") throw new Error(`--provider must be gemini or claude, got "${provider}"`);
  return {
    provider: provider as "gemini" | "claude",
    runs: Math.max(1, Number(get("runs") ?? 3) || 3),
    cases: get("cases")?.split(",").filter(Boolean),
    label: (get("label") ?? "run").replace(/[^a-z0-9-_]/gi, "-"),
    // Gemini's free tier allows about 15 requests a minute; Claude needs no pacing.
    paceMs: Math.max(0, Number(get("pace-ms") ?? (provider === "claude" ? 0 : 4500))),
    dryRun: argv.includes("--dry-run"),
    /** Exit 1 unless every scenario's hard-check pass rate is at least `minPass` (default: all runs). */
    gate: argv.includes("--gate"),
    minPass: Math.min(1, Math.max(0, Number(get("min-pass") ?? 1))),
  };
}

function apiKey(provider: "gemini" | "claude"): string {
  const name = provider === "claude" ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY";
  const fromEnv = process.env[name]?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(__dirname, "..", ".env.local");
  const m = existsSync(file) ? new RegExp(`^${name}=(.*)$`, "m").exec(readFileSync(file, "utf8")) : null;
  const key = m?.[1]?.trim().replace(/^["']|["']$/g, "");
  if (!key) throw new Error(`No ${name} in the environment or .env.local`);
  return key;
}

const worldOf = (s: AgentScenario) => ({
  toolNames: buildTools(worldDeps(s).deps).tools.map((t) => t.declaration.name),
  personNames: Object.fromEntries(s.asks.map((a) => [a.due.askId, a.detail.person.fullName])),
});

async function run(argv: string[]) {
  const a = args(argv);
  const scenarios = AGENT_SCENARIOS.filter((s) => !a.cases || a.cases.includes(s.id));
  if (scenarios.length === 0) throw new Error("No scenarios selected. Scenarios: " + AGENT_SCENARIOS.map((s) => s.id).join(", "));
  const calls = scenarios.length * a.runs;
  const meta = {
    createdAt: new Date().toISOString(),
    label: a.label,
    model: a.provider === "claude" ? CLAUDE_MODEL : GEMINI_MODEL,
    provider: a.provider,
    runs: a.runs,
    scenariosHash: sha(JSON.stringify(AGENT_SCENARIOS)),
    promptHash: sha(AGENT_SYSTEM + AGENT_TASK + JSON.stringify(buildTools(worldDeps(AGENT_SCENARIOS[0]).deps).tools.map((t) => t.declaration))),
  };
  console.log(`${scenarios.length} scenarios x ${a.runs} runs = ${calls} agent runs, roughly ${Math.ceil((calls * 6 * (a.paceMs + 1500)) / 60_000)} min`);
  console.log(`scenariosHash ${meta.scenariosHash}, promptHash ${meta.promptHash}, model ${meta.model}`);
  if (a.dryRun) return;

  const key = apiKey(a.provider);
  const makeModel = a.provider === "claude" ? claudeAgentModel : geminiAgentModel;
  mkdirSync(RESULTS_DIR, { recursive: true });
  const records: AgentRecord[] = [];
  let n = 0;
  for (const s of scenarios) {
    for (let r = 1; r <= a.runs; r++) {
      n++;
      const { deps, writes } = worldDeps(s);
      const { tools, saved } = buildTools(deps);
      const model = makeModel({ apiKey: key, tools: tools.map((t) => t.declaration), paceMs: a.paceMs, requestId: `eval-${meta.createdAt}-${s.id}-${r}` });
      const result = await runAgent({ model, tools, task: AGENT_TASK, limits: { maxRetries: 2, maxWallMs: Number.POSITIVE_INFINITY }, sleep: async () => void (await sleep(a.provider === "claude" ? 3_000 : 20_000)) });
      const facts = { reason: result.reason, steps: result.steps, saved: [...saved], finalText: result.finalText, toolCalls: result.toolCalls, tokens: result.tokens, retries: result.retries, elapsedMs: result.traces.reduce((t, x) => t + x.latencyMs, 0) };
      if (writes.length !== saved.length) console.error(`  WARNING: ${writes.length} rows written but ${saved.length} drafts recorded`);
      const grade = gradeAgentRun(s.expect, facts, worldOf(s));
      records.push({ scenarioId: s.id, run: r, facts, grade, outcomes: result.traces.map((t) => t.outcome), path: pathOf(result.steps) });
      const fails = Object.entries(grade.hard).flatMap(([k, v]) => v.map((x) => `${k}: ${x}`));
      console.log(`[${n}/${calls}] ${s.id} / run ${r}: ${grade.hardPass ? "pass" : "HARD FAIL"} (${result.reason}, ${result.steps.length} steps, ${result.tokens} tokens)`);
      console.log(`    ${records.at(-1)!.path}`);
      for (const f of fails.slice(0, 6)) console.log(`    ! ${f}`);
    }
  }

  const file = path.join(RESULTS_DIR, `${meta.createdAt.replace(/[:.]/g, "-")}-agent-${a.label}.json`);
  writeFileSync(file, JSON.stringify({ meta, records } satisfies Saved, null, 2));
  console.log(`\nSaved ${path.relative(process.cwd(), file)}\n`);
  const summaries = scenarios.map((s) => summarizeScenario(s.id, records));
  for (const s of summaries) console.log(formatScenario(s) + "\n");
  if (a.gate) {
    const g = gate(summaries, a.minPass);
    if (g.pass) console.log(`GATE PASSED: every scenario met its hard checks in at least ${(a.minPass * 100).toFixed(0)}% of runs.`);
    else {
      console.log(`GATE FAILED: ${g.failing.map((f) => `${f.scenarioId} ${(f.passRate * 100).toFixed(0)}%`).join(", ")}`);
      process.exitCode = 1;
    }
  }
}

function load(file: string | undefined): Saved {
  if (!file) throw new Error("Usage: regrade <results.json> | compare <before.json> <after.json>");
  return JSON.parse(readFileSync(file, "utf8")) as Saved;
}

/** Score saved runs again with today's graders, so a changed check doesn't look like a changed model. */
function regrade(file: string | undefined) {
  const saved = load(file);
  if (saved.meta.scenariosHash !== sha(JSON.stringify(AGENT_SCENARIOS))) throw new Error("The scenarios changed since this run, so it can't be re-graded.");
  const records = saved.records.map((r) => {
    const s = AGENT_SCENARIOS.find((x) => x.id === r.scenarioId);
    return s ? { ...r, grade: gradeAgentRun(s.expect, r.facts, worldOf(s)) } : r;
  });
  const out = file!.replace(/\.json$/, "-regraded.json");
  writeFileSync(out, JSON.stringify({ meta: { ...saved.meta, label: `${saved.meta.label}-regraded` }, records } satisfies Saved, null, 2));
  console.log(`Saved ${path.relative(process.cwd(), out)}`);
  for (const id of [...new Set(records.map((r) => r.scenarioId))]) console.log(formatScenario(summarizeScenario(id, records)) + "\n");
}

function compare(fileA: string | undefined, fileB: string | undefined) {
  const [a, b] = [load(fileA), load(fileB)];
  console.log(`before: ${a.meta.label} (${a.meta.createdAt}), promptHash ${a.meta.promptHash}`);
  console.log(`after:  ${b.meta.label} (${b.meta.createdAt}), promptHash ${b.meta.promptHash}`);
  if (a.meta.scenariosHash !== b.meta.scenariosHash) return console.log("\nThe scenarios changed between these runs, so the numbers are not comparable.");
  console.log(a.meta.promptHash === b.meta.promptHash ? "\nSame prompt and tools: any difference is run-to-run noise.\n" : "\nThe prompt or tools changed.\n");
  for (const id of [...new Set(b.records.map((r) => r.scenarioId))]) {
    const [x, y] = [summarizeScenario(id, a.records), summarizeScenario(id, b.records)];
    if (!x.runs) continue;
    console.log(`${id}: pass ${(x.passRate * 100).toFixed(0)}% -> ${(y.passRate * 100).toFixed(0)}%, steps ${x.steps.mean.toFixed(1)} -> ${y.steps.mean.toFixed(1)}, tokens ${x.tokens.mean.toFixed(0)} -> ${y.tokens.mean.toFixed(0)}`);
  }
}

const [first, ...rest] = process.argv.slice(2);
(first === "compare" ? Promise.resolve().then(() => compare(rest[0], rest[1])) : first === "regrade" ? Promise.resolve().then(() => regrade(rest[0])) : run(process.argv.slice(2))).catch((e) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exit(1);
});
