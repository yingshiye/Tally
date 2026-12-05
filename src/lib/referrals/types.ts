// Referrals domain vocabulary. Mirrors the check constraints in
// supabase/migrations/20261205090000_create_referrals.sql.
import type * as Db from "../../types/supabase";

export const RELATIONSHIPS = ["alumni", "coworker", "friend", "recruiter", "hiring_manager", "cold"] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const STAGES = [
  "planned",
  "request_sent",
  "connected",
  "asked",
  "replied",
  "referred",
  "declined",
  "no_reply",
  "closed",
] as const;
export type Stage = (typeof STAGES)[number];

export const METHODS = ["portal", "link", "name_on_form"] as const;
export type ReferralMethod = (typeof METHODS)[number];

export const NEXT_ACTION_KINDS = ["check_accept", "follow_up", "suggest_no_reply", "thank_you"] as const;
export type NextActionKind = (typeof NEXT_ACTION_KINDS)[number];

export const MESSAGE_KINDS = ["connection_note", "ask", "follow_up", "thank_you"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const CHANNELS = ["connection_note", "message", "inmail", "email"] as const;
export type Channel = (typeof CHANNELS)[number];

/** The parts of a referral_asks row that the stage machine reads and writes. */
export type AskState = {
  stage: Stage;
  referral_method: ReferralMethod | null;
  follow_up_count: number;
  next_action_at: string | null;
  next_action_kind: NextActionKind | null;
  last_contacted_at: string | null;
  referred_at: string | null;
};

// Compile-time check that these lists match the database row types in src/types/supabase.ts.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const inSync: [
  Same<Relationship, Db.ReferralRelationship>,
  Same<Stage, Db.ReferralStage>,
  Same<ReferralMethod, Db.ReferralMethod>,
  Same<NextActionKind, Db.ReferralNextActionKind>,
  Same<MessageKind, Db.ReferralMessageKind>,
  Same<Channel, Db.ReferralChannel>,
] = [true, true, true, true, true, true];
void inSync;

export const RELATIONSHIP_LABEL: Record<Relationship, string> = {
  alumni: "Alumni",
  coworker: "Ex-coworker",
  friend: "Friend",
  recruiter: "Recruiter",
  hiring_manager: "Hiring manager",
  cold: "Cold",
};
