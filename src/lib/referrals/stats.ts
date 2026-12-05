// Funnel counts and today's due list. Pure: `now` and the user's time zone are passed in.
import { localDateOf } from "../planner/time";
import type { NextActionKind, Stage } from "./types";

export type Funnel = {
  /** Asks past "To contact". */
  contacted: number;
  connecting: number;
  asked: number;
  replied: number;
  referred: number;
  /** Declined + no reply, shown apart like Rejected. */
  noReply: number;
  closed: number;
  planned: number;
};

export function funnel(asks: readonly { stage: Stage }[]): Funnel {
  const f: Funnel = { contacted: 0, connecting: 0, asked: 0, replied: 0, referred: 0, noReply: 0, closed: 0, planned: 0 };
  for (const { stage } of asks) {
    switch (stage) {
      case "planned":
        f.planned++;
        continue;
      case "request_sent":
      case "connected":
        f.connecting++;
        break;
      case "asked":
        f.asked++;
        break;
      case "replied":
        f.replied++;
        break;
      case "referred":
        f.referred++;
        break;
      case "declined":
      case "no_reply":
        f.noReply++;
        break;
      case "closed":
        f.closed++;
        break;
    }
    f.contacted++;
  }
  return f;
}

export type DueItem<T> = T & { overdue: boolean };

/**
 * Asks whose next action falls on or before today in the user's time zone, oldest first.
 * `overdue` marks ones from an earlier local day.
 */
export function dueToday<T extends { next_action_at: string | null; next_action_kind: NextActionKind | null }>(
  asks: readonly T[],
  now: Date,
  timeZone: string,
): DueItem<T>[] {
  const today = localDateOf(now, timeZone);
  return asks
    .filter((a): a is T & { next_action_at: string } => !!a.next_action_at && !!a.next_action_kind)
    .map((a) => ({ a, day: localDateOf(new Date(a.next_action_at), timeZone) }))
    .filter(({ day }) => day <= today)
    .sort((x, y) => x.a.next_action_at.localeCompare(y.a.next_action_at))
    .map(({ a, day }) => ({ ...a, overdue: day < today }));
}

export const NEXT_ACTION_LABEL: Record<NextActionKind, string> = {
  check_accept: "Check if they accepted",
  follow_up: "Follow up",
  suggest_no_reply: "Still no reply?",
  thank_you: "Say thanks",
};
