import assert from "node:assert/strict";
import test from "node:test";
import { goalKeyFor, messageKindFor, pipelineDots, siblingsToClose, transition, type AskEvent } from "./stages";
import type { AskState } from "./types";

const NOW = new Date("2026-12-04T15:00:00.000Z");
const IN_7 = "2026-12-11T15:00:00.000Z";

const fresh: AskState = {
  stage: "planned",
  referral_method: null,
  follow_up_count: 0,
  next_action_at: null,
  next_action_kind: null,
  last_contacted_at: null,
  referred_at: null,
};

function step(ask: AskState, event: AskEvent, now = NOW): AskState {
  const r = transition(ask, event, now);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  return r.next;
}

test("connection request: check for acceptance in 7 days", () => {
  const a = step(fresh, { type: "request_sent" });
  assert.equal(a.stage, "request_sent");
  assert.equal(a.next_action_kind, "check_accept");
  assert.equal(a.next_action_at, IN_7);
  assert.equal(a.last_contacted_at, NOW.toISOString());
});

test("ask sent: one follow-up due in 7 days", () => {
  const a = step(step(step(fresh, { type: "request_sent" }), { type: "accepted" }), { type: "ask_sent" });
  assert.equal(a.stage, "asked");
  assert.deepEqual([a.next_action_kind, a.next_action_at, a.follow_up_count], ["follow_up", IN_7, 0]);
});

test("after the single follow-up, suggest no reply 7 days later, and refuse a second follow-up", () => {
  const asked = step(fresh, { type: "ask_sent" });
  const later = new Date("2026-12-11T16:00:00.000Z");
  const followed = step(asked, { type: "follow_up_sent" }, later);
  assert.equal(followed.follow_up_count, 1);
  assert.equal(followed.next_action_kind, "suggest_no_reply");
  assert.equal(followed.next_action_at, "2026-12-18T16:00:00.000Z");

  const again = transition(followed, { type: "follow_up_sent" }, later);
  assert.equal(again.ok, false);

  const closed = step(followed, { type: "confirm_no_reply" });
  assert.equal(closed.stage, "no_reply");
  assert.equal(closed.next_action_at, null);
});

test("referred: records the method and asks you to say thanks now; thanking clears it once", () => {
  const referred = step(step(fresh, { type: "ask_sent" }), { type: "referred", method: "portal" });
  assert.equal(referred.stage, "referred");
  assert.equal(referred.referral_method, "portal");
  assert.equal(referred.referred_at, NOW.toISOString());
  assert.deepEqual([referred.next_action_kind, referred.next_action_at], ["thank_you", NOW.toISOString()]);

  const thanked = step(referred, { type: "thank_you_sent" });
  assert.equal(thanked.stage, "referred");
  assert.equal(thanked.next_action_kind, null);
  assert.equal(transition(thanked, { type: "thank_you_sent" }, NOW).ok, false);
});

test("events that don't apply are refused with a reason", () => {
  const r = transition(fresh, { type: "follow_up_sent" }, NOW);
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.reason, /To contact/);
  assert.equal(transition(fresh, { type: "referred", method: "link" }, NOW).ok, false);
});

test("reopen goes back to connected if you had contacted them, else to contact", () => {
  const noReply = step(step(fresh, { type: "ask_sent" }), { type: "confirm_no_reply" });
  const reopened = step(noReply, { type: "reopen" });
  assert.equal(reopened.stage, "connected");
  assert.equal(reopened.follow_up_count, 0);
  const closedUntouched = step(fresh, { type: "close" });
  assert.equal(step(closedUntouched, { type: "reopen" }).stage, "planned");
});

test("pipeline dots: 4-step pipeline, off-pipeline stages fill none", () => {
  assert.deepEqual(
    (["planned", "request_sent", "connected", "asked", "replied", "referred", "declined", "no_reply", "closed"] as const).map(pipelineDots),
    [0, 1, 1, 2, 3, 4, 0, 0, 0],
  );
});

test("goal counting: first contact → connections, follow-up and thanks → followups", () => {
  assert.equal(goalKeyFor("planned", { type: "request_sent" }), "connections");
  assert.equal(goalKeyFor("planned", { type: "ask_sent" }), "connections");
  assert.equal(goalKeyFor("connected", { type: "ask_sent" }), null);
  assert.equal(goalKeyFor("asked", { type: "follow_up_sent" }), "followups");
  assert.equal(goalKeyFor("referred", { type: "thank_you_sent" }), "followups");
  assert.equal(goalKeyFor("asked", { type: "replied" }), null);
});

test("message kinds for sending events", () => {
  assert.equal(messageKindFor({ type: "request_sent" }), "connection_note");
  assert.equal(messageKindFor({ type: "ask_sent" }), "ask");
  assert.equal(messageKindFor({ type: "accepted" }), null);
});

test("siblingsToClose: other open asks for the same role only", () => {
  const asks = [
    { id: "a", application_id: "app1", stage: "referred" as const },
    { id: "b", application_id: "app1", stage: "asked" as const },
    { id: "c", application_id: "app1", stage: "no_reply" as const },
    { id: "d", application_id: "app2", stage: "asked" as const },
  ];
  assert.deepEqual(siblingsToClose(asks, { id: "a", application_id: "app1" }).map((a) => a.id), ["b"]);
});
