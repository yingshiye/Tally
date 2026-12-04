import assert from "node:assert/strict";
import test from "node:test";
import { buildJourney, layoutJourney, type JourneyRow } from "./journey";

const row = (current_status: JourneyRow["current_status"], count: number, reached_oa = false, reached_interview = false): JourneyRow =>
  ({ current_status, count, reached_oa, reached_interview });

test("an application with no response counts as no reply", () => {
  const j = buildJourney([row("applied", 3)]);
  assert.deepEqual(j.links, [{ from: "applied", to: "noReply", value: 3 }]);
});

test("stages passed through are kept after a rejection", () => {
  const j = buildJourney([row("rejected", 2, true, true)]);
  assert.deepEqual(j.links.map((l) => `${l.from}>${l.to}:${l.value}`), [
    "applied>assessment:2",
    "assessment>interview:2",
    "interview>rejected:2",
  ]);
});

test("an open assessment or interview is waiting", () => {
  const j = buildJourney([row("oa", 1, true), row("interview", 1, false, true)]);
  assert.equal(j.nodes.waiting, 2);
  assert.equal(j.nodes.noReply, 0);
});

test("wishlist rows are not part of the journey", () => {
  assert.equal(buildJourney([row("wishlist", 5)]).nodes.applied, 0);
});

test("every application leaves the first node exactly once", () => {
  const rows = [row("applied", 24), row("rejected", 7), row("offer", 2, false, true), row("oa", 1, true)];
  const j = buildJourney(rows);
  const out = j.links.filter((l) => l.from === "applied").reduce((s, l) => s + l.value, 0);
  assert.equal(out, 34);
  assert.equal(j.nodes.applied, 34);
});

test("layout places only non-empty nodes inside the chart height", () => {
  const { nodes, links, height } = layoutJourney(buildJourney([row("applied", 1), row("offer", 40, true, true)]));
  assert.ok(!nodes.some((n) => n.id === "rejected"));
  assert.ok(nodes.every((n) => n.y + n.height <= height));
  assert.ok(links.every((l) => !l.path.includes("NaN")));
});
