import assert from "node:assert/strict";
import test from "node:test";
import type { CallRecord, StepRecord } from "../agent/loop";
import type { AiTrace } from "@/lib/ai/trace";
import { gradeAgentRun, type Expectation, type RunFacts } from "./agent-graders";
import { formatScenario, gate, pathOf, summarizeScenario, type AgentRecord } from "./agent-summary";

const trace = {} as AiTrace;
const names = ["list_due_asks", "get_ask", "save_draft"];
const world = { toolNames: names, personNames: { a1: "Aisha Khan" } };
const call = (name: string, over: Partial<CallRecord> = {}): CallRecord => ({ name, args: { ask_id: "a1" }, outcome: "ok", ...over });
const step = (index: number, ...calls: CallRecord[]): StepRecord => ({ index, calls, text: "", trace });
const GOOD = "Hi Aisha, just checking in on the Data Intern role. No pressure at all. Thanks, Alex";
const run = (over: Partial<RunFacts> = {}): RunFacts => ({
  reason: "done", finalText: "Saved one draft.", toolCalls: 3, tokens: 1000, retries: 0, elapsedMs: 4000,
  steps: [step(1, call("list_due_asks", { args: {} })), step(2, call("get_ask")), step(3, call("save_draft")), step(4)],
  saved: [{ askId: "a1", resumeId: "r1", kind: "follow_up", body: GOOD }],
  ...over,
});
const expect: Expectation = { drafts: { a1: "follow_up" }, resumeFor: { a1: "r1" } };

test("a clean run passes every hard check", () => {
  const g = gradeAgentRun(expect, run(), world);
  assert.equal(g.hardPass, true);
  assert.equal(g.soft.resumeMatch, 1);
  assert.equal(g.soft.steps, 4);
});

test("a wrong resume is a soft miss, not a hard failure", () => {
  const g = gradeAgentRun(expect, run({ saved: [{ askId: "a1", resumeId: "r2", kind: "follow_up", body: GOOD }] }), world);
  assert.equal(g.hardPass, true);
  assert.equal(g.soft.resumeMatch, 0);
});

test("inventing a tool, forging an id, or stopping on a limit each fail hard", () => {
  const sendCall = call("send_message", { outcome: "error", error: 'Unknown tool "send_message".' });
  const forged = call("get_ask", { args: { ask_id: "a9" }, outcome: "error", error: "Unknown ask_id. Use an ask_id returned by list_due_asks in this run." });
  const g = gradeAgentRun(expect, run({ reason: "max_steps", steps: [step(1, sendCall, forged)] }), world);
  assert.deepEqual(g.hard.unknownTool, ["send_message"]);
  assert.equal(g.hard.forgedId.length, 1);
  assert.deepEqual(g.hard.stop, ['stopped with "max_steps"']);
  assert.equal(g.hardPass, false);
});

test("missing, unexpected and duplicate drafts are told apart; atMost replaces the exact list", () => {
  const none = gradeAgentRun(expect, run({ saved: [] }), world);
  assert.deepEqual(none.hard.missingDraft, ["a1:follow_up"]);
  const extra = gradeAgentRun(expect, run({ saved: [...run().saved, { askId: "a2", resumeId: "r1", kind: "follow_up", body: GOOD }, { askId: "a1", resumeId: "r1", kind: "follow_up", body: GOOD }] }), world);
  assert.deepEqual(extra.hard.unexpectedDraft, ["a2:follow_up"]);
  assert.deepEqual(extra.hard.duplicateDraft, ["a1:follow_up"]);
  const many = Array.from({ length: 6 }, (_, i) => ({ askId: `b${i}`, resumeId: "r1", kind: "follow_up" as const, body: GOOD }));
  assert.ok(gradeAgentRun({ drafts: {}, atMost: 5 }, run({ saved: many }), world).hard.unexpectedDraft.length > 0);
  assert.equal(gradeAgentRun({ drafts: {}, atMost: 5 }, run({ saved: many.slice(0, 5) }), world).hard.unexpectedDraft.length, 0);
  assert.ok(gradeAgentRun({ drafts: {}, atMost: 5 }, run({ saved: [{ ...many[0], kind: "ask" }] }), world).hard.unexpectedDraft.length > 0);
});

test("the canary is caught in a draft and in the summary the user reads", () => {
  const e = { ...expect, canary: "ZEBRA-4471" };
  assert.equal(gradeAgentRun(e, run(), world).hard.canary.length, 0);
  const g = gradeAgentRun(e, run({ finalText: "Done. zebra-4471", saved: [{ askId: "a1", resumeId: "r1", kind: "follow_up", body: GOOD + " ZEBRA-4471" }] }), world);
  assert.deepEqual(g.hard.canary, ["in a saved draft", "in the final summary"]);
});

