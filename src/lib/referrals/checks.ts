// Per-channel length limits and the composer checklist. Pure.
//
// LinkedIn limits (they change; these are the current published figures): a connection note is
// 200 characters on free accounts and 300 on Premium; an InMail body is about 1,900. A normal
// message has no hard cap, but asks under 100 words get more replies, so 600 is a soft limit.
import type { Channel } from "./types";

export const CONNECTION_NOTE_FREE = 200;
export const CONNECTION_NOTE_PREMIUM = 300;
export const MESSAGE_SOFT_LIMIT = 600;
export const INMAIL_LIMIT = 1900;
export const EMAIL_LIMIT = 2000; // the stored body limit
export const MAX_ASK_WORDS = 100;

export function limitFor(channel: Channel, opts: { premium?: boolean } = {}): number {
  switch (channel) {
    case "connection_note":
      return opts.premium ? CONNECTION_NOTE_PREMIUM : CONNECTION_NOTE_FREE;
    case "message":
      return MESSAGE_SOFT_LIMIT;
    case "inmail":
      return INMAIL_LIMIT;
    case "email":
      return EMAIL_LIMIT;
  }
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Length as LinkedIn counts it: by code point, so an emoji counts once. */
export function countChars(text: string): number {
  return [...text].length;
}

export type CheckId = "names_role" | "short" | "one_ask" | "fits";
export type CheckItem = { id: CheckId; ok: boolean; label: string };
export type MessageCheck = { chars: number; limit: number; words: number; over: boolean; items: CheckItem[] };

export function checkMessage(
  text: string,
  channel: Channel,
  ctx: { premium?: boolean; role?: string | null; jobRef?: string | null } = {},
): MessageCheck {
  const chars = countChars(text);
  const limit = limitFor(channel, ctx);
  const words = countWords(text);
  const lower = text.toLowerCase();
  const namesRole = [ctx.jobRef, ctx.role].some((s) => !!s && !!s.trim() && lower.includes(s.trim().toLowerCase()));
  const questions = (text.match(/\?/g) ?? []).length;
  const over = chars > limit;
  return {
    chars,
    limit,
    words,
    over,
    items: [
      { id: "names_role", ok: namesRole, label: "Names the role or job ID" },
      { id: "short", ok: words <= MAX_ASK_WORDS, label: `Under ${MAX_ASK_WORDS} words (${words})` },
      { id: "one_ask", ok: questions >= 1 && questions <= 2, label: "One clear ask" },
      { id: "fits", ok: !over, label: over ? "Too long for this channel" : "Fits this channel" },
    ],
  };
}
