import assert from "node:assert/strict";
import { test } from "node:test";
import { bulletDocText, contentHash, planIndex } from "./index-plan";

test("bulletDocText joins title and organization", () => {
  assert.equal(bulletDocText({ title: "Data Intern", organization: "Northwind" }, "  Built   a pipeline "), "Data Intern at Northwind: Built a pipeline");
  assert.equal(bulletDocText({ title: null, organization: "Lab" }, "x"), "Lab: x");
  assert.equal(bulletDocText({ title: null, organization: null }, "x"), "x");
});

test("everything is new on an empty index", () => {
  const p = planIndex([{ id: "a", text: "one" }, { id: "b", text: "two" }], []);
  assert.deepEqual(p.toEmbed.map((t) => t.id), ["a", "b"]);
  assert.equal(p.unchanged, 0);
  assert.deepEqual(p.orphanIds, []);
});

test("unchanged text is skipped, changed text is re-embedded", () => {
  const p = planIndex(
    [{ id: "a", text: "one" }, { id: "b", text: "two changed" }],
    [{ source_id: "a", content_hash: contentHash("one") }, { source_id: "b", content_hash: contentHash("two") }],
  );
  assert.deepEqual(p.toEmbed.map((t) => t.id), ["b"]);
  assert.equal(p.unchanged, 1);
});

test("stored vectors without a source are orphans", () => {
  const p = planIndex([{ id: "a", text: "one" }], [{ source_id: "gone", content_hash: "h" }]);
  assert.deepEqual(p.orphanIds, ["gone"]);
});

test("blank text and duplicate ids are ignored", () => {
  const p = planIndex([{ id: "a", text: "   " }, { id: "b", text: "x" }, { id: "b", text: "x" }], []);
  assert.deepEqual(p.toEmbed.map((t) => t.id), ["b"]);
  // A blank source is not "gone": its stored vector (if any) is orphaned so it stops matching.
  assert.deepEqual(planIndex([{ id: "a", text: " " }], [{ source_id: "a", content_hash: "h" }]).orphanIds, ["a"]);
});
