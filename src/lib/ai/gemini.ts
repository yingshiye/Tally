// Minimal server-only Gemini client for structured (JSON) output. Shared by /api/extract-job and
// /api/referrals/draft so the model, endpoint, and error handling live in one place.
export const GEMINI_MODEL = "gemini-3.1-flash-lite";

const DEFAULT_TIMEOUT_MS = 30_000;

export class GeminiError extends Error {
  constructor(
    message: string,
    /** HTTP status Gemini returned, or 0 for network failures, timeouts, and unusable output. */
    readonly status: number,
    /** Raw response body for logs only; never send it to the browser unreviewed. */
    readonly detail = "",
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

/** Ask Gemini for JSON matching `schema` and return it parsed. Throws GeminiError on any failure. */
export async function generateJson({
  apiKey,
  prompt,
  schema,
  model = GEMINI_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}: GenerateJsonInput): Promise<unknown> {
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
    throw new GeminiError(err instanceof Error ? err.message : "Gemini request failed", 0);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GeminiError(`Gemini request failed (${response.status})`, response.status, detail);
  }

  const data = (await response.json().catch(() => null)) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  } | null;
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new GeminiError("Model did not return structured data", 0);
  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError("Model returned malformed JSON", 0);
  }
}
