// Message templates with {{variable}} placeholders. Built-in templates live here; your own are stored
// in referral_templates. Rendering never invents text: a variable with no value stays visible and is
// reported as missing.
import type { MessageKind } from "./types";

export const TEMPLATE_VARS = ["first_name", "company", "role", "job_id", "job_url", "school", "hook", "my_name"] as const;
export type TemplateVar = (typeof TEMPLATE_VARS)[number];
export type TemplateVars = Partial<Record<TemplateVar, string | null | undefined>>;

export type BuiltInTemplate = { id: string; name: string; kind: MessageKind; body: string };

export const BUILT_IN_TEMPLATES: readonly BuiltInTemplate[] = [
  {
    id: "builtin-connect",
    name: "Connect",
    kind: "connection_note",
    body: "Hi {{first_name}}, {{school}} student applying to {{company}}'s {{role}} role. {{hook}} Would love to connect!",
  },
  {
    id: "builtin-ask",
    name: "Referral ask",
    kind: "ask",
    body:
      "Hi {{first_name}}, thanks for connecting! I'm applying to {{company}}'s {{role}} role ({{job_id}}). {{hook}} " +
      "Would you be open to referring me? Happy to send my resume.\n{{my_name}}",
  },
  {
    id: "builtin-follow-up",
    name: "Follow-up",
    kind: "follow_up",
    body:
      "Hi {{first_name}}, following up on the {{role}} role ({{job_id}}). No pressure at all. " +
      "If a referral isn't possible, any advice on the team?",
  },
  {
    id: "builtin-thank-you",
    name: "Thank you",
    kind: "thank_you",
    body:
      "Hi {{first_name}}, thank you so much for referring me for the {{role}} role at {{company}}! " +
      "I'll keep you posted.",
  },
];

const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;

export type Rendered = { text: string; missing: string[] };

/**
 * Fill {{variables}}. Missing or unknown variables are left in place (so you can see them) and
 * listed once each in `missing`. Whitespace left by an empty sentence is tidied.
 */
export function renderTemplate(body: string, vars: TemplateVars): Rendered {
  const missing: string[] = [];
  const text = body.replace(PLACEHOLDER, (whole, name: string) => {
    const value = (TEMPLATE_VARS as readonly string[]).includes(name) ? vars[name as TemplateVar] : undefined;
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed) {
      if (!missing.includes(name)) missing.push(name);
      return whole;
    }
    return trimmed;
  });
  return { text: text.replace(/[ \t]{2,}/g, " ").replace(/ +\n/g, "\n").trim(), missing };
}

/** "We both went to State U" → "We both went to State U." so it reads as its own sentence in a template. */
export function asSentence(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  return /[.!?)"'’]$/.test(t) ? t : `${t}.`;
}

/** The first name from a full name, for {{first_name}}. */
export function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

export function templatesForKind(kind: MessageKind): BuiltInTemplate[] {
  return BUILT_IN_TEMPLATES.filter((t) => t.kind === kind);
}
