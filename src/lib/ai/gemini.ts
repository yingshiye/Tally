// Minimal server-only Gemini client for structured (JSON) output. Shared by /api/extract-job and
// /api/referrals/draft so the model, endpoint, and error handling live in one place.
import { buildTrace, isTimeout, type AiTrace } from "./trace";

export const GEMINI_MODEL = "gemini-3.1-flash-lite";

const DEFAULT_TIMEOUT_MS = 30_000;

export class GeminiError extends Error {
  constructor(
    message: string,
    /** HTTP status Gemini returned, or 0 for network failures, timeouts, and unusable output. */
    readonly status: number,
    /** Raw response body for logs only; never send it to the browser unreviewed. */
    readonly detail = "",
    /** What we know about the failed call (timing, outcome); never prompt or answer text. */
    readonly trace: AiTrace | null = null,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

export type GenerateJsonInput = {
  apiKey: string;
  prompt: string;
  /** Gemini `responseSchema` (OpenAPI subset). */
  schema: object;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export type TracedInput = GenerateJsonInput & {
  /** Which feature is calling, e.g. "referral_draft". Recorded in the trace. */
  feature: string;
  /** Groups the calls made for one user action. */
  requestId?: string;
  /** Milliseconds clock; replaceable in tests. */
  clock?: () => number;
};

/**
 * Ask Gemini for JSON matching `schema` and return it parsed, with a trace of the call.
 * On failure it throws a GeminiError whose `trace` describes what happened.
 */
export async function generateJsonTraced({
  apiKey,
  prompt,
  schema,
  model = GEMINI_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
  feature,
  requestId,
  clock = () => performance.now(),
}: TracedInput): Promise<{ data: unknown; trace: AiTrace }> {
  const started = clock();
  const trace = (over: Omit<Parameters<typeof buildTrace>[0], "feature" | "model" | "promptChars" | "latencyMs" | "requestId">) =>
    buildTrace({ feature, model, promptChars: prompt.length, latencyMs: clock() - started, requestId, ...over });

  let response: Response;
  try {
    response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      // The key goes in a header, not the URL, so it never lands in request logs.
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: schema },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const t = trace({ httpStatus: null, failure: isTimeout(err) ? "timeout" : "network" });
    throw new GeminiError(err instanceof Error ? err.message : "Gemini request failed", 0, "", t);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GeminiError(`Gemini request failed (${response.status})`, response.status, detail, trace({ httpStatus: response.status }));
  }

  const data = (await response.json().catch(() => null)) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  } | null;
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new GeminiError("Model did not return structured data", 0, "", trace({ httpStatus: response.status, failure: "bad_output", data }));
  try {
    return { data: JSON.parse(text), trace: trace({ httpStatus: response.status, data }) };
  } catch {
    throw new GeminiError("Model returned malformed JSON", 0, "", trace({ httpStatus: response.status, failure: "bad_output", data }));
  }
}

/** Ask Gemini for JSON matching `schema` and return it parsed. Throws GeminiError on any failure. */
export async function generateJson(input: GenerateJsonInput): Promise<unknown> {
  return (await generateJsonTraced({ ...input, feature: "untraced" })).data;
}
