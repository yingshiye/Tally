// The agent_runs store: one row per "Prepare drafts" click. Everything goes through the signed-in user's own RLS
// client. The database allows one running run per user (a partial unique index), so a double click can't start two.
import type { Supabase } from "@/lib/planner/server/context";
import type { AgentRunStatus } from "@/types/supabase";
import type { AgentRunView } from "./agent-handler";

/** A run that has been "running" this long was lost (the server stopped mid-run). The loop itself stops at 45 s. */
export const STALE_AFTER_MS = 90_000;

export type StoredRun = { id: string; status: AgentRunStatus; result: AgentRunView | null; errorCode: string | null; createdAt: string };

export type StartResult = { ok: true; id: string } | { ok: false; reason: "already_running"; id: string | null };

const UNIQUE_VIOLATION = "23505";

/** Marks this user's runs that have been running too long as failed, so they stop blocking new runs. */
export async function sweepStaleRuns(supabase: Supabase, userId: string, now: Date): Promise<void> {
  const { error } = await supabase
    .from("agent_runs")
    .update({ status: "failed", error_code: "stale", finished_at: now.toISOString() })
    .eq("user_id", userId)
    .eq("status", "running")
    .lt("created_at", new Date(now.getTime() - STALE_AFTER_MS).toISOString());
  if (error) throw error;
}

export async function startRun(supabase: Supabase, userId: string, o: { useStyle: boolean; useSearch: boolean }, now: Date): Promise<StartResult> {
  await sweepStaleRuns(supabase, userId, now);
  const { data, error } = await supabase.from("agent_runs").insert({ user_id: userId, use_style: o.useStyle, use_search: o.useSearch }).select("id").single();
  if (!error) return { ok: true, id: data.id };
  if (error.code !== UNIQUE_VIOLATION) throw error;
  const running = await supabase.from("agent_runs").select("id").eq("user_id", userId).eq("status", "running").maybeSingle();
  return { ok: false, reason: "already_running", id: running.data?.id ?? null };
}

export async function finishRun(supabase: Supabase, userId: string, id: string, view: AgentRunView, now: Date): Promise<void> {
  const { error } = await supabase
    .from("agent_runs")
    .update({ status: "done", result: view as unknown as never, finished_at: now.toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("status", "running");
  if (error) throw error;
}

export async function failRun(supabase: Supabase, userId: string, id: string, errorCode: string, now: Date): Promise<void> {
  const { error } = await supabase
    .from("agent_runs")
    .update({ status: "failed", error_code: errorCode, finished_at: now.toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("status", "running");
  if (error) throw error;
}

export async function getRun(supabase: Supabase, userId: string, id: string, now: Date): Promise<StoredRun | null> {
  await sweepStaleRuns(supabase, userId, now);
  const { data, error } = await supabase.from("agent_runs").select("id,status,result,error_code,created_at").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { id: data.id, status: data.status, result: data.result as unknown as AgentRunView | null, errorCode: data.error_code, createdAt: data.created_at };
}

/** Runs started since `sinceIso`, for the rate limit. Counts failed runs too: they cost model calls. */
export async function countRunsSince(supabase: Supabase, userId: string, sinceIso: string): Promise<number> {
  const { count, error } = await supabase.from("agent_runs").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", sinceIso);
  if (error) throw error;
  return count ?? 0;
}
