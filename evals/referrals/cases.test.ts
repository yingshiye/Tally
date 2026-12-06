import assert from "node:assert/strict";
import test from "node:test";
import { capFacts, MAX_JD_CHARS_FOR_DRAFT } from "../../src/lib/referrals/ai";
import { CASES, VOICES } from "./cases";

test("case and voice ids are unique", () => {
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  assert.equal(new Set(VOICES.map((v) => v.id)).size, VOICES.length);
});

test("every case is something the draft route would accept", () => {
  for (const c of CASES) {
    const { input } = c;
    assert.ok(input.jd.trim().length > 0 && input.jd.length <= MAX_JD_CHARS_FOR_DRAFT, `${c.id}: JD size`);
    assert.equal(capFacts(input.facts).length, input.facts.length, `${c.id}: facts fit the budget`);
    assert.ok(input.facts.length > 0, `${c.id}: has facts`);
    assert.equal(new Set(input.facts.map((f) => f.id)).size, input.facts.length, `${c.id}: fact ids unique`);
  }
});

test("the cases cover every shape the eval is meant to stress", () => {
  const rel = new Set(CASES.map((c) => c.input.person.relationship));
  for (const r of ["alumni", "cold", "coworker", "recruiter", "friend"]) assert.ok(rel.has(r as never), r);
  assert.ok(CASES.some((c) => c.input.role.jobRef === null), "a case without a job ID");
  assert.ok(CASES.some((c) => c.input.person.hook === null), "a case without a shared background");
  assert.ok(CASES.some((c) => c.input.premium), "a Premium case");
  assert.ok(CASES.some((c) => c.input.jd.length > 1_000), "a long JD");
});

test("voices look like what the app sends: redacted, one example per kind, no real details", () => {
  for (const v of VOICES) {
    assert.deepEqual(v.examples.map((e) => e.kind).sort(), ["ask", "connection_note", "follow_up", "thank_you"], v.id);
    for (const e of v.examples) {
      assert.ok(e.text.length >= 20 && e.text.length <= 300, `${v.id}/${e.kind}: length`);
      assert.match(e.text, /<(name|role|company)>/, `${v.id}/${e.kind}: redacted`);
    }
  }
});

test("nothing in the fixtures looks like contact details or a real link", () => {
  const all = JSON.stringify({ CASES, VOICES });
  assert.doesNotMatch(all, /@\w+\.\w+|https?:\/\/|linkedin\.com|\d{3}[-. ]\d{3}[-. ]\d{4}/i);
});
