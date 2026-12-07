import assert from "node:assert/strict";
import { test } from "node:test";
import { EMBEDDING_DIMENSIONS } from "@/lib/ai/embed";
import type { Supabase } from "@/lib/planner/server/context";
import { contentHash } from "../retrieval/index-plan";
import { indexResumeBullets } from "./indexer";

// A tiny in-memory stand-in for the Supabase query builder: just enough for the calls the indexer makes.
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const log: { op: string; table: string; payload?: unknown; ids?: unknown }[] = [];
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    const result = { data: tables[table] ?? [], error: null };
    for (const m of ["select", "eq"]) q[m] = () => q;
    q.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res);
    q.upsert = (payload: unknown) => (log.push({ op: "upsert", table, payload }), Promise.resolve({ error: null }));
    q.delete = () => {
      const d: Record<string, unknown> = {};
      d.eq = () => d;
      d.in = (_c: string, ids: unknown) => (log.push({ op: "delete", table, ids }), Promise.resolve({ error: null }));
      return d;
    };
    return q;
  };
  return { db: { from } as unknown as Supabase, log };
}

const okFetch = (async (_u: unknown, init?: RequestInit) => {
  const n = JSON.parse(String(init?.body)).requests.length;
  return new Response(JSON.stringify({ embeddings: Array.from({ length: n }, () => ({ values: new Array(EMBEDDING_DIMENSIONS).fill(0.1) })) }), { status: 200 });
}) as unknown as typeof fetch;

const tables = () => ({
  resume_library_blocks: [{ id: "k1", title: "Intern", organization: "Acme" }],
  resume_library_bullets: [
    { id: "b1", block_id: "k1", content: "Built a thing" },
    { id: "b2", block_id: "k1", content: "Fixed a bug" },
    { id: "b3", block_id: "missing", content: "Orphan block" },
  ],
  embeddings: [
    { source_id: "b1", content_hash: contentHash("Intern at Acme: Built a thing") },
    { source_id: "gone", content_hash: "x" },
  ],
});

test("embeds only new bullets, skips unchanged, removes orphans", async () => {
  const { db, log } = fakeDb(tables());
  const r = await indexResumeBullets(db, "u1", { apiKey: "k", fetchImpl: okFetch });
  assert.deepEqual(r, { embedded: 1, unchanged: 1, removed: 1 });
  const up = log.find((l) => l.op === "upsert");
  const rows = up?.payload as { source_id: string; embedding: string; user_id: string }[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_id, "b2");
  assert.equal(rows[0].user_id, "u1");
  assert.ok(rows[0].embedding.startsWith("[0.1,"));
  assert.deepEqual(log.find((l) => l.op === "delete")?.ids, ["gone"]);
});

test("a fully indexed library makes no embedding call", async () => {
  const t = tables();
  t.resume_library_bullets = [t.resume_library_bullets[0]];
  t.embeddings = [t.embeddings[0]];
  const { db, log } = fakeDb(t);
  let called = false;
  const f = (async () => ((called = true), new Response("{}"))) as unknown as typeof fetch;
  const r = await indexResumeBullets(db, "u1", { apiKey: "k", fetchImpl: f });
  assert.deepEqual(r, { embedded: 0, unchanged: 1, removed: 0 });
  assert.equal(called, false);
  assert.equal(log.length, 0);
});
