// What each row offers, from its stage. Pure so the panel, the due box and Today stay consistent.
import { MAX_FOLLOW_UPS, transition, type AskEvent } from "@/lib/referrals/stages";
import type { AskState, MessageKind, Stage } from "@/lib/referrals/types";
import type { ReferralRow } from "@/lib/referrals/server/queries";

export type PrimaryAction =
  | { type: "compose"; kind: MessageKind; label: string }
  | { type: "event"; event: AskEvent; label: string }
  | { type: "referred"; label: string }
  | null;

export function primaryAction(row: ReferralRow): PrimaryAction {
  const a = row.ask;
  switch (a.stage) {
    case "planned":
      return { type: "compose", kind: "connection_note", label: "Write" };
    case "request_sent":
      return { type: "event", event: { type: "accepted" }, label: "Accepted" };
    case "connected":
      return { type: "compose", kind: "ask", label: "Ask" };
    case "asked":
      return a.follow_up_count < MAX_FOLLOW_UPS
        ? { type: "compose", kind: "follow_up", label: "Follow up" }
        : { type: "event", event: { type: "confirm_no_reply" }, label: "No reply" };
    case "replied":
      return { type: "referred", label: "Referred" };
    case "referred":
      return a.next_action_kind === "thank_you" ? { type: "compose", kind: "thank_you", label: "Thank" } : null;
    case "declined":
    case "no_reply":
    case "closed":
      return { type: "event", event: { type: "reopen" }, label: "Reopen" };
  }
}

export type MenuAction = { key: string; label: string; event?: AskEvent; referred?: true; destructive?: boolean };

const MENU: { key: string; label: string; event?: AskEvent; referred?: true }[] = [
  { key: "replied", label: "They replied", event: { type: "replied" } },
  { key: "referred", label: "They referred me…", referred: true },
  { key: "declined", label: "They said no", event: { type: "declined" } },
  { key: "no_reply", label: "Mark as no reply", event: { type: "confirm_no_reply" } },
  { key: "close", label: "Close (referred by someone else)", event: { type: "close" } },
];

function stateOf(row: ReferralRow): AskState {
  const a = row.ask;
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

/** Stage changes valid right now, minus whatever the primary button already does. */
export function menuActions(row: ReferralRow): MenuAction[] {
  const primary = primaryAction(row);
  const state = stateOf(row);
  const probe = new Date(0);
  return MENU.filter((m) => {
    const event: AskEvent = m.referred ? { type: "referred", method: "portal" } : m.event!;
    if (!transition(state, event, probe).ok) return false;
    if (primary?.type === "event" && primary.event.type === event.type) return false;
    if (primary?.type === "referred" && m.referred) return false;
    return true;
  });
}

/** The event that "Mark as sent" records for a message kind. */
export function sendEventFor(kind: MessageKind, stage: Stage): AskEvent {
  switch (kind) {
    case "connection_note":
      return { type: "request_sent" };
    case "ask":
      return { type: "ask_sent" };
    case "follow_up":
      return { type: "follow_up_sent" };
    case "thank_you":
      return stage === "referred" ? { type: "thank_you_sent" } : { type: "ask_sent" };
  }
}

/** "Maya Chen" → "MC". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export const STAGE_DOT: Record<number, string> = { 1: "bg-info", 2: "bg-primary", 3: "bg-warning", 4: "bg-success" };
