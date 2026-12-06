// AI drafting of referral messages: the prompt, the Gemini response schema, and the checks run on
// what comes back. Pure. The model may only use facts from the JD, the person, and your resume; the
// validator flags numbers and names in the output that appear in none of those inputs.
import { z } from "zod";
import { countChars, CONNECTION_NOTE_FREE, CONNECTION_NOTE_PREMIUM, MESSAGE_LIMIT } from "./checks";
import { RELATIONSHIP_LABEL, type Relationship } from "./types";

export const MAX_JD_CHARS_FOR_DRAFT = 12_000;
export const MAX_FACTS_CHARS = 6_000;

export type ResumeFact = { id: string; text: string };

export type DraftInput = {
  jd: string;
  role: { company: string; role: string; jobRef: string | null };
  person: { fullName: string; title: string | null; company: string | null; relationship: Relationship; hook: string | null };
  me: { name: string | null; school: string | null };
  facts: readonly ResumeFact[];
  premium: boolean;
};

/** Keep whole facts, in order, until the character budget runs out. */
export function capFacts(facts: readonly ResumeFact[], budget = MAX_FACTS_CHARS): ResumeFact[] {
  const out: ResumeFact[] = [];
  let used = 0;
  for (const f of facts) {
    const text = f.text.trim();
    if (!text) continue;
    if (used + text.length > budget) break;
    out.push({ id: f.id, text });
    used += text.length;
  }
  return out;
}

export function buildDraftPrompt(input: DraftInput): string {
  const noteLimit = input.premium ? CONNECTION_NOTE_PREMIUM : CONNECTION_NOTE_FREE;
  const facts = capFacts(input.facts)
    .map((f) => `[${f.id}] ${f.text}`)
    .join("\n");
  const p = input.person;
  const firstName = p.fullName.trim().split(/\s+/)[0] || p.fullName;
  return [
    "You write short, warm LinkedIn messages a student sends to ask an employee for a referral.",
    "",
    "Hard rules:",
    "- Use ONLY facts stated in JOB, PERSON, ME and FACTS below. Never invent experience, numbers, names, schools, or shared history.",
    "- If something would be nice to say but isn't in the inputs, leave it out.",
    "- Pick the 1 or 2 FACTS that best match the JOB and mention one of them briefly and concretely.",
    `- Start every message with "Hi ${firstName}," and write like a student messaging a busy engineer: friendly, plain, contractions are fine.`,
    '- Never use stock phrases like "I am writing to express my interest", "I believe I would be a strong fit", or "I hope this message finds you well".',
    `- connection_note: at most ${noteLimit} characters including spaces; mention the shared background if there is one; ends by asking to connect.`,
    `- ask, follow_up, thank_you: each at most ${MESSAGE_LIMIT} characters including spaces. Count carefully; shorter is better.`,
    `- ask: names the company and the exact role${input.role.jobRef ? " and the job ID" : ", plus the job ID if the description states one"}; one reason you fit; one clear question asking if they'd be open to referring you; offers to send a resume.`,
    "- follow_up: 2 or 3 sentences, polite, no guilt; offers an easy out or asks for advice instead.",
    "- thank_you: 2 sentences thanking them for the referral.",
    `- Plain text, first person, no hashtags, no emojis, no subject lines, no placeholders like [Name].${input.me.name ? ` Sign the ask and follow_up with "${input.me.name.split(/\s+/)[0]}".` : ""}`,
    "- used_fact_ids: the ids of the FACTS you used.",
    "",
    "JOB",
    `Company: ${input.role.company}`,
    `Role: ${input.role.role}`,
    input.role.jobRef ? `Job ID: ${input.role.jobRef}` : "Job ID: (none)",
    "Description:",
    input.jd.trim().slice(0, MAX_JD_CHARS_FOR_DRAFT),
    "",
    "PERSON",
    `Name: ${p.fullName}`,
    p.title ? `Title: ${p.title}` : null,
    p.company ? `Company: ${p.company}` : null,
    `Relationship: ${RELATIONSHIP_LABEL[p.relationship]}`,
    p.hook ? `What we have in common: ${p.hook}` : null,
    "",
    "ME",
    input.me.name ? `Name: ${input.me.name}` : null,
    input.me.school ? `School: ${input.me.school}` : null,
    "",
    "FACTS",
    facts || "(none)",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** Gemini `responseSchema` (OpenAPI subset) for structured output. */
export const DRAFT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    connection_note: { type: "string" },
    ask: { type: "string" },
    follow_up: { type: "string" },
    thank_you: { type: "string" },
    used_fact_ids: { type: "array", items: { type: "string" } },
  },
  required: ["connection_note", "ask", "follow_up", "thank_you", "used_fact_ids"],
} as const;

