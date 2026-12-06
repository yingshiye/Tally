import assert from "node:assert/strict";
import test from "node:test";
import { buildDraftPrompt, capFacts, unsupportedTokens, validateDrafts, type DraftInput } from "./ai";

const input: DraftInput = {
  jd: "Lumen Labs is hiring a Software Engineer Intern for the payments team. You'll write Rust and Go services.",
  role: { company: "Lumen Labs", role: "Software Engineer Intern", jobRef: "R-24817" },
  person: { fullName: "Maya Chen", title: "Senior SWE", company: "Lumen Labs", relationship: "alumni", hook: "We both went to State U" },
  me: { name: "Alex Kim", school: "State U" },
  facts: [
    { id: "f1", text: "Built a Rust ledger service handling 2k transactions per second" },
    { id: "f2", text: "Teaching assistant for Data Structures" },
  ],
  premium: false,
};

const good = {
  connection_note: "Hi Maya, fellow State U alum here. I'm applying to Lumen Labs' Software Engineer Intern role and would love to connect!",
  ask:
    "Hi Maya, thanks for connecting! I'm applying to the Software Engineer Intern role (R-24817). " +
    "I built a Rust ledger service handling 2k transactions per second, close to your payments work. " +
    "Would you be open to referring me? Happy to send my resume.",
  follow_up: "Hi Maya, following up on my note about the R-24817 role. No pressure at all. Would you have any advice on the team?",
  thank_you: "Thank you so much for the referral, Maya! I really appreciate it.",
  used_fact_ids: ["f1", "f1", "f9"],
};

test("prompt carries the rules, the inputs and the facts with ids", () => {
  const p = buildDraftPrompt(input);
  assert.match(p, /Use ONLY facts/);
  assert.match(p, /at most 200 characters/);
  assert.match(p, /Job ID: R-24817/);
  assert.match(p, /\[f1\] Built a Rust ledger service/);
  assert.match(p, /Relationship: Alumni/);
  assert.match(buildDraftPrompt({ ...input, premium: true }), /at most 300 characters/);
});

test("capFacts keeps whole facts within the budget and skips blanks", () => {
  const facts = [{ id: "a", text: "x".repeat(10) }, { id: "b", text: "  " }, { id: "c", text: "y".repeat(10) }, { id: "d", text: "z" }];
  assert.deepEqual(capFacts(facts, 20).map((f) => f.id), ["a", "c"]);
});

test("a faithful draft validates with no warnings; unknown and duplicate fact ids are dropped", () => {
  const v = validateDrafts(good, input);
  assert.ok(v.ok);
  if (!v.ok) return;
  assert.deepEqual(v.warnings, []);
  assert.deepEqual(v.usedFactIds, ["f1"]);
});

test("flags made-up numbers and names", () => {
  const v = validateDrafts({ ...good, ask: good.ask + " I also interned at Stripe and cut latency by 40%." }, input);
  assert.ok(v.ok);
  if (!v.ok) return;
  const w = v.warnings.find((x) => x.field === "ask" && x.kind === "unsupported");
  assert.ok(w);
  assert.match(w!.detail, /Stripe/);
  assert.match(w!.detail, /40%/);
});

test("flags a connection note over its limit and any message over 300 characters", () => {
  const v = validateDrafts(
    { ...good, connection_note: "a ".repeat(150), ask: "word ".repeat(61) + "?", thank_you: "t".repeat(301) },
    input,
  );
  assert.ok(v.ok);
  if (!v.ok) return;
  assert.deepEqual(
    v.warnings.filter((w) => w.kind === "too_long").map((w) => w.field),
    ["connection_note", "ask", "thank_you"],
  );
});

test("rejects a bad shape or an empty message", () => {
  assert.equal(validateDrafts({ ask: "hi" }, input).ok, false);
  assert.equal(validateDrafts({ ...good, thank_you: "   " }, input).ok, false);
});

test("unsupportedTokens ignores sentence-initial words and common words", () => {
  assert.deepEqual(unsupportedTokens("Thanks again. Would love to chat. I'm happy to help!", ""), []);
  assert.deepEqual(unsupportedTokens("I worked at Acme for 3 years.", "acme"), ["3"]);
});
