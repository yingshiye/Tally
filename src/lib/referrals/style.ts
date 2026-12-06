// Style memory for AI drafts: pick messages you really wrote and turn them into voice examples. Pure.
//
// A sent message only counts as your voice if you changed enough of what it started from. `source`
// can't tell us that (an edited AI draft stays 'ai'; filling one blank in a template makes it
// 'manual'), so the caller passes the text each message started from (`bases`) and we compare words.
// Examples are redacted so another person's name, company and role never reach the prompt.
import { MESSAGE_KINDS, type MessageKind } from "./types";

/** Share of a message's words that must be new, compared with what it started from, to count as yours. */
export const MIN_EDITED_SHARE = 0.2;
export const MAX_EXAMPLES = 4;
export const MAX_EXAMPLES_PER_KIND = 2;
/** Total characters of examples in a prompt. Keeps room for the job description and resume facts. */
export const MAX_EXAMPLE_CHARS = 1_500;
const MIN_EXAMPLE_CHARS = 20;

export type SentMessage = {
  kind: MessageKind;
  body: string;
  source: "template" | "ai" | "manual";
  sentAt: string;
  /**
   * What this message started from: the AI drafts saved for the same ask and kind (source 'ai'), or the
   * built-in templates filled in for it (source 'manual'). Empty means nothing to compare against.
   */
  bases: readonly string[];
  /** Who it was sent to and for which role, so they can be removed from the example. */
  context: { personName: string; personCompany: string | null; company: string; role: string; jobRef: string | null };
};

export type StyleExample = { kind: MessageKind; text: string };

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** Share of `text`'s words that don't appear in the closest of `bases`. 1 when there is no base. */
export function editedShare(text: string, bases: readonly string[]): number {
  const own = words(text);
  if (own.length === 0) return 0;
  let best = 1;
  for (const base of bases) {
    const known = new Set(words(base));
    const fresh = own.filter((w) => !known.has(w)).length / own.length;
    best = Math.min(best, fresh);
  }
  return best;
}

/** Is this sent message mostly your own writing? */
export function isOwnVoice(m: SentMessage, minShare = MIN_EDITED_SHARE): boolean {
  if (m.source === "template") return false;
  if (m.bases.length === 0) return m.source === "manual"; // typed from scratch; an AI draft we can't find is unknown
  return editedShare(m.body, m.bases) >= minShare;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace the recipient, their company, the role and the job ID with neutral markers. */
export function redact(text: string, c: SentMessage["context"]): string {
  const first = c.personName.trim().split(/\s+/)[0] ?? "";
  const targets: [string | null, string][] = [
    [c.personName, "<name>"],
    [first, "<name>"],
    [c.personCompany, "<company>"],
    [c.company, "<company>"],
    [c.role, "<role>"],
    [c.jobRef, "<job id>"],
  ];
  // Longest first, so "Software Engineer Intern" goes before a shorter name inside it.
  const usable = targets.filter((t): t is [string, string] => !!t[0] && t[0].trim().length >= 2).sort((a, b) => b[0].length - a[0].length);
  let out = text;
  for (const [value, marker] of usable) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(value.trim())}(?![\\p{L}\\p{N}])`, "giu"), marker);
  }
  return out;
}

/**
 * Pick up to `total` examples: your own newest messages, one of each kind before a second of any, redacted,
 * with duplicates and unfinished messages left out, within a character budget.
 */
export function selectExamples(
  messages: readonly SentMessage[],
  opts: { total?: number; perKind?: number; maxChars?: number; minShare?: number } = {},
): StyleExample[] {
  const { total = MAX_EXAMPLES, perKind = MAX_EXAMPLES_PER_KIND, maxChars = MAX_EXAMPLE_CHARS, minShare = MIN_EDITED_SHARE } = opts;
  const seen = new Set<string>();
  const byKind = new Map<MessageKind, StyleExample[]>();
  for (const m of [...messages].sort((a, b) => b.sentAt.localeCompare(a.sentAt))) {
    if (!isOwnVoice(m, minShare)) continue;
    const text = redact(m.body.trim(), m.context);
    if (text.length < MIN_EXAMPLE_CHARS || /\{\{|\}\}/.test(text)) continue;
    const key = words(text).join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    const list = byKind.get(m.kind) ?? [];
    if (list.length < perKind) byKind.set(m.kind, [...list, { kind: m.kind, text }]);
  }

  const out: StyleExample[] = [];
  let used = 0;
  for (let round = 0; round < perKind; round++) {
    for (const kind of MESSAGE_KINDS) {
      const ex = byKind.get(kind)?.[round];
      if (!ex || out.length >= total || used + ex.text.length > maxChars) continue;
      out.push(ex);
      used += ex.text.length;
    }
  }
  return out;
}
