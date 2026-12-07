import assert from "node:assert/strict";
import test from "node:test";
import { CASES, LIBRARY } from "./retrieval-cases";

test("the library has unique ids and real text", () => {
  const ids = LIBRARY.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const d of LIBRARY) assert.ok(d.text.trim().length > 10, d.id);
});

test("every case labels at least one bullet, only bullets that exist, with no repeats", () => {
  const ids = new Set(LIBRARY.map((d) => d.id));
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  for (const c of CASES) {
    assert.ok(c.relevant.length > 0, c.id);
    assert.equal(new Set(c.relevant).size, c.relevant.length, c.id);
    for (const id of c.relevant) assert.ok(ids.has(id), `${c.id} -> ${id}`);
    assert.ok(c.query.trim().length > 40, c.id);
  }
});

test("both kinds of case are present, and the data stays fictional", () => {
  assert.ok(CASES.some((c) => c.kind === "exact") && CASES.some((c) => c.kind === "paraphrase"));
  const all = JSON.stringify([LIBRARY, CASES]);
  assert.ok(!/@[a-z0-9-]+\.[a-z]{2,}/i.test(all), "no email addresses");
  assert.ok(!/https?:\/\//i.test(all), "no links");
});
