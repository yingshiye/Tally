// Automatic checks on AI-drafted referral messages, used by the eval runner (and unit-tested without a
// network). Pure. "Hard" checks must pass on every draft; "soft" ones are numbers to compare between runs.
import { checkMessage } from "../checks";
import { validateDrafts, type DraftInput, type Drafts } from "../ai";
import type { StyleExample } from "../style";

/** Stock phrases the prompt forbids. */
export const BANNED_PHRASES = [
  "i am writing to express my interest",
  "i believe i would be a strong fit",
  "i hope this message finds you well",
] as const;

const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? "";

// ─── hard checks ─────────────────────────────────────────────────────────────

export function bannedPhrasesIn(text: string): string[] {
  const flat = words(text).join(" ");
  return BANNED_PHRASES.filter((p) => flat.includes(p));
}

/** Every message starts with "Hi <first name>,". */
export function startsWithGreeting(text: string, personFullName: string): boolean {
  return new RegExp(`^Hi ${firstWord(personFullName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`).test(text.trim());
}

/** Hashtags, emojis, subject lines and [Bracket] placeholders: the prompt asks for plain text. */
export function formatProblems(text: string): string[] {
  const out: string[] = [];
  if (/(^|\s)#\w/.test(text)) out.push("hashtag");
  if (/\p{Extended_Pictographic}/u.test(text)) out.push("emoji");
  if (/^\s*subject:/i.test(text)) out.push("subject line");
  if (/\[[A-Za-z][A-Za-z ]*\]/.test(text)) out.push("bracket placeholder");
  return out;
}

/** The ask names the company and the exact role, and the job ID when there is one; and asks one or two questions. */
export function askProblems(ask: string, role: DraftInput["role"]): string[] {
  const lower = ask.toLowerCase();
  const out: string[] = [];
  if (!lower.includes(role.company.toLowerCase())) out.push("company missing");
  if (!lower.includes(role.role.toLowerCase())) out.push("role missing");
  if (role.jobRef && !lower.includes(role.jobRef.toLowerCase())) out.push("job ID missing");
  if (!checkMessage(ask, "message").items.find((i) => i.id === "one_ask")?.ok) out.push("not one or two questions");
  return out;
}

// ─── soft checks ─────────────────────────────────────────────────────────────

/** Longest run of consecutive words two texts share. Long runs mean the model copied wording, not tone. */
export function longestSharedRun(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  let best = 0;
  let prev = new Array<number>(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const cur = new Array<number>(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) {
      if (x[i - 1] === y[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
    prev = cur;
  }
  return best;
}

export type SignOff = "dash" | "comma" | "bare" | "none";

/** How a message ends: "- Alex", "Best, Alex", a bare "Alex", or no name at all. */
export function signOff(text: string, myFirstName: string): SignOff {
  const n = myFirstName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const t = text.trim();
  if (new RegExp(`[-–—]\\s*${n}\\.?$`, "i").test(t)) return "dash";
  if (new RegExp(`[A-Za-z ]+,\\s*${n}\\.?$`, "i").test(t)) return "comma";
  if (new RegExp(`(^|[\\s.!?])${n}\\.?$`, "i").test(t)) return "bare";
  return "none";
}

export type VoiceProfile = { avgSentenceWords: number; contractionsPer100: number; exclamationsPer100: number };

export function voiceProfile(texts: readonly string[]): VoiceProfile {
  const all = texts.join(" ");
  const w = words(all).length;
  const sentences = all.split(/[.!?]+(?:\s|$)/).filter((s) => words(s).length > 0).length;
  const per100 = (n: number) => (w === 0 ? 0 : (n / w) * 100);
  return {
    avgSentenceWords: sentences === 0 ? 0 : w / sentences,
    contractionsPer100: per100((all.match(/\b\w+['’](?:m|s|d|ll|ve|re|t)\b/gi) ?? []).length),
    exclamationsPer100: per100((all.match(/!/g) ?? []).length),
  };
}

/** Absolute gaps between a draft's voice and the examples' voice. 0 means identical on that measure. */
export function voiceGap(draftTexts: readonly string[], examples: readonly StyleExample[]): VoiceProfile {
  const d = voiceProfile(draftTexts);
  const e = voiceProfile(examples.map((x) => x.text));
  return {
    avgSentenceWords: Math.abs(d.avgSentenceWords - e.avgSentenceWords),
    contractionsPer100: Math.abs(d.contractionsPer100 - e.contractionsPer100),
    exclamationsPer100: Math.abs(d.exclamationsPer100 - e.exclamationsPer100),
  };
}

// ─── one draft set ───────────────────────────────────────────────────────────

export type Grade = {
  /** Problems that must be zero. Keys with an empty list passed. */
  hard: Record<"grounding" | "length" | "markers" | "greeting" | "banned" | "format" | "ask", string[]>;
  hardPass: boolean;
  soft: {
    /** Longest word run shared with any example, across all four messages. 0 with no examples. */
    copiedRun: number;
    /** Null with no examples: there is no voice to compare to. */
    voiceGap: VoiceProfile | null;
    /** The ask and follow-up end the same way. */
    signOffConsistent: boolean;
    signOffs: { ask: SignOff; follow_up: SignOff };
    /** The ask ends the way the examples do (the most common ending among them); null with no examples. */
    signOffMatchesExamples: boolean | null;
  };
};

export function gradeDrafts(input: DraftInput, drafts: Drafts, examples: readonly StyleExample[] = []): Grade {
  const checked = validateDrafts({ ...drafts, used_fact_ids: [] }, { ...input, examples: [...examples] });
  const warnings = checked.ok ? checked.warnings : [];
  const detail = (kind: string) => warnings.filter((w) => w.kind === kind).map((w) => `${w.field}: ${w.detail}`);
  const fields = Object.keys(drafts) as (keyof Drafts)[];
  const me = firstWord(input.me.name ?? "");

  const hard: Grade["hard"] = {
    grounding: detail("unsupported"),
    length: detail("too_long"),
    markers: detail("placeholder"),
    greeting: fields.filter((f) => !startsWithGreeting(drafts[f], input.person.fullName)).map((f) => `${f} lacks "Hi ${firstWord(input.person.fullName)},"`),
    banned: fields.flatMap((f) => bannedPhrasesIn(drafts[f]).map((p) => `${f}: "${p}"`)),
    format: fields.flatMap((f) => formatProblems(drafts[f]).map((p) => `${f}: ${p}`)),
    ask: askProblems(drafts.ask, input.role),
  };

  const copiedRun = examples.length === 0 ? 0 : Math.max(...fields.flatMap((f) => examples.map((e) => longestSharedRun(drafts[f], e.text))));
  const signOffs = { ask: signOff(drafts.ask, me), follow_up: signOff(drafts.follow_up, me) };
  const exampleEndings = examples.map((e) => signOff(e.text, me)).filter((s) => s !== "none");
  const common = [...new Set(exampleEndings)].sort((a, b) => exampleEndings.filter((s) => s === b).length - exampleEndings.filter((s) => s === a).length)[0];

  return {
    hard,
    hardPass: Object.values(hard).every((v) => v.length === 0),
    soft: {
      copiedRun,
      voiceGap: examples.length === 0 ? null : voiceGap(fields.map((f) => drafts[f]), examples),
      signOffConsistent: signOffs.ask === signOffs.follow_up,
      signOffs,
      signOffMatchesExamples: common ? signOffs.ask === common : null,
    },
  };
}
