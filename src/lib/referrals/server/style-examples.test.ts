import assert from "node:assert/strict";
import test from "node:test";
import { selectExamples } from "../style";
import { assembleSentMessages } from "./style-examples";

const asks = [{ id: "a1", contact_id: "c1", application_id: "p1" }];
const contacts = [{ id: "c1", full_name: "Maya Chen", company: "Lumen Labs", hook: "We both went to State U" }];
const apps = [{ id: "p1", company: "Lumen Labs", role: "Software Engineer Intern", job_ref: "R-24817", job_url: null }];
const row = (over: object) => ({ ask_id: "a1", kind: "ask" as const, body: "x", source: "ai" as const, sent_at: "2026-11-02T00:00:00Z", ...over });

test("AI messages are compared with the saved drafts of the same ask and kind", () => {
  const draft = "Hi Maya, would you be open to referring me for the intern role? Happy to send my resume.";
  const drafts = [
    { ask_id: "a1", kind: "ask" as const, body: draft },
    { ask_id: "a1", kind: "follow_up" as const, body: "unrelated" },
    { ask_id: "other", kind: "ask" as const, body: "other ask" },
  ];
  const [m] = assembleSentMessages({ sent: [row({ body: draft })], drafts, asks, contacts, apps });
  assert.deepEqual(m.bases, [draft]);
  assert.equal(selectExamples([m]).length, 0); // sent as drafted: not your voice
});

test("manual messages are compared with the filled-in built-in templates of their kind", () => {
  const [m] = assembleSentMessages({ sent: [row({ source: "manual", body: "Hey Maya, saw your ledger talk. Any chance you could refer me?" })], drafts: [], asks, contacts, apps });
  assert.equal(m.bases.length, 1);
  assert.match(m.bases[0], /Lumen Labs's Software Engineer Intern role \(R-24817\)/);
  assert.equal(selectExamples([m]).length, 1);
});

test("template rows, unsent rows and rows whose person or role is gone are dropped", () => {
  const out = assembleSentMessages({
    sent: [row({ source: "template" }), row({ sent_at: null }), row({ ask_id: "missing" })],
    drafts: [],
    asks,
    contacts,
    apps,
  });
  assert.deepEqual(out, []);
});
