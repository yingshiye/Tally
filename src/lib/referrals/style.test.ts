import assert from "node:assert/strict";
import test from "node:test";
import { editedShare, isOwnVoice, redact, selectExamples, type SentMessage } from "./style";

const context = { personName: "Maya Chen", personCompany: "Lumen Labs", company: "Lumen Labs", role: "Software Engineer Intern", jobRef: "R-24817" };

const msg = (over: Partial<SentMessage>): SentMessage => ({
  kind: "ask",
  body: "Hi Maya, quick one: would you be open to referring me for the Software Engineer Intern role at Lumen Labs? Happy to send my resume.",
  source: "manual",
  sentAt: "2026-11-01T10:00:00Z",
  bases: [],
  context,
  ...over,
});

test("editedShare is the share of words not found in the closest base", () => {
  assert.equal(editedShare("a b c d", ["a b c d"]), 0);
  assert.equal(editedShare("a b c d", ["a b"]), 0.5);
  assert.equal(editedShare("a b c d", ["x y", "a b c"]), 0.25); // the closest base wins
  assert.equal(editedShare("a b", []), 1);
  assert.equal(editedShare("", ["a"]), 0);
});

test("unedited and lightly edited drafts are not your voice; real rewrites are", () => {
  const draft = "Hi Maya, thanks for connecting! I'm applying to the intern role. Would you be open to referring me?";
  assert.equal(isOwnVoice(msg({ source: "ai", body: draft, bases: [draft] })), false);
  assert.equal(isOwnVoice(msg({ source: "ai", body: draft + " Thanks!", bases: [draft] })), false);
  assert.equal(isOwnVoice(msg({ source: "ai", body: "Hey Maya, saw your talk on ledgers, loved it. Any chance you could refer me?", bases: [draft] })), true);
});

test("templates never count; manual counts with no base; an AI draft with no known base is unknown", () => {
  assert.equal(isOwnVoice(msg({ source: "template" })), false);
  assert.equal(isOwnVoice(msg({ source: "manual", bases: [] })), true);
  assert.equal(isOwnVoice(msg({ source: "ai", bases: [] })), false);
});

test("filling one blank in a template does not make it yours", () => {
  const template = "Hi Maya, thanks for connecting! I'm applying to Lumen Labs's Software Engineer Intern role. Would you be open to referring me? Happy to send my resume.";
  assert.equal(isOwnVoice(msg({ source: "manual", body: template + "\nAlex", bases: [template] })), false);
});

test("redact removes the person, their company, the role and the job ID, whole words only", () => {
  const out = redact("Hi Maya, I'm applying to Lumen Labs for the Software Engineer Intern role (R-24817). Mayanmar is far.", context);
  assert.equal(out, "Hi <name>, I'm applying to <company> for the <role> role (<job id>). Mayanmar is far.");
  assert.equal(redact("Thanks, Maya Chen!", context), "Thanks, <name>!");
  assert.equal(redact("lumen labs rocks", context), "<company> rocks");
});

test("redact copes with regex characters and missing fields", () => {
  const c = { personName: "A", personCompany: null, company: "C++ (Inc.)", role: "SWE [Intern]", jobRef: null };
  assert.equal(redact("At C++ (Inc.) as SWE [Intern], A is nice", c), "At <company> as <role>, A is nice");
});

test("selectExamples keeps own-voice messages, newest first, redacted, one of each kind before a second", () => {
  const mk = (n: number, kind: SentMessage["kind"], body: string) => msg({ kind, body, sentAt: `2026-11-0${n}T10:00:00Z` });
  const out = selectExamples([
    mk(1, "ask", "Hi Maya, old ask message that is long enough to count."),
    mk(2, "ask", "Hi Maya, newer ask message that is long enough to count."),
    mk(3, "ask", "Hi Maya, newest ask message that is long enough to count."),
    mk(4, "follow_up", "Hi Maya, following up on the role, no pressure at all."),
  ]);
  assert.deepEqual(
    out.map((e) => [e.kind, e.text]),
    [
      ["ask", "Hi <name>, newest ask message that is long enough to count."],
      ["follow_up", "Hi <name>, following up on the role, no pressure at all."],
      ["ask", "Hi <name>, newer ask message that is long enough to count."],
    ],
  );
});

test("selectExamples skips duplicates, short text, leftover placeholders and non-voice messages", () => {
  const body = "Hi Maya, a perfectly fine message about the role.";
  const out = selectExamples([
    msg({ body, sentAt: "2026-11-03T00:00:00Z" }),
    msg({ body: body.replace("Maya", "Sam"), context: { ...context, personName: "Sam Lee" }, sentAt: "2026-11-02T00:00:00Z" }), // same after redaction
    msg({ body: "Thanks!", sentAt: "2026-11-04T00:00:00Z" }),
    msg({ body: "Hi {{first_name}}, you left a blank in this one.", sentAt: "2026-11-05T00:00:00Z" }),
    msg({ source: "template", body: "Hi Maya, an untouched template message here.", sentAt: "2026-11-06T00:00:00Z" }),
  ]);
  assert.equal(out.length, 1);
});

test("selectExamples respects the total and character caps", () => {
  const many = Array.from({ length: 6 }, (_, i) => msg({ kind: (["ask", "follow_up", "thank_you", "connection_note"] as const)[i % 4], body: `Hi Maya, message number ${i} with some words.`, sentAt: `2026-11-0${i + 1}T00:00:00Z` }));
  assert.equal(selectExamples(many).length, 4);
  assert.equal(selectExamples(many, { total: 2 }).length, 2);
  assert.equal(selectExamples(many, { maxChars: 50 }).length, 1);
  assert.deepEqual(selectExamples([]), []);
});
