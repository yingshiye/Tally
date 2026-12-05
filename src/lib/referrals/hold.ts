// "Waiting for referral" hold on a target role. Many referral portals only credit the referral if the
// employee submits you before you apply, so a role you're seeking a referral for should stay unapplied.
import type { ApplicationStatus } from "../../types/supabase";
import { isOpen } from "./stages";
import type { NextActionKind, ReferralMethod, Stage } from "./types";

export type AskForHold = {
  stage: Stage;
  referral_method: ReferralMethod | null;
  referred_at: string | null;
  contact_name: string;
};

/** One ask as the Applications page sees it. */
export type ApplicationAsk = AskForHold & {
  id: string;
  next_action_kind: NextActionKind | null;
  next_action_at: string | null;
};

export type ReferralHold =
  | { kind: "none" }
  | { kind: "waiting"; count: number; names: string[] }
  | { kind: "referred"; name: string; method: ReferralMethod | null };

/** The hold state of one application, from that application's asks. A referral wins over open asks. */
export function referralHold(asks: readonly AskForHold[]): ReferralHold {
  const referred = asks
    .filter((a) => a.stage === "referred")
    .sort((a, b) => (a.referred_at ?? "").localeCompare(b.referred_at ?? ""));
  if (referred.length > 0) return { kind: "referred", name: referred[0].contact_name, method: referred[0].referral_method };

  const open = asks.filter((a) => isOpen(a.stage));
  if (open.length > 0) return { kind: "waiting", count: open.length, names: open.map((a) => a.contact_name) };
  return { kind: "none" };
}

/**
 * Warning to show before a status change, or null. Moving a role out of Wishlist into the forward
 * pipeline while you're still waiting on a referral can stop the referral from counting.
 */
export function applyGuard(from: ApplicationStatus, to: ApplicationStatus, hold: ReferralHold): string | null {
  if (from !== "wishlist" || to === "wishlist" || to === "rejected") return null;
  if (hold.kind !== "waiting") return null;
  return "Nobody has referred you yet. Applying first can stop a referral from counting.";
}

/** What to do once someone has referred you, by how they did it. */
export function nextStepFor(method: ReferralMethod): string {
  switch (method) {
    case "portal":
      return "Watch for the portal email, then apply from it";
    case "link":
      return "Apply with their referral link";
    case "name_on_form":
      return "Apply and list them as your referrer";
  }
}

/** "Diego Ruiz" → "Diego R." for compact chips. */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}
