import assert from "node:assert/strict";
import test from "node:test";
import type { ToolTurn } from "@/lib/ai/gemini";
import type { AiTrace } from "@/lib/ai/trace";
import type { Model } from "../agent/loop";
import type { AgentDeps } from "../agent/tools";
import { AGENT_LIMITS, handleAgent, MAX_AGENT_BODY_BYTES, runReferralAgent, type AgentHandlerDeps, type AgentRunView } from "./agent-handler";

const USER = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-07T18:00:00Z");
const VIEW: AgentRunView = { reason: "done", summary: "ok", drafts: [], steps: [{ index: 1, calls: [{ name: "list_due_asks", outcome: "ok" }] }], toolCalls: 1, tokens: 100, elapsedMs: 10 };

function deps(over: Partial<AgentHandlerDeps> & { runs?: [number, number] } = {}) {
  const ran: { userId: string; useStyle: boolean; useSearch: boolean }[] = [];
  const d: AgentHandlerDeps = {
    apiKey: "k",
    getUserId: async () => USER,
    now: () => NOW,
    countRunsSince: async (_u, since) => (over.runs ?? [0, 0])[Date.parse(since) === NOW.getTime() - 60_000 ? 0 : 1],
    run: async (userId, opts) => {
      ran.push({ userId, ...opts });
      return VIEW;
    },
    ...over,
  };
  return { d, ran };
}
const post = (body?: unknown, headers: Record<string, string> = {}) =>
  new Request("https://example.test/api/referrals/agent", {
    method: "POST",
    headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const code = async (r: Response) => ((await r.json()) as { error: string }).error;

test("signed-out users get 401 and nothing runs", async () => {
  const { d, ran } = deps({ getUserId: async () => null });
  const r = await handleAgent(post(), d);
  assert.equal(r.status, 401);
  assert.equal(ran.length, 0);
});

test("a missing API key is a 503, not a crash", async () => {
  const r = await handleAgent(post(), deps({ apiKey: undefined }).d);
  assert.equal(r.status, 503);
  assert.equal(await code(r), "not_configured");
});

test("an empty body runs with defaults (style and search off)", async () => {
  const { d, ran } = deps();
  const r = await handleAgent(post(), d);
  assert.equal(r.status, 200);
  assert.deepEqual(ran, [{ userId: USER, useStyle: false, useSearch: false }]);
  assert.equal(((await r.json()) as AgentRunView).reason, "done");
});

test("useStyle passes through only when true; bad bodies are refused", async () => {
  const on = deps();
  await handleAgent(post({ useStyle: true }), on.d);
  assert.equal(on.ran[0].useStyle, true);
  assert.equal((await handleAgent(post({ useStyle: "yes" }), deps().d)).status, 400);
  const search = deps();
  await handleAgent(post({ useSearch: true }), search.d);
  assert.equal(search.ran[0].useSearch, true);
  assert.equal((await handleAgent(post({ useSearch: "yes" }), deps().d)).status, 400);
  assert.equal((await handleAgent(post("{nope"), deps().d)).status, 400);
  assert.equal((await handleAgent(post({}, { "content-type": "text/plain" }), deps().d)).status, 415);
  assert.equal((await handleAgent(post({ useStyle: false, pad: "x".repeat(MAX_AGENT_BODY_BYTES) }), deps().d)).status, 413);
});

test("rate limits: per minute and per day, with Retry-After, and nothing runs", async () => {
  const minute = deps({ runs: [AGENT_LIMITS.perMinute, AGENT_LIMITS.perMinute] });
  const r = await handleAgent(post(), minute.d);
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get("Retry-After")) > 0);
  assert.equal(minute.ran.length, 0);
  const day = deps({ runs: [0, AGENT_LIMITS.perDay] });
  assert.equal((await handleAgent(post(), day.d)).status, 429);
});

test("a model that failed before doing anything is a 502; a run stopped partway still returns what it did", async () => {
  const dead = deps({ run: async () => ({ ...VIEW, reason: "model_error", steps: [], summary: "" }) });
  const r = await handleAgent(post(), dead.d);
  assert.equal(r.status, 502);
  assert.equal(await code(r), "ai_failed");
  const partial = deps({ run: async () => ({ ...VIEW, reason: "model_error" }) });
  assert.equal((await handleAgent(post(), partial.d)).status, 200);
});

test("an unexpected error is a generic 500 with no detail", async () => {
  const boom = deps({ run: async () => { throw new Error("secret detail"); } });
  const orig = console.error;
  console.error = () => {};
  const r = await handleAgent(post(), boom.d);
  console.error = orig;
  assert.equal(r.status, 500);
  assert.ok(!JSON.stringify(await r.json()).includes("secret"));
});

// ---- runReferralAgent: the real tools and loop, a scripted model, in-memory deps ----
const trace = (): AiTrace => ({ feature: "t", model: "m", outcome: "ok", httpStatus: 200, latencyMs: 5, promptTokens: 50, outputTokens: 5, thinkingTokens: null, totalTokens: 55, promptChars: 1, finishReason: "STOP", requestId: null });
const callTurn = (name: string, args: Record<string, unknown> = {}): ToolTurn => ({ content: { role: "model", parts: [{ functionCall: { name, args } }] }, calls: [{ name, args }], text: "", trace: trace() });
const sayTurn = (text: string): ToolTurn => ({ content: { role: "model", parts: [{ text }] }, calls: [], text, trace: trace() });

test("the run view lists tool names and outcomes, never arguments, and shows saved drafts", async () => {
  const saves: string[] = [];
  const world: AgentDeps = {
    listDueAsks: async () => [{ askId: "a1", personName: "Sam Lee", personTitle: null, personCompany: null, company: "Acme", role: "Intern", jobRef: null, stage: "asked", nextAction: "follow_up", overdue: false, hasJd: false }],
    loadAsk: async () => null,
    listResumes: async () => [],
    loadResume: async () => null,
    saveDraft: async (a, k) => void saves.push(`${a}:${k}`),
  };
  const turns = [callTurn("list_due_asks"), callTurn("get_ask", { ask_id: "a1" }), sayTurn("Nothing to draft.")];
  let i = 0;
  const model: Model = async () => turns[i++];
  const view = await runReferralAgent(world, () => model);
  assert.equal(view.reason, "done");
  assert.deepEqual(view.steps.map((s) => s.calls.map((c) => c.name)), [["list_due_asks"], ["get_ask"], []]);
  assert.equal(view.steps[1].calls[0].outcome, "error"); // loadAsk returned null
  assert.ok(!JSON.stringify(view).includes("ask_id"));
  assert.deepEqual(view.drafts, []);
  assert.deepEqual(saves, []);
});
