import assert from "node:assert/strict";
import { test } from "node:test";
import type { Supabase } from "@/lib/planner/server/context";
import { agentDeps } from "./agent-deps";

// A tiny stand-in for the query builder: records inserts, answers the "is there already an unsent AI draft" lookup.
function fakeDb(existing: number) {
  const inserts: Record<string, unknown>[] = [];
  const filters: [string, unknown][] = [];
  const from = () => {
    const q: Record<string, unknown> = {};
    q.select = () => q;
    for (const m of ["eq", "is"]) q[m] = (col: string, val: unknown) => (filters.push([col, val]), q);
    q.limit = () => Promise.resolve({ data: Array.from({ length: existing }, () => ({ id: "m" })), error: null });
    q.insert = (row: Record<string, unknown>) => (inserts.push(row), Promise.resolve({ error: null }));
    return q;
  };
  return { db: { from } as unknown as Supabase, inserts, filters };
}
const opts = { now: new Date("2026-12-07T18:00:00Z"), timeZone: "UTC", useStyle: false };

test("saveDraft inserts an unsent AI draft when none exists", async () => {
  const { db, inserts, filters } = fakeDb(0);
  const r = await agentDeps(db, "u1", opts).saveDraft("a1", "follow_up", "Hi Sam");
  assert.equal(r, true);
  assert.equal(inserts.length, 1);
  assert.deepEqual(inserts[0], { user_id: "u1", ask_id: "a1", kind: "follow_up", channel: "message", body: "Hi Sam", source: "ai" });
  // The lookup was scoped to this user, this ask and kind, AI drafts only, unsent only.
  for (const f of [["user_id", "u1"], ["ask_id", "a1"], ["kind", "follow_up"], ["source", "ai"], ["sent_at", null]]) assert.ok(filters.some(([c, v]) => c === f[0] && v === f[1]), String(f[0]));
});

test("saveDraft writes nothing when an unsent AI draft of that kind already exists", async () => {
  const { db, inserts } = fakeDb(1);
  assert.equal(await agentDeps(db, "u1", opts).saveDraft("a1", "follow_up", "Hi Sam"), false);
  assert.equal(inserts.length, 0);
});
