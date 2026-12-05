import type { ActionResult } from "@/lib/planner/schemas";

/**
 * A readable error for the UI. Validation messages arrive in Zod's pretty format
 * ("✖ message\n  → at field"); keep only the first message, without the field path.
 */
export function errorText(res: Extract<ActionResult<unknown>, { ok: false }>, fallback = "Couldn't save. Try again."): string {
  if (res.error === "unauthenticated") return "You've been signed out. Log in again.";
  if (res.error === "not_found") return "That no longer exists. Reload the page.";
  const first = res.message?.split("\n").find((l) => l.trim().startsWith("✖")) ?? res.message?.split("\n")[0];
  const clean = first?.replace(/^\s*✖\s*/, "").replace(/\s*→ at .*$/, "").trim();
  return clean || fallback;
}
