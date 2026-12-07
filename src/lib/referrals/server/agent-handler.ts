// POST /api/referrals/agent: the agent prepares drafts for today's referral follow-ups. All behaviour lives here with
// injected dependencies so it can be tested without a network or database.
//
// Rules:
//   - Signed-in users only. Tools read through the user's own RLS-scoped client (see agent-deps.ts).
//   - The agent can only save unsent drafts. Nothing is sent, deleted, or moved to another stage.
//   - Rate-limited from the database: runs are counted by the distinct request_id in ai_calls.
//   - The response carries what happened (stop reason, steps, tool names and outcomes) but never prompts, tool
//     arguments, or raw model errors. Those are never logged either.
import { z } from "zod";
import { checkCaptureLimit, type CaptureLimits } from "@/lib/planner/capture-auth";
import { runAgent, type Model, type RunResult, type StopReason } from "../agent/loop";
import { AGENT_TASK } from "../agent/prompt";
import { buildTools, type AgentDeps, type SavedDraft } from "../agent/tools";

export const MAX_AGENT_BODY_BYTES = 1024;
export const AGENT_LIMITS: CaptureLimits = { perMinute: 2, perDay: 10 };

export const agentRequestSchema = z.object({
  /** Let the agent see examples of messages you sent, to match your voice. Off unless asked. */
  useStyle: z.boolean().default(false),
  /** Let the agent search your whole experience library by meaning. Sends short search phrases to the embedding model. Off unless asked. */
  useSearch: z.boolean().default(false),
});

export type AgentStepView = { index: number; calls: { name: string; outcome: "ok" | "error" | "not_run"; error?: string }[] };

export type AgentRunView = {
  reason: StopReason;
  /** The model's answer, or a one-line account written in code when a limit stopped the run. */
  summary: string;
  drafts: SavedDraft[];
  steps: AgentStepView[];
  toolCalls: number;
  tokens: number;
  elapsedMs: number;
};

/** What the run keeps for the response. Tool arguments are dropped on purpose. */
export function viewOf(result: RunResult, saved: readonly SavedDraft[]): AgentRunView {
  return {
    reason: result.reason,
    summary: result.finalText,
    drafts: [...saved],
    steps: result.steps.map((s) => ({ index: s.index, calls: s.calls.map((c) => ({ name: c.name, outcome: c.outcome, ...(c.error ? { error: c.error } : {}) })) })),
    toolCalls: result.toolCalls,
    tokens: result.tokens,
    elapsedMs: result.elapsedMs,
  };
}

/** One agent run: the tools bound to `deps`, the loop driven by `model`. */
export async function runReferralAgent(deps: AgentDeps, model: (tools: ReturnType<typeof buildTools>["tools"]) => Model): Promise<AgentRunView> {
  const { tools, saved } = buildTools(deps);
  const result = await runAgent({ model: model(tools), tools, task: AGENT_TASK });
  return viewOf(result, saved);
}

export type AgentHandlerDeps = {
  apiKey: string | undefined;
  getUserId: () => Promise<string | null>;
  now: () => Date;
  /** How many distinct agent runs this user made since the given ISO time (from ai_calls). */
  countRunsSince: (userId: string, sinceIso: string) => Promise<number>;
  run: (userId: string, opts: { useStyle: boolean; useSearch: boolean }) => Promise<AgentRunView>;
  limits?: CaptureLimits;
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
const err = (status: number, error: string, message: string, headers?: Record<string, string>) => json(status, { error, message }, headers);

export async function handleAgent(request: Request, deps: AgentHandlerDeps): Promise<Response> {
  const userId = await deps.getUserId();
  if (!userId) return err(401, "unauthenticated", "Your session expired. Sign in again.");
  if (!deps.apiKey) return err(503, "not_configured", "The assistant isn't set up on this server.");

  // The body is optional: an empty POST means defaults.
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return err(400, "invalid_input", "Couldn't read the request.");
  }
  if (new TextEncoder().encode(raw).length > MAX_AGENT_BODY_BYTES) return err(413, "too_large", "Request is too large.");
  let body: unknown = {};
  if (raw.trim()) {
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return err(415, "unsupported_media_type", "Send JSON.");
    try {
      body = JSON.parse(raw);
    } catch {
      return err(400, "invalid_input", "Couldn't read the request.");
    }
  }
  const parsed = agentRequestSchema.safeParse(body);
  if (!parsed.success) return err(400, "invalid_input", "Couldn't read the request.");

  const limits = deps.limits ?? AGENT_LIMITS;
  const now = deps.now();
  try {
    const [minute, day] = await Promise.all([
      deps.countRunsSince(userId, new Date(now.getTime() - 60_000).toISOString()),
      deps.countRunsSince(userId, new Date(now.getTime() - 86_400_000).toISOString()),
    ]);
    const limit = checkCaptureLimit({ lastMinute: minute, lastDay: day }, limits);
    if (!limit.ok) {
      const message = limit.retryAfterSec <= 60 ? "The assistant just ran. Try again in a minute." : "You've used today's assistant runs. Templates still work.";
      return err(429, "rate_limited", message, { "Retry-After": String(limit.retryAfterSec) });
    }

    const view = await deps.run(userId, { useStyle: parsed.data.useStyle, useSearch: parsed.data.useSearch });
    // A model that failed before doing anything is a failed request; a run that stopped partway still returns what it did.
    if (view.reason === "model_error" && view.steps.length === 0) return err(502, "ai_failed", "The assistant didn't answer. Try again, or start from a template.");
    return json(200, view);
  } catch (e) {
    console.error("referrals agent failed:", e instanceof Error ? e.name : "unknown error");
    return err(500, "server_error", "Something went wrong. Try again.");
  }
}
