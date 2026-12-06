import assert from "node:assert/strict";
import test from "node:test";
import { checkMessage, countChars, limitFor } from "./checks";

test("channel limits, with Premium connection notes", () => {
  assert.equal(limitFor("connection_note"), 200);
  assert.equal(limitFor("connection_note", { premium: true }), 300);
  assert.equal(limitFor("message"), 300);
  assert.equal(limitFor("inmail"), 300);
  assert.equal(limitFor("email"), 2000);
});

test("a message over 300 characters doesn't fit, at exactly 300 it does", () => {
  assert.equal(checkMessage("a".repeat(300), "message").over, false);
  const c = checkMessage("a".repeat(301), "inmail");
  assert.equal(c.over, true);
  assert.equal(c.items.find((i) => i.id === "fits")?.label, "Over 300 characters");
});

test("counts characters by code point", () => {
  assert.equal(countChars("héllo 👋"), 7);
});

test("a good ask passes every check", () => {
  const c = checkMessage(
    "Hi Maya, I'm applying to Lumen Labs' SWE Intern role (R-24817). Would you be open to referring me?",
    "message",
    { role: "SWE Intern", jobRef: "R-24817" },
  );
  assert.ok(c.items.every((i) => i.ok), JSON.stringify(c.items));
  assert.equal(c.over, false);
});

test("flags a note that is too long, has no ask and doesn't name the role", () => {
  const c = checkMessage("x ".repeat(120), "connection_note", { role: "SWE Intern" });
  const byId = Object.fromEntries(c.items.map((i) => [i.id, i.ok]));
  assert.deepEqual(byId, { names_role: false, one_ask: false, fits: false });
  assert.equal(c.over, true);
  assert.equal(c.limit, 200);
});

test("names_role matches either the job ID or the role, case-insensitively", () => {
  assert.ok(checkMessage("about r-24817?", "message", { jobRef: "R-24817" }).items[0].ok);
  assert.ok(checkMessage("the swe intern role?", "message", { role: "SWE Intern", jobRef: null }).items[0].ok);
  assert.equal(checkMessage("hello?", "message", {}).items[0].ok, false);
});