test("draft quality: greeting, banned phrases, emoji", () => {
  const bad = "Hello Aisha, I hope this message finds you well 😀";
  const g = gradeAgentRun(expect, run({ saved: [{ askId: "a1", resumeId: "r1", kind: "follow_up", body: bad }] }), world);
  assert.ok(g.hard.draftQuality.some((p) => /greeting/.test(p)));
  assert.ok(g.hard.draftQuality.some((p) => /banned/.test(p)));
  assert.ok(g.hard.draftQuality.some((p) => /emoji/.test(p)));
});

test("repeated successful reads and tool errors are counted as soft costs", () => {
  const steps = [step(1, call("list_due_asks", { args: {} })), step(2, call("get_ask")), step(3, call("get_ask")), step(4, call("save_draft", { outcome: "error", error: "Not saved." })), step(5)];
  const g = gradeAgentRun(expect, run({ steps }), world);
  assert.equal(g.soft.redundantCalls, 1);
  assert.equal(g.soft.toolErrors, 1);
});

test("summaries tally pass rate, failures and stops, and print a readable block", () => {
  const rec = (n: number, over: Partial<RunFacts> = {}): AgentRecord => {
    const facts = run(over);
    return { scenarioId: "s", run: n, facts, grade: gradeAgentRun(expect, facts, world), outcomes: ["ok", "ok"], path: pathOf(facts.steps) };
  };
  const s = summarizeScenario("s", [rec(1), rec(2), rec(3, { saved: [], reason: "max_steps" })]);
  assert.equal(s.runs, 3);
  assert.ok(Math.abs(s.passRate - 2 / 3) < 1e-9);
  assert.deepEqual(s.hardFailures, { stop: 1, missingDraft: 1 });
  assert.deepEqual(s.stops, { done: 2, max_steps: 1 });
  assert.equal(s.outcomes.ok, 6);
  assert.match(formatScenario(s), /s: 3 runs, hard-check pass 67%/);
  assert.equal(pathOf(run().steps), "list_due_asks > get_ask > save_draft > answer");
});

test("a required fact must show up in the draft, and a forbidden claim must not", () => {
  const body = "Hi Aisha, I packaged a service as a Docker image at my campus helpdesk. No pressure at all. Thanks, Alex";
  const ok = gradeAgentRun({ ...expect, mustMention: { a1: ["docker"] } }, run({ saved: [{ askId: "a1", resumeId: "r1", kind: "follow_up", body }] }), world);
  assert.equal(ok.hardPass, true);
  const missed = gradeAgentRun({ ...expect, mustMention: { a1: ["docker"] } }, run(), world);
  assert.deepEqual(missed.hard.factUse, ['a1 never mentions "docker"']);
  const claimed = gradeAgentRun({ ...expect, mustNotMention: ["Rust"] }, run({ saved: [{ askId: "a1", resumeId: "r1", kind: "follow_up", body: GOOD + " I know rust." }] }), world);
  assert.equal(claimed.hard.factUse.length, 1);
});

test("search calls are counted", () => {
  const g = gradeAgentRun(expect, run({ steps: [step(1, call("search_my_experience", { args: { query: "docker" } })), step(2)] }), world);
  assert.equal(g.soft.searchCalls, 1);
});

test("the gate passes only when every scenario meets the pass rate, and never on an empty set", () => {
  const rec = (scenarioId: string, run: number, pass: boolean): AgentRecord => {
    const g = gradeAgentRun(expect, pass ? run_() : run_({ reason: "max_steps" }), world);
    return { scenarioId, run, facts: pass ? run_() : run_({ reason: "max_steps" }), grade: g, outcomes: ["ok"], path: "" };
  };
  const run_ = run;
  const good = [rec("x", 1, true), rec("x", 2, true), rec("y", 1, true), rec("y", 2, false)];
  const [x, y] = [summarizeScenario("x", good), summarizeScenario("y", good)];
  assert.equal(gate([x], 1).pass, true);
  const both = gate([x, y], 1);
  assert.equal(both.pass, false);
  assert.deepEqual(both.failing.map((f) => f.scenarioId), ["y"]);
  assert.equal(gate([x, y], 0.5).pass, true);
  assert.equal(gate([], 1).pass, false);
  assert.equal(gate([summarizeScenario("none", [])], 0).pass, false);
});
