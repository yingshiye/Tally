"use server";
// Referrals mutations. Each one: authenticate -> validate (Zod) -> apply pure rules -> write -> revalidate.
// Nothing here talks to LinkedIn: you send messages yourself and record that you did.
import { revalidatePath } from "next/cache";
import { dbFail, fail, ok, withAction, type Ctx } from "@/lib/planner/server/context";
import { getGoals } from "@/lib/planner/server/queries";
import type { ActionResult } from "@/lib/planner/schemas";
import { localDateOf } from "@/lib/planner/time";
import type { Tables } from "@/types/supabase";
import * as S from "../schemas";
import type { StyleExample } from "../style";
import { loadStyleExamples } from "./style-examples";
import { z } from "zod";
import { goalKeyFor, messageKindFor, siblingsToClose, transition, type AskEvent } from "../stages";
import type { AskState } from "../types";

function refresh() {
  revalidatePath("/referrals");
  revalidatePath("/dashboard");
  revalidatePath("/today");
}

type NewRole = { company: string; role: string; jobRef: string | null; jobUrl: string | null };

/** A role you want a referral for stays Wishlist until someone refers you. */
async function createWishlistRole(ctx: Ctx, r: NewRole): Promise<string | ActionResult<never>> {
  const { data, error } = await ctx.supabase
    .from("applications")
    .insert({ user_id: ctx.userId, company: r.company, role: r.role, status: "wishlist", job_ref: r.jobRef, job_url: r.jobUrl })
    .select("id")
    .single();
  if (error) return dbFail("referrals: create role", error);
  return data.id;
}

async function ownsApplication(ctx: Ctx, id: string): Promise<boolean> {
  const { data } = await ctx.supabase.from("applications").select("id").eq("id", id).eq("user_id", ctx.userId).maybeSingle();
  return !!data;
}

async function insertAsk(ctx: Ctx, contactId: string, applicationId: string) {
  const { data, error } = await ctx.supabase
    .from("referral_asks")
    .insert({ user_id: ctx.userId, contact_id: contactId, application_id: applicationId })
    .select("id")
    .single();
  if (error?.code === "23505") return fail("invalid_input", { message: "You're already tracking this person for that role" });
  if (error) return dbFail("referrals: create ask", error);
  return ok({ askId: data.id });
}

// ─── people ──────────────────────────────────────────────────────────────────
export async function createReferralContact(raw: unknown) {
  return withAction(S.createContactInputSchema, raw, async (ctx, i) => {
    let applicationId = i.applicationId ?? null;
    if (applicationId && !(await ownsApplication(ctx, applicationId))) return fail("not_found");

    const { data: contact, error } = await ctx.supabase
      .from("referral_contacts")
      .insert({
        user_id: ctx.userId,
        full_name: i.fullName,
        company: i.company,
        title: i.title,
        linkedin_url: i.linkedinUrl,
        relationship: i.relationship,
        hook: i.hook,
        notes: i.notes,
      })
      .select("id")
      .single();
    if (error?.code === "23505") return fail("invalid_input", { message: "You've already added this LinkedIn profile" });
    if (error) return dbFail("referrals: create contact", error);

    if (i.newRole) {
      const id = await createWishlistRole(ctx, i.newRole);
      if (typeof id !== "string") return id;
      applicationId = id;
    }
    let askId: string | null = null;
    if (applicationId) {
      const r = await insertAsk(ctx, contact.id, applicationId);
      if (!r.ok) return r;
      askId = r.data.askId;
    }
    refresh();
    return ok({ contactId: contact.id, askId });
  });
}

