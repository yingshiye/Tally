// The referral ask stage machine. Pure: no clock, no database — `now` is passed in.
//
// Pipeline (4 dots, like applications): Connecting → Asked → Replied → Referred.
// Declined, no reply and closed (someone else referred you) sit apart, like Rejected.
import type { AskState, NextActionKind, ReferralMethod, Stage } from "./types";

/** Days to wait for an accepted connection or a reply before nudging. */
export const CHECK_ACCEPT_DAYS = 7;
export const FOLLOW_UP_DAYS = 7;
/** One polite follow-up, then suggest "No reply". */
export const MAX_FOLLOW_UPS = 1;

const DAY_MS = 86_400_000;

export const OPEN_STAGES: readonly Stage[] = ["planned", "request_sent", "connected", "asked", "replied"];
export const OFF_PIPELINE_STAGES: readonly Stage[] = ["declined", "no_reply", "closed"];

export const STAGE_LABEL: Record<Stage, string> = {
  planned: "To contact",
  request_sent: "Request sent",
  connected: "Connected",
  asked: "Asked",
  replied: "Replied",
  referred: "Referred",
  declined: "Declined",
  no_reply: "No reply",
  closed: "Closed",
};

export function isOpen(stage: Stage): boolean {
  return OPEN_STAGES.includes(stage);
}

export function isOffPipeline(stage: Stage): boolean {
  return OFF_PIPELINE_STAGES.includes(stage);
}

/** How many of the 4 pipeline dots are filled. Off-pipeline stages fill none. */
export function pipelineDots(stage: Stage): number {
  switch (stage) {
    case "request_sent":
    case "connected":
      return 1;
    case "asked":
      return 2;
    case "replied":
      return 3;
    case "referred":
      return 4;
    default:
      return 0;
  }
}

export type AskEvent =
  | { type: "request_sent" }
  | { type: "accepted" }
  | { type: "ask_sent" }
  | { type: "follow_up_sent" }
  | { type: "replied" }
  | { type: "referred"; method: ReferralMethod }
  | { type: "thank_you_sent" }
  | { type: "declined" }
  | { type: "confirm_no_reply" }
  | { type: "reopen" }
  | { type: "close" };

export type TransitionResult = { ok: true; next: AskState } | { ok: false; reason: string };

const ALLOWED_FROM: Record<AskEvent["type"], readonly Stage[]> = {
  request_sent: ["planned"],
  accepted: ["request_sent"],
  ask_sent: ["planned", "request_sent", "connected"],
  follow_up_sent: ["asked"],
  replied: ["request_sent", "connected", "asked"],
  referred: ["connected", "asked", "replied"],
  thank_you_sent: ["referred"],
  declined: ["request_sent", "connected", "asked", "replied"],
  confirm_no_reply: ["request_sent", "asked"],
  reopen: ["declined", "no_reply", "closed"],
  close: ["planned", "request_sent", "connected", "asked", "replied"],
};

const at = (now: Date, days: number) => new Date(now.getTime() + days * DAY_MS).toISOString();

function due(kind: NextActionKind, iso: string) {
  return { next_action_kind: kind, next_action_at: iso };
}
const noAction = { next_action_kind: null, next_action_at: null } as const;

/** Apply one event to an ask. Returns the full next state, or why the event doesn't apply. */
export function transition(ask: AskState, event: AskEvent, now: Date): TransitionResult {
  if (!ALLOWED_FROM[event.type].includes(ask.stage)) {
    return { ok: false, reason: `Can't ${event.type.replace(/_/g, " ")} from ${STAGE_LABEL[ask.stage]}` };
  }
  const nowIso = now.toISOString();

  switch (event.type) {
    case "request_sent":
      return ok({ ...ask, stage: "request_sent", last_contacted_at: nowIso, ...due("check_accept", at(now, CHECK_ACCEPT_DAYS)) });
    case "accepted":
      return ok({ ...ask, stage: "connected", ...noAction });
    case "ask_sent":
      return ok({
        ...ask,
        stage: "asked",
        follow_up_count: 0,
        last_contacted_at: nowIso,
        ...due("follow_up", at(now, FOLLOW_UP_DAYS)),
      });
    case "follow_up_sent": {
      if (ask.follow_up_count >= MAX_FOLLOW_UPS) {
        return { ok: false, reason: "You've already followed up. Mark it as no reply or wait." };
      }
      const count = ask.follow_up_count + 1;
      return ok({
        ...ask,
        follow_up_count: count,
        last_contacted_at: nowIso,
        ...(count >= MAX_FOLLOW_UPS
          ? due("suggest_no_reply", at(now, FOLLOW_UP_DAYS))
          : due("follow_up", at(now, FOLLOW_UP_DAYS))),
      });
    }
    case "replied":
      return ok({ ...ask, stage: "replied", ...noAction });
    case "referred":
      return ok({
        ...ask,
        stage: "referred",
        referral_method: event.method,
        referred_at: nowIso,
        ...due("thank_you", nowIso),
      });
    case "thank_you_sent":
      if (ask.next_action_kind !== "thank_you") return { ok: false, reason: "You've already thanked them" };
      return ok({ ...ask, last_contacted_at: nowIso, ...noAction });
    case "declined":
      return ok({ ...ask, stage: "declined", ...noAction });
    case "confirm_no_reply":
      return ok({ ...ask, stage: "no_reply", ...noAction });
    case "reopen":
      return ok({
        ...ask,
        stage: ask.last_contacted_at ? "connected" : "planned",
        follow_up_count: 0,
        referral_method: null,
        referred_at: null,
        ...noAction,
      });
    case "close":
      return ok({ ...ask, stage: "closed", ...noAction });
  }
}

function ok(next: AskState): TransitionResult {
  return { ok: true, next };
}

/** Which planner goal an event counts toward, if any. */
export function goalKeyFor(prevStage: Stage, event: AskEvent): "connections" | "followups" | null {
  if (event.type === "request_sent") return "connections";
  if (event.type === "ask_sent" && prevStage === "planned") return "connections";
  if (event.type === "follow_up_sent" || event.type === "thank_you_sent") return "followups";
  return null;
}

/** The message kind an event sends, if it sends one. */
export function messageKindFor(event: AskEvent): "connection_note" | "ask" | "follow_up" | "thank_you" | null {
  switch (event.type) {
    case "request_sent":
      return "connection_note";
    case "ask_sent":
      return "ask";
    case "follow_up_sent":
      return "follow_up";
    case "thank_you_sent":
      return "thank_you";
    default:
      return null;
  }
}

/** Once one person refers you, the other open asks for that role can be closed. */
export function siblingsToClose<T extends { id: string; application_id: string; stage: Stage }>(
  asks: readonly T[],
  referred: { id: string; application_id: string },
): T[] {
  return asks.filter((a) => a.application_id === referred.application_id && a.id !== referred.id && isOpen(a.stage));
}
