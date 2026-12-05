// Referral asks grouped by application, for the Applications page (hold chip, edit dialog section).
import type { Supabase } from "@/lib/planner/server/context";
import type { ApplicationAsk } from "../hold";

export async function loadApplicationAsks(supabase: Supabase, userId: string): Promise<Record<string, ApplicationAsk[]>> {
  const [asks, contacts] = await Promise.all([
    supabase
      .from("referral_asks")
      .select("id,application_id,contact_id,stage,referral_method,referred_at,next_action_kind,next_action_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    supabase.from("referral_contacts").select("id,full_name").eq("user_id", userId),
  ]);
  if (asks.error) throw asks.error;
  if (contacts.error) throw contacts.error;

  const nameById = new Map((contacts.data ?? []).map((c) => [c.id, c.full_name]));
  const byApp: Record<string, ApplicationAsk[]> = {};
  for (const a of asks.data ?? []) {
    (byApp[a.application_id] ??= []).push({
      id: a.id,
      stage: a.stage,
      referral_method: a.referral_method,
      referred_at: a.referred_at,
      next_action_kind: a.next_action_kind,
      next_action_at: a.next_action_at,
      contact_name: nameById.get(a.contact_id) ?? "",
    });
  }
  return byApp;
}