export async function updateReferralContact(raw: unknown) {
  return withAction(S.updateContactInputSchema, raw, async (ctx, i) => {
    const { data, error } = await ctx.supabase
      .from("referral_contacts")
      .update({
        full_name: i.fullName,
        company: i.company,
        title: i.title,
        linkedin_url: i.linkedinUrl,
        relationship: i.relationship,
        hook: i.hook,
        notes: i.notes,
      })
      .eq("id", i.id)
      .eq("user_id", ctx.userId)
      .select("id");
    if (error?.code === "23505") return fail("invalid_input", { message: "You've already added this LinkedIn profile" });
    if (error) return dbFail("referrals: update contact", error);
    if (!data.length) return fail("not_found");
    refresh();
    return ok(null);
  });
}

/** Deletes the person and, through the foreign keys, their asks and message history. */
export async function deleteReferralContact(raw: unknown) {
  return withAction(S.idInputSchema, raw, async (ctx, { id }) => {
    const { error } = await ctx.supabase.from("referral_contacts").delete().eq("id", id).eq("user_id", ctx.userId);
    if (error) return dbFail("referrals: delete contact", error);
    refresh();
    return ok(null);
  });
}

// ─── asks ────────────────────────────────────────────────────────────────────
export async function createReferralAsk(raw: unknown) {
  return withAction(S.createAskInputSchema, raw, async (ctx, i) => {
    const { data: contact } = await ctx.supabase.from("referral_contacts").select("id").eq("id", i.contactId).eq("user_id", ctx.userId).maybeSingle();
    if (!contact) return fail("not_found");
    let applicationId = i.applicationId ?? null;
    if (applicationId && !(await ownsApplication(ctx, applicationId))) return fail("not_found");
    if (i.newRole) {
      const id = await createWishlistRole(ctx, i.newRole);
      if (typeof id !== "string") return id;
      applicationId = id;
    }
    const r = await insertAsk(ctx, contact.id, applicationId!);
    if (r.ok) refresh();
    return r;
  });
}

export async function deleteReferralAsk(raw: unknown) {
  return withAction(S.idInputSchema, raw, async (ctx, { id }) => {
    const { error } = await ctx.supabase.from("referral_asks").delete().eq("id", id).eq("user_id", ctx.userId);
    if (error) return dbFail("referrals: delete ask", error);
    refresh();
    return ok(null);
  });
}

type AskRow = Tables<"referral_asks">;

function stateOf(a: AskRow): AskState {
  return {
    stage: a.stage,
    referral_method: a.referral_method,
    follow_up_count: a.follow_up_count,
    next_action_at: a.next_action_at,
    next_action_kind: a.next_action_kind,
    last_contacted_at: a.last_contacted_at,
    referred_at: a.referred_at,
  };
}

/** Apply one event and write it only if the ask hasn't changed under us (same stage and count). */
async function applyEvent(ctx: Ctx, ask: AskRow, event: AskEvent): Promise<ActionResult<AskState>> {
  const t = transition(stateOf(ask), event, ctx.now);
  if (!t.ok) return fail("invalid_input", { message: t.reason });
  const { data, error } = await ctx.supabase
    .from("referral_asks")
    .update(t.next)
    .eq("id", ask.id)
    .eq("user_id", ctx.userId)
    .eq("stage", ask.stage)
    .eq("follow_up_count", ask.follow_up_count)
    .select("id");
  if (error) return dbFail("referrals: update ask", error);
  if (!data.length) return fail("invalid_input", { message: "This changed in another tab. Reload and try again." });
  return ok(t.next);
}

/** Add one to a planner goal for today, in the user's time zone, if that goal is still active. */
async function bumpGoal(ctx: Ctx, goalKey: "connections" | "followups") {
  try {
    const prefs = await ctx.prefs();
    const active = await getGoals(ctx.supabase, ctx.userId, prefs);
    if (!active.some((g) => g.key === goalKey)) return;
    const date = localDateOf(ctx.now, prefs.timezone);
    const { data: row } = await ctx.supabase
      .from("planner_goal_logs")
      .select("count")
      .eq("user_id", ctx.userId)
      .eq("goal_key", goalKey)
      .eq("local_date", date)
      .maybeSingle();
    const { error } = await ctx.supabase
      .from("planner_goal_logs")
      .upsert({ user_id: ctx.userId, goal_key: goalKey, local_date: date, count: (row?.count ?? 0) + 1 });
    if (error) console.error("referrals: goal log", error);
  } catch (e) {
    // Goal counting is a bonus; never fail the user's action over it.
    console.error("referrals: goal log", e);
  }
}

