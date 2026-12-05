import assert from "node:assert/strict";
import test from "node:test";
import { BUILT_IN_TEMPLATES, firstNameOf, renderTemplate, templatesForKind } from "./templates";

test("fills known variables", () => {
  const r = renderTemplate("Hi {{first_name}}, the {{ role }} role at {{company}}?", {
    first_name: "Maya",
    role: "SWE Intern",
    company: "Lumen Labs",
  });
  assert.deepEqual(r, { text: "Hi Maya, the SWE Intern role at Lumen Labs?", missing: [] });
});

test("missing and unknown variables stay visible and are listed once", () => {
  const r = renderTemplate("{{first_name}} {{job_id}} {{job_id}} {{favorite_color}}", { first_name: "Maya", job_id: "  " });
  assert.equal(r.text, "Maya {{job_id}} {{job_id}} {{favorite_color}}");
  assert.deepEqual(r.missing, ["job_id", "favorite_color"]);
});

test("tidies doubled spaces but keeps line breaks", () => {
  const r = renderTemplate("Hi  {{first_name}}.   Thanks!\n{{my_name}}", { first_name: "Maya", my_name: "Alex" });
  assert.equal(r.text, "Hi Maya. Thanks!\nAlex");
});

test("built-in templates cover every message kind and only use known variables", () => {
  for (const kind of ["connection_note", "ask", "follow_up", "thank_you"] as const) {
    assert.ok(templatesForKind(kind).length >= 1, kind);
  }
  const all = {
    first_name: "a", company: "b", role: "c", job_id: "d", job_url: "e", school: "f", hook: "g", my_name: "h",
  };
  for (const t of BUILT_IN_TEMPLATES) assert.deepEqual(renderTemplate(t.body, all).missing, [], t.name);
});

test("firstNameOf", () => {
  assert.equal(firstNameOf("  Maya Chen "), "Maya");
});