const rawDraftsSchema = z.object({
  connection_note: z.string(),
  ask: z.string(),
  follow_up: z.string(),
  thank_you: z.string(),
  used_fact_ids: z.array(z.string()).default([]),
});

export type Drafts = { connection_note: string; ask: string; follow_up: string; thank_you: string };
export type DraftWarning = { field: keyof Drafts; kind: "too_long" | "unsupported"; detail: string };
export type ValidatedDrafts =
  | { ok: true; drafts: Drafts; usedFactIds: string[]; warnings: DraftWarning[] }
  | { ok: false; error: string };

/** Words that may start a sentence or appear capitalized without being a claim. */
const COMMON_CAPS = new Set([
  "i", "i'm", "i've", "i'd", "i'll", "hi", "hello", "hey", "thanks", "thank", "would", "could", "happy", "no",
  "if", "just", "best", "looking", "following", "really", "and", "but", "it", "it's", "that", "this", "my",
  "your", "you", "would've", "linkedin", "either", "any", "please", "sorry", "also", "since", "as", "the", "a",
  "an", "in", "on", "at", "for", "with", "all", "cheers", "regards", "hope", "again", "totally", "of",
]);

/** Numbers and mid-sentence capitalized words in `text` that never appear in `corpus`. */
export function unsupportedTokens(text: string, corpus: string): string[] {
  const hay = corpus.toLowerCase();
  const found = new Set<string>();
  for (const m of text.matchAll(/\d[\d,.%kK+]*/g)) {
    const num = m[0].replace(/[.,]+$/, "");
    if (num && !hay.includes(num.toLowerCase())) found.add(num);
  }
  for (const m of text.matchAll(/(^|[^.!?\n]\s)([A-Z][A-Za-z'’-]+)/g)) {
    const word = m[2].replace(/['’]s$/, "");
    const lw = word.toLowerCase();
    if (!COMMON_CAPS.has(lw) && !hay.includes(lw)) found.add(word);
  }
  return [...found];
}

/** Check the model's output: shape, per-channel lengths, known fact ids, and unsupported tokens. */
export function validateDrafts(raw: unknown, input: DraftInput): ValidatedDrafts {
  const parsed = rawDraftsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "The AI returned an unexpected shape" };
  const d = parsed.data;
  const drafts: Drafts = {
    connection_note: d.connection_note.trim(),
    ask: d.ask.trim(),
    follow_up: d.follow_up.trim(),
    thank_you: d.thank_you.trim(),
  };
  if (Object.values(drafts).some((v) => !v)) return { ok: false, error: "The AI left a message empty" };

  const warnings: DraftWarning[] = [];
  const noteLimit = input.premium ? CONNECTION_NOTE_PREMIUM : CONNECTION_NOTE_FREE;
  const noteLen = countChars(drafts.connection_note);
  if (noteLen > noteLimit) {
    warnings.push({ field: "connection_note", kind: "too_long", detail: `${noteLen} of ${noteLimit} characters` });
  }
  for (const field of ["ask", "follow_up", "thank_you"] as const) {
    const len = countChars(drafts[field]);
    if (len > MESSAGE_LIMIT) warnings.push({ field, kind: "too_long", detail: `${len} of ${MESSAGE_LIMIT} characters` });
  }

  const corpus = [
    input.jd,
    input.role.company,
    input.role.role,
    input.role.jobRef ?? "",
    input.person.fullName,
    input.person.title ?? "",
    input.person.company ?? "",
    input.person.hook ?? "",
    RELATIONSHIP_LABEL[input.person.relationship],
    input.me.name ?? "",
    input.me.school ?? "",
    ...input.facts.map((f) => f.text),
  ].join("\n");
  for (const field of Object.keys(drafts) as (keyof Drafts)[]) {
    const tokens = unsupportedTokens(drafts[field], corpus);
    if (tokens.length > 0) warnings.push({ field, kind: "unsupported", detail: tokens.join(", ") });
  }

  const known = new Set(input.facts.map((f) => f.id));
  const usedFactIds = [...new Set(d.used_fact_ids)].filter((id) => known.has(id));
  return { ok: true, drafts, usedFactIds, warnings };
}