export type SiblingAsk = { id: string; contactName: string };

export async function recordAskEvent(raw: unknown) {
  return withAction(S.recordAskEventInputSchema, raw, async (ctx, i) => {
    const { data: ask } = await ctx.supabase.from("referral_asks").select("*").eq("id", i.askId).eq("user_id", ctx.userId).maybeSingle();
    if (!ask) return fail("not_found");

    const applied = await applyEvent(ctx, ask, i.event);
    if (!applied.ok) return applied;

    const kind = messageKindFor(i.event);
    if (kind && i.message) {
      const { error } = await ctx.supabase.from("referral_messages").insert({
        user_id: ctx.userId,
        ask_id: ask.id,
        kind,
        channel: i.message.channel,
        body: i.message.body,
        source: i.message.source,
        sent_at: ctx.now.toISOString(),
      });
      if (error) console.error("referrals: message history", error);
    }

    const goalKey = goalKeyFor(ask.stage, i.event);
    if (goalKey) await bumpGoal(ctx, goalKey);

    let siblings: SiblingAsk[] = [];
    if (i.event.type === "referred") {
      const { data: others } = await ctx.supabase
        .from("referral_asks")
        .select("id,application_id,stage,contact_id")
        .eq("user_id", ctx.userId)
        .eq("application_id", ask.application_id);
      const open = siblingsToClose(others ?? [], ask);
      if (open.length) {
        const { data: people } = await ctx.supabase
          .from("referral_contacts")
          .select("id,full_name")
          .in("id", open.map((o) => o.contact_id));
        const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name]));
        siblings = open.map((o) => ({ id: o.id, contactName: nameOf.get(o.contact_id) ?? "" }));
      }
    }

    refresh();
    return ok({ state: applied.data, siblings });
  });
}

/** Close other open asks for a role once someone has referred you. */
export async function closeReferralAsks(raw: unknown) {
  return withAction(S.closeAsksInputSchema, raw, async (ctx, { askIds }) => {
    const { data: asks, error } = await ctx.supabase.from("referral_asks").select("*").eq("user_id", ctx.userId).in("id", askIds);
    if (error) return dbFail("referrals: load asks to close", error);
    let closed = 0;
    for (const ask of asks ?? []) {
      const r = await applyEvent(ctx, ask, { type: "close" });
      if (r.ok) closed++;
    }
    refresh();
    return ok({ closed });
  });
}

// ─── roles ───────────────────────────────────────────────────────────────────
/** Save the JD on a role, so referral drafts can be written from it. */
export async function saveRoleJobDescription(raw: unknown) {
  return withAction(S.saveJobDescriptionInputSchema, raw, async (ctx, i) => {
    const { data, error } = await ctx.supabase
      .from("applications")
      .update({ job_description: i.jobDescription })
      .eq("id", i.applicationId)
      .eq("user_id", ctx.userId)
      .select("id");
    if (error) return dbFail("referrals: save JD", error);
    if (!data?.length) return fail("not_found");
    refresh();
    return ok({ saved: true });
  });
}

/** The redacted copies of your sent messages that "Match my writing style" would send to the model. */
export async function getStyleExamples(raw: unknown = {}) {
  return withAction(z.object({}), raw, async (ctx) => {
    try {
      const examples: StyleExample[] = await loadStyleExamples(ctx.supabase, ctx.userId);
      return ok({ examples });
    } catch (e) {
      return dbFail("referrals: style examples", e as never);
    }
  });
}
