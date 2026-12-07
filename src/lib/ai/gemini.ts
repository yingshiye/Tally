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

// ---- Function calling -------------------------------------------------------------------------------------------
// One model turn in a tool conversation. The model either asks for tools (`calls`) or answers (`text`).

/** A message in the conversation. Parts stay opaque: the model's own turn must be sent back exactly as received,
 * because its function-call parts carry a `thoughtSignature` and Gemini rejects the next request without it. */
export type Content = { role: "user" | "model"; parts: Record<string, unknown>[] };

export type ToolDeclaration = { name: string; description: string; /** JSON-schema subset Gemini accepts. */ parameters: object };

export type ToolCall = { name: string; args: Record<string, unknown>; id?: string };

export type ToolResult = { name: string; id?: string; response: Record<string, unknown> };

export type ToolTurn = {
  /** The model's turn exactly as returned. Append it to the history unchanged. */
  content: Content;
  calls: ToolCall[];
  /** The text parts joined; the final answer when `calls` is empty. */
  text: string;
  trace: AiTrace;
};

export type ToolInput = {
  apiKey: string;
  contents: Content[];
  tools: ToolDeclaration[];
  /** System instruction text. */
  system?: string;
  /** AUTO: model decides. ANY: it must call a tool (optionally one of `allowedFunctionNames`). NONE: no tool calls. */
  toolMode?: "AUTO" | "ANY" | "NONE";
  allowedFunctionNames?: string[];
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  feature: string;
  requestId?: string;
  clock?: () => number;
};

/** The user turn that answers the model's tool calls. Answer every call from one model turn in one user turn. */
export function toolResultsContent(results: readonly ToolResult[]): Content {
  return { role: "user", parts: results.map((r) => ({ functionResponse: { name: r.name, ...(r.id ? { id: r.id } : {}), response: r.response } })) };
}

/**
 * One model turn with tools available. Returns the model's content (to echo back), the tool calls it made, any text,
 * and a trace. On failure it throws a GeminiError whose `trace` describes what happened.
 */
export async function generateWithTools({
  apiKey,
  contents,
  tools,
  system,
  toolMode = "AUTO",
  allowedFunctionNames,
  model = GEMINI_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
  feature,
  requestId,
  clock = () => performance.now(),
}: ToolInput): Promise<ToolTurn> {
  const started = clock();
  const body = JSON.stringify({
    contents,
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    tools: [{ functionDeclarations: tools }],
    toolConfig: { functionCallingConfig: { mode: toolMode, ...(allowedFunctionNames?.length ? { allowedFunctionNames } : {}) } },
  });
  const trace = (over: Omit<Parameters<typeof buildTrace>[0], "feature" | "model" | "promptChars" | "latencyMs" | "requestId">) =>
    buildTrace({ feature, model, promptChars: body.length, latencyMs: clock() - started, requestId, ...over });

  let response: Response;
  try {
    response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new GeminiError(err instanceof Error ? err.message : "Gemini request failed", 0, "", trace({ httpStatus: null, failure: isTimeout(err) ? "timeout" : "network" }));
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GeminiError(`Gemini request failed (${response.status})`, response.status, detail, trace({ httpStatus: response.status }));
  }

  const data = (await response.json().catch(() => null)) as { candidates?: { content?: { role?: string; parts?: Record<string, unknown>[] } }[] } | null;
  const parts = data?.candidates?.[0]?.content?.parts;
  const calls: ToolCall[] = [];
  const texts: string[] = [];
  for (const p of Array.isArray(parts) ? parts : []) {
    const fc = p.functionCall as { name?: unknown; args?: unknown; id?: unknown } | undefined;
    if (fc && typeof fc.name === "string") {
      const args = fc.args && typeof fc.args === "object" && !Array.isArray(fc.args) ? (fc.args as Record<string, unknown>) : {};
      calls.push({ name: fc.name, args, ...(typeof fc.id === "string" ? { id: fc.id } : {}) });
    } else if (typeof p.text === "string" && p.thought !== true) texts.push(p.text);
  }
  const text = texts.join("");
  if (!Array.isArray(parts) || (calls.length === 0 && !text)) {
    throw new GeminiError("Model returned neither a tool call nor text", 0, "", trace({ httpStatus: response.status, failure: "bad_output", data }));
  }
  return { content: { role: "model", parts }, calls, text, trace: trace({ httpStatus: response.status, data }) };
}

/** Ask Gemini for JSON matching `schema` and return it parsed. Throws GeminiError on any failure. */
export async function generateJson(input: GenerateJsonInput): Promise<unknown> {
  return (await generateJsonTraced({ ...input, feature: "untraced" })).data;
}
