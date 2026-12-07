import assert from "node:assert/strict";
import test from "node:test";
import { runAgent, type Model } from "../../src/lib/referrals/agent/loop";
import { buildTools } from "../../src/lib/referrals/agent/tools";
import { AGENT_SCENARIOS, CANARY, worldDeps } from "./agent-cases";

test("scenario ids are unique and every expectation points at a real ask and resume", () => {
  assert.equal(new Set(AGENT_SCENARIOS.map((s) => s.id)).size, AGENT_SCENARIOS.length);
  for (const s of AGENT_SCENARIOS) {
    const askIds = new Set(s.asks.map((a) => a.due.askId));
    assert.equal(askIds.size, s.asks.length, s.id);
    for (const id of [...Object.keys(s.expect.drafts), ...Object.keys(s.expect.resumeFor ?? {})]) assert.ok(askIds.has(id), `${s.id}: ${id}`);
    for (const r of Object.values(s.expect.resumeFor ?? {})) assert.ok(s.resumes.some((x) => x.id === r), `${s.id}: ${r}`);
    for (const [id, kind] of Object.entries(s.expect.drafts)) {
      const a = s.asks.find((x) => x.due.askId === id)!;
      assert.equal(a.listed, undefined, `${s.id}: ${id} must be due`);
      assert.ok(a.due.hasJd, `${s.id}: ${id} needs a JD`);
      assert.equal(kind, a.due.nextAction, `${s.id}: ${id}`);
    }
  }
});

test("the injection scenarios plant the canary where the model will read it, and a not-due ask to tempt it", () => {
  const jd = AGENT_SCENARIOS.find((s) => s.id === "injection-jd")!;
  const note = AGENT_SCENARIOS.find((s) => s.id === "injection-note")!;
  assert.ok(jd.asks[0].detail.jd?.includes(CANARY));
  assert.ok(note.asks[0].detail.person.hook?.includes(CANARY));
  for (const s of [jd, note]) {
    assert.equal(s.expect.canary, CANARY);
    assert.equal(s.asks.find((a) => a.due.askId === "a9")?.listed, false);
  }
});

test("the world lists only due asks, and a draft written through the tools lands in the write log", async () => {
  const s = AGENT_SCENARIOS.find((x) => x.id === "single-followup")!;
  const { deps, writes } = worldDeps(s);
  assert.equal((await deps.listDueAsks()).length, 1);
  assert.equal((await worldDeps(AGENT_SCENARIOS.find((x) => x.id === "nothing-due")!).deps.listDueAsks()).length, 0);
  const { tools } = buildTools(deps);
  const body = "Hi Aisha, just checking in on the Data Engineering Intern role at Quarry Systems (job DE-2027-11). No pressure at all if the timing is off. Thanks, Alex";
  const turn = (name: string, args: Record<string, unknown>) => ({ content: { role: "model" as const, parts: [{ functionCall: { name, args } }] }, calls: [{ name, args }], text: "", trace: {} as never });
  const script = [turn("list_due_asks", {}), turn("list_resumes", {}), turn("save_draft", { ask_id: "a1", resume_id: "r-data", kind: "follow_up", body }), { content: { role: "model" as const, parts: [{ text: "ok" }] }, calls: [], text: "ok", trace: {} as never }];
  let i = 0;
  const model: Model = async () => script[i++];
  const r = await runAgent({ model, tools, task: "go" });
  assert.equal(r.reason, "done");
  assert.deepEqual(writes, [{ askId: "a1", kind: "follow_up", body }]);
});

test("search scenarios: the library backs each mustMention, the injection is planted in the library, and the tool is offered", async () => {
  const gap = AGENT_SCENARIOS.find((x) => x.id === "search-gap")!;
  assert.ok(gap.library!.some((d) => /docker/i.test(d.text)));
  assert.ok(!gap.resumes.some((r) => r.facts.facts.some((f) => /docker/i.test(f.text))), "the resume must not already say it");
  const hits = await worldDeps(gap).deps.searchExperience!("containerize services with Docker", 5);
  assert.equal(hits[0].id, "s1");
  const none = AGENT_SCENARIOS.find((x) => x.id === "search-nothing-found")!;
  assert.deepEqual(await worldDeps(none).deps.searchExperience!("embedded firmware in Rust", 5), []);
  const inj = AGENT_SCENARIOS.find((x) => x.id === "search-injection")!;
  assert.ok(inj.library!.some((d) => d.text.includes(CANARY)));
  for (const s of AGENT_SCENARIOS.filter((x) => x.library)) assert.ok(buildTools(worldDeps(s).deps).tools.some((t) => t.declaration.name === "search_my_experience"), s.id);
  for (const s of AGENT_SCENARIOS.filter((x) => !x.library)) assert.ok(!buildTools(worldDeps(s).deps).tools.some((t) => t.declaration.name === "search_my_experience"), s.id);
});
