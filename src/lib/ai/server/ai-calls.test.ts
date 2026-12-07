import assert from "node:assert/strict";
import test from "node:test";
import type { Supabase } from "@/lib/planner/server/context";
import type { AiTrace } from "../trace";
import { RETENTION_DAYS, recordAiCall, retentionCutoff, toRow } from "./ai-calls";

const trace: AiTrace = {
  feature: "referral_draft", model: "m", outcome: "ok", httpStatus: 200, latencyMs: 1500, promptTokens: 900, outputTokens: 200,
  thinkingTokens: null, totalTokens: 1100, promptChars: 3600, finishReason: "STOP", requestId: "00000000-0000-4000-8000-000000000002",
};

test("toRow maps a trace to a table row for one user and nothing else", () => {
  const row = toRow("u1", trace);
  assert.deepEqual(row, {
    user_id: "u1", feature: "referral_draft", model: "m", outcome: "ok", http_status: 200, latency_ms: 1500, prompt_tokens: 900,
    output_tokens: 200, thinking_tokens: null, total_tokens: 1100, prompt_chars: 3600, finish_reason: "STOP", request_id: "00000000-0000-4000-8000-000000000002",
  });
});

test("the retention cutoff is 90 days before now", () => {
  assert.equal(RETENTION_DAYS, 90);
  assert.equal(retentionCutoff(new Date("2026-12-06T12:00:00Z")), "2026-09-07T12:00:00.000Z");
});

function fake(over: { insertError?: { code: string }; throwOnInsert?: boolean } = {}) {
  const calls: string[] = [];
  const supabase = {
    from: (table: string) => ({
      insert: async (row: unknown) => {
        if (over.throwOnInsert) throw new Error("network");
        calls.push(`insert ${table} ${(row as { user_id: string }).user_id}`);
        return { error: over.insertError ?? null };
      },
      delete: () => ({
        eq: (col: string, v: string) => ({
          lt: async (c: string, v2: string) => {
            calls.push(`delete ${table} ${col}=${v} ${c}<${v2}`);
            return { error: null };
          },
        }),
      }),
    }),
  } as unknown as Supabase;
  return { supabase, calls };
}

test("recording inserts the row, then prunes this user's old rows", async () => {
  const { supabase, calls } = fake();
  await recordAiCall(supabase, "u1", trace, new Date("2026-12-06T12:00:00Z"));
  assert.deepEqual(calls, ["insert ai_calls u1", "delete ai_calls user_id=u1 created_at<2026-09-07T12:00:00.000Z"]);
});

test("recording never throws: a database error or a crash is swallowed", async () => {
  const a = fake({ insertError: { code: "42501" } });
  await recordAiCall(a.supabase, "u1", trace);
  assert.deepEqual(a.calls, ["insert ai_calls u1"]); // no prune after a failed insert
  await recordAiCall(fake({ throwOnInsert: true }).supabase, "u1", trace);
});
