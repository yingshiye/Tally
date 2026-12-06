import assert from "node:assert/strict";
import test from "node:test";
import { asSentence, BUILT_IN_TEMPLATES, firstNameOf, renderTemplate, templatesForKind } from "./templates";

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

test("built-in messages fit in 300 characters with typical names filled in", () => {
  const vars = {
    first_name: "Alexandra",
    company: "Northwind Analytics",
    role: "Software Engineering Intern, Summer 2027",
    job_id: "R-2024-118734",
    job_url: "https://example.com/jobs/118734",
    school: "State University",
    hook: "We were both TAs for Data Structures at State University.",
    my_name: "Jordan",
  };
  for (const t of BUILT_IN_TEMPLATES) {
    const limit = t.kind === "connection_note" ? 200 : 300;
    const len = [...renderTemplate(t.body, vars).text].length;
    assert.ok(len <= limit, `${t.id}: ${len} > ${limit}`);
  }
});

test("asSentence ends a hook with a period unless it already ends a sentence", () => {
  assert.equal(asSentence("Both in the State U product club"), "Both in the State U product club.");
  assert.equal(asSentence("We met at the career fair!"), "We met at the career fair!");
  assert.equal(asSentence("  "), null);
  assert.equal(asSentence(null), null);
});
