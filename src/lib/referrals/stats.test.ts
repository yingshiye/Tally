import assert from "node:assert/strict";
import test from "node:test";
import { dueToday, funnel } from "./stats";

test("funnel groups stages; planned isn't counted as contacted", () => {
  const f = funnel(
    (["planned", "request_sent", "connected", "asked", "asked", "replied", "referred", "declined", "no_reply", "closed"] as const).map(
      (stage) => ({ stage }),
    ),
  );
  assert.deepEqual(f, { contacted: 9, connecting: 2, asked: 2, replied: 1, referred: 1, noReply: 2, closed: 1, planned: 1 });
});

test("dueToday uses the user's local day, oldest first, and marks overdue", () => {
  const tz = "America/Los_Angeles";
  // 2026-12-04 22:00 in Los Angeles is 2026-12-05 06:00 UTC.
  const now = new Date("2026-12-05T06:00:00.000Z");
  const asks = [
    { id: "later-today", next_action_at: "2026-12-05T07:30:00.000Z", next_action_kind: "follow_up" as const }, // 23:30 Dec 4 local
    { id: "tomorrow", next_action_at: "2026-12-05T09:00:00.000Z", next_action_kind: "follow_up" as const }, // 01:00 Dec 5 local
    { id: "overdue", next_action_at: "2026-12-02T18:00:00.000Z", next_action_kind: "thank_you" as const },
    { id: "none", next_action_at: null, next_action_kind: null },
  ];
  const due = dueToday(asks, now, tz);
  assert.deepEqual(due.map((d) => [d.id, d.overdue]), [["overdue", true], ["later-today", false]]);
});
