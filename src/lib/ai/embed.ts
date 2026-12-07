// Server-only Gemini embeddings client. Turns text into vectors for similarity search.
//
// gemini-embedding-2 has no `task_type`: whether a text is a document or a search query is said with a short text
// prefix instead (see Google's embeddings guide). Truncated vectors (768 of 3072 numbers) are normalized by the API.
import { buildTrace, isTimeout, type AiTrace } from "./trace";

export const EMBEDDING_MODEL = "gemini-embedding-2";
export const EMBEDDING_DIMENSIONS = 768;
/** Texts per HTTP request. The docs state no limit, so stay well under the 100 the older model allowed. */
export const EMBED_BATCH_SIZE = 50;
/** Longer input is silently cut off by the API (8,192 tokens); about 4 characters per token, with margin. */
export const MAX_EMBED_CHARS = 24_000;

const DEFAULT_TIMEOUT_MS = 30_000;

export type EmbedRole = "document" | "query";

/** The role prefix the model was trained to expect. `title` is optional context for a document. */
export function withRole(text: string, role: EmbedRole, title?: string): string {
  const body = text.slice(0, MAX_EMBED_CHARS);
  return role === "query" ? `task: search result | query: ${body}` : `title: ${title?.trim() || "none"} | text: ${body}`;
}

export class EmbedError extends Error {
  constructor(
    message: string,
    /** HTTP status Gemini returned, or 0 for network failures, timeouts and unusable output. */
    readonly status: number,
    readonly trace: AiTrace | null = null,
  ) {
    super(message);
    this.name = "EmbedError";
  }
}

export type EmbedInput = {
  apiKey: string;
  /** Raw texts. The role prefix is added here. */
  texts: readonly string[];
  role: EmbedRole;
  /** One optional title per text (documents only). */
  titles?: readonly (string | undefined)[];
  feature?: string;
  requestId?: string;
  model?: string;
  dimensions?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  clock?: () => number;
  /** Called with one trace per HTTP request, including failed ones. */
  onTrace?: (trace: AiTrace) => void;
};

/** Embed `texts`, in order. Throws EmbedError on the first failed request; nothing is returned partially. */
export async function embedTexts({
  apiKey,
  texts,
  role,
  titles,
  feature = "embedding",
  requestId,
  model = EMBEDDING_MODEL,
  dimensions = EMBEDDING_DIMENSIONS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
  clock = () => performance.now(),
  onTrace,
}: EmbedInput): Promise<number[][]> {
  const out: number[][] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
    const chunk = texts.slice(start, start + EMBED_BATCH_SIZE).map((t, i) => withRole(t, role, titles?.[start + i]));
    const promptChars = chunk.reduce((n, t) => n + t.length, 0);
    const began = clock();
    const trace = (over: Omit<Parameters<typeof buildTrace>[0], "feature" | "model" | "promptChars" | "latencyMs" | "requestId">) => {
      const t = buildTrace({ feature, model, promptChars, latencyMs: clock() - began, requestId, ...over });
      onTrace?.(t);
      return t;
    };

    let response: Response;
    try {
      response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          requests: chunk.map((text) => ({ model: `models/${model}`, content: { parts: [{ text }] }, output_dimensionality: dimensions })),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new EmbedError(err instanceof Error ? err.message : "Embedding request failed", 0, trace({ httpStatus: null, failure: isTimeout(err) ? "timeout" : "network" }));
    }
    if (!response.ok) {
      await response.text().catch(() => "");
      throw new EmbedError(`Embedding request failed (${response.status})`, response.status, trace({ httpStatus: response.status }));
    }

    const data = (await response.json().catch(() => null)) as { embeddings?: { values?: unknown }[] } | null;
    const vectors = data?.embeddings?.map((e) => e.values);
    const valid =
      Array.isArray(vectors) &&
      vectors.length === chunk.length &&
      vectors.every((v) => Array.isArray(v) && v.length === dimensions && v.every((n) => typeof n === "number" && Number.isFinite(n)));
    if (!valid) throw new EmbedError("Embedding response was not usable", 0, trace({ httpStatus: response.status, failure: "bad_output", data }));
    trace({ httpStatus: response.status, data });
    out.push(...(vectors as number[][]));
  }
  return out;
}

/** pgvector's text form, e.g. "[0.1,0.2]". supabase-js sends vector columns as strings. */
export const toVectorLiteral = (v: readonly number[]): string => `[${v.join(",")}]`;
