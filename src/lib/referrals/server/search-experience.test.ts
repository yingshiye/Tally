import assert from "node:assert/strict";
import { test } from "node:test";
import { EMBEDDING_DIMENSIONS } from "@/lib/ai/embed";
import type { Supabase } from "@/lib/planner/server/context";
import { searchExperience } from "./search-experience";

function fakeDb(tables: Record<string, Record<string, unknown>[]>, matches: { source_id: string; similarity: number }[], rpcCalls: unknown[]) {
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in"]) q[m] = () => q;
    q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(res);
    return q;
  };
  const rpc = async (name: string, args: unknown) => (rpcCalls.push({ name, args }), { data: matches, error: null });
  return { from, rpc } as unknown as Supabase;
}
const fetchOk = (async (_u: unknown, init?: RequestInit) => {
  const n = JSON.parse(String(init?.body)).requests.length;
  return new Response(JSON.stringify({ embeddings: Array.from({ length: n }, () => ({ values: new Array(EMBEDDING_DIMENSIONS).fill(0.1) })) }), { status: 200 });
}) as unknown as typeof fetch;

test("returns matches as 'Title at Org: bullet' in the database's order, skipping vanished bullets", async () => {
  const rpcCalls: unknown[] = [];
  const db = fakeDb(
    {
      resume_library_bullets: [{ id: "b1", block_id: "k1", content: "Deployed with Docker" }],
      resume_library_blocks: [{ id: "k1", title: "Helpdesk", organization: "Campus IT" }],
    },
    [{ source_id: "b1", similarity: 0.8 }, { source_id: "gone", similarity: 0.7 }],
    rpcCalls,
  );
  const hits = await searchExperience(db, "u1", { apiKey: "k", fetchImpl: fetchOk })("docker deploys", 5);
  assert.deepEqual(hits, [{ id: "b1", text: "Helpdesk at Campus IT: Deployed with Docker", score: 0.8 }]);
  const call = rpcCalls[0] as { name: string; args: { in_source_types: string[]; match_count: number } };
  assert.equal(call.name, "match_embeddings");
  assert.deepEqual(call.args.in_source_types, ["resume_bullet"]);
  assert.equal(call.args.match_count, 5);
});

test("no matches means no further reads", async () => {
  const db = fakeDb({}, [], []);
  assert.deepEqual(await searchExperience(db, "u1", { apiKey: "k", fetchImpl: fetchOk })("anything", 5), []);
});
