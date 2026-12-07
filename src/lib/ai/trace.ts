// What we record about one model call. Numbers and labels only: never the prompt, the model's answer, or
// anything a person wrote. Pure, so it is testable without a network.
import type { AiCallOutcome } from "@/types/supabase";

export const OUTCOMES = ["ok", "rate_limited", "overloaded", "timeout", "network", "bad_output", "http_error"] as const;
export type Outcome = (typeof OUTCOMES)[number];

// Compile-time check that the outcome list matches the database column type.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const inSync: Same<Outcome, AiCallOutcome> = true;
void inSync;

export type AiTrace = {
  /** Which feature made the call, e.g. "referral_draft". */
  feature: string;
  model: string;
  outcome: Outcome;
  /** The HTTP status Gemini returned, or null if there was no response (timeout, network). */
  httpStatus: number | null;
  /** Wall-clock time of the whole call, in milliseconds. */
  latencyMs: number;
  /** Tokens in the prompt. Null when Gemini reported none (errors, or the field is missing). */
  promptTokens: number | null;
  /** Tokens in the visible answer. */
  outputTokens: number | null;
  /** Tokens the model spent thinking before it answered; billed and budgeted apart from the answer. */
  thinkingTokens: number | null;
  totalTokens: number | null;
  /** Length of the prompt in characters; a cheap size signal even when token counts are missing. */
  promptChars: number;
  /** Why the model stopped, e.g. "STOP" or "MAX_TOKENS". */
  finishReason: string | null;
  /** Groups the calls made for one user action. */
  requestId: string | null;
};

export type Usage = Pick<AiTrace, "promptTokens" | "outputTokens" | "thinkingTokens" | "totalTokens" | "finishReason">;

const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** Read Gemini's `usageMetadata` and the first candidate's `finishReason`. Missing or odd fields become null. */
export function parseUsage(data: unknown): Usage {
  const d = (data ?? {}) as {
    usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown; thoughtsTokenCount?: unknown; totalTokenCount?: unknown };
    candidates?: { finishReason?: unknown }[];
  };
  const u = d.usageMetadata ?? {};
  const finish = d.candidates?.[0]?.finishReason;
  return {
    promptTokens: count(u.promptTokenCount),
    outputTokens: count(u.candidatesTokenCount),
    thinkingTokens: count(u.thoughtsTokenCount),
    totalTokens: count(u.totalTokenCount),
    finishReason: typeof finish === "string" ? finish : null,
  };
}

/** How a call ended. A request that never got an HTTP response is a timeout or a network failure. */
export function classifyOutcome(r: { httpStatus: number | null; failure?: "timeout" | "network" | "bad_output" | null }): Outcome {
  if (r.httpStatus === null) return r.failure === "timeout" ? "timeout" : r.failure === "bad_output" ? "bad_output" : "network";
  if (r.httpStatus === 429) return "rate_limited";
  // 503 is Gemini's overload; 529 is Claude's.
  if (r.httpStatus === 503 || r.httpStatus === 529) return "overloaded";
  if (r.httpStatus >= 200 && r.httpStatus < 300) return r.failure === "bad_output" ? "bad_output" : "ok";
  return "http_error";
}

/** Whether trying the same call again later might work. */
export function isRetryable(outcome: Outcome): boolean {
  return outcome === "rate_limited" || outcome === "overloaded" || outcome === "timeout" || outcome === "network";
}

/** `fetch` rejects with an error named "TimeoutError" when an AbortSignal.timeout fires. */
export function isTimeout(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "TimeoutError";
}

export function buildTrace(input: {
  feature: string;
  model: string;
  promptChars: number;
  latencyMs: number;
  httpStatus: number | null;
  failure?: "timeout" | "network" | "bad_output" | null;
  data?: unknown;
  requestId?: string | null;
}): AiTrace {
  return {
    feature: input.feature,
    model: input.model,
    outcome: classifyOutcome(input),
    httpStatus: input.httpStatus,
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
    ...parseUsage(input.data),
    promptChars: input.promptChars,
    requestId: input.requestId ?? null,
  };
}
