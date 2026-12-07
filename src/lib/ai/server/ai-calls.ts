// Writes one trace row per model call. Never throws: a tracing problem must not break the feature it watches.
import type { Supabase } from "@/lib/planner/server/context";
import type { TablesInsert } from "@/types/supabase";
import type { AiTrace } from "../trace";

/** How long trace rows are kept. Older ones are deleted whenever you write a new one. */
export const RETENTION_DAYS = 90;

export function toRow(userId: string, t: AiTrace): TablesInsert<"ai_calls"> {
  return {
    user_id: userId,
    feature: t.feature,
    model: t.model,
    outcome: t.outcome,
    http_status: t.httpStatus,
    latency_ms: t.latencyMs,
    prompt_tokens: t.promptTokens,
    output_tokens: t.outputTokens,
    thinking_tokens: t.thinkingTokens,
    total_tokens: t.totalTokens,
    prompt_chars: t.promptChars,
    finish_reason: t.finishReason,
    request_id: t.requestId,
  };
}

export function retentionCutoff(now: Date, days = RETENTION_DAYS): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export async function recordAiCall(supabase: Supabase, userId: string, trace: AiTrace, now = new Date()): Promise<void> {
  try {
    const { error } = await supabase.from("ai_calls").insert(toRow(userId, trace));
    if (error) {
      console.error("ai trace: insert failed:", error.code ?? "unknown");
      return;
    }
    const pruned = await supabase.from("ai_calls").delete().eq("user_id", userId).lt("created_at", retentionCutoff(now));
    if (pruned.error) console.error("ai trace: prune failed:", pruned.error.code ?? "unknown");
  } catch (e) {
    console.error("ai trace: failed:", e instanceof Error ? e.name : "unknown error");
  }
}
