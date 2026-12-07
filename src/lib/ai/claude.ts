// Server-only Claude client for tool calling. Same contract as `generateWithTools` in gemini.ts (same input, same
// `ToolTurn`, same traces), so the agent loop does not know which provider it is talking to.
//
// The conversation stays in the shared `Content` shape. Two rules make that work:
//  - A model turn is kept as `{ anthropic: <block> }` parts, exactly as Claude returned them, so thinking blocks and
//    tool_use ids go back unchanged (Claude needs its own thinking blocks back on the next request).
//  - A user turn built by `toolResultsContent` holds `functionResponse` parts; they become `tool_result` blocks here.
import Anthropic from "@anthropic-ai/sdk";
import type { Content, ToolCall, ToolInput, ToolTurn } from "./gemini";
import { buildTrace, type AiTrace } from "./trace";

export const CLAUDE_MODEL = "claude-haiku-5-5";

const DEFAULT_TIMEOUT_MS = 30_000;
// Thinking tokens count toward this cap, so leave room: a tool call is small, a thinking pass is not.
const MAX_TOKENS = 8_000;

export class ClaudeError extends Error {
  constructor(
    message: string,
    /** HTTP status Claude returned, or 0 for network failures, timeouts, and unusable output. */
    readonly status: number,
    /** What we know about the failed call (timing, outcome); never prompt or answer text. */
    readonly trace: AiTrace | null = null,
  ) {
    super(message);
    this.name = "ClaudeError";
  }
}

type Block = { type: string; [k: string]: unknown };

/** The shared conversation as Claude's `messages`. Tool results go first in their turn, as Claude requires. */
export function toClaudeMessages(contents: readonly Content[]): { role: "user" | "assistant"; content: Block[] }[] {
  return contents.map((c) => {
    if (c.role === "model") {
      return {
        role: "assistant" as const,
        content: c.parts.map((p): Block => {
          if (p.anthropic) return p.anthropic as Block;
          const fc = p.functionCall as { name: string; args?: unknown; id?: string } | undefined;
          if (fc) return { type: "tool_use", id: fc.id ?? "", name: fc.name, input: fc.args ?? {} };
          return { type: "text", text: String(p.text ?? "") };
        }),
      };
    }
    const results: Block[] = [];
    const rest: Block[] = [];
    for (const p of c.parts) {
      const fr = p.functionResponse as { id?: string; response: Record<string, unknown> } | undefined;
      if (fr) {
        const isError = typeof fr.response.error === "string";
        results.push({ type: "tool_result", tool_use_id: fr.id ?? "", content: JSON.stringify(fr.response), ...(isError ? { is_error: true } : {}) });
      } else rest.push({ type: "text", text: String(p.text ?? "") });
    }
    return { role: "user" as const, content: [...results, ...rest] };
  });
}

/** Claude's usage in the shape `parseUsage` reads, so one trace builder serves both providers. */
function usageData(msg: { usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }; stop_reason?: string | null }) {
  const u = msg.usage ?? {};
  const prompt = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  const out = u.output_tokens ?? 0;
  return { usageMetadata: { promptTokenCount: prompt, candidatesTokenCount: out, totalTokenCount: prompt + out }, candidates: [{ finishReason: msg.stop_reason ?? undefined }] };
}

/** One model turn with tools available. Throws ClaudeError (with a trace) on any failure. */
export async function generateWithToolsClaude({
  apiKey,
  contents,
  tools,
  system,
  toolMode = "AUTO",
  model = CLAUDE_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl,
  feature,
  requestId,
  clock = () => performance.now(),
}: ToolInput): Promise<ToolTurn> {
  const started = clock();
  const params = {
    model,
    max_tokens: MAX_TOKENS,
    ...(system ? { system } : {}),
    messages: toClaudeMessages(contents),
    tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
    // NONE forbids tool calls (the loop's summary mode). Forced tool use is not offered: it fails on newer models.
    tool_choice: { type: toolMode === "NONE" ? "none" : "auto" },
  };
  const trace = (over: Omit<Parameters<typeof buildTrace>[0], "feature" | "model" | "promptChars" | "latencyMs" | "requestId">) =>
    buildTrace({ feature, model, promptChars: JSON.stringify(params).length, latencyMs: clock() - started, requestId, ...over });

  // maxRetries 0: the loop owns the retry policy, so every attempt shows up in the traces.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: timeoutMs, ...(fetchImpl ? { fetch: fetchImpl } : {}) });

  let msg: Awaited<ReturnType<typeof client.messages.create>>;
  try {
    msg = (await client.messages.create(params as never)) as never;
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) throw new ClaudeError("Claude request timed out", 0, trace({ httpStatus: null, failure: "timeout" }));
    if (err instanceof Anthropic.APIConnectionError) throw new ClaudeError("Claude request failed", 0, trace({ httpStatus: null, failure: "network" }));
    if (err instanceof Anthropic.APIError && typeof err.status === "number") throw new ClaudeError(`Claude request failed (${err.status})`, err.status, trace({ httpStatus: err.status }));
    throw new ClaudeError(err instanceof Error ? err.message : "Claude request failed", 0, trace({ httpStatus: null, failure: "network" }));
  }

  const message = msg as unknown as { content?: Block[]; usage?: Parameters<typeof usageData>[0]["usage"]; stop_reason?: string | null };
  const blocks = Array.isArray(message.content) ? message.content : [];
  const calls: ToolCall[] = [];
  const texts: string[] = [];
  for (const b of blocks) {
    if (b.type === "tool_use" && typeof b.name === "string") {
      const input = b.input && typeof b.input === "object" && !Array.isArray(b.input) ? (b.input as Record<string, unknown>) : {};
      calls.push({ name: b.name, args: input, ...(typeof b.id === "string" ? { id: b.id } : {}) });
    } else if (b.type === "text" && typeof b.text === "string") texts.push(b.text);
  }
  const text = texts.join("");
  const data = usageData(message);
  // A refusal, or a reply cut off by max_tokens, has no reliable tool call: treat both as unusable output.
  const unusable = message.stop_reason === "refusal" || message.stop_reason === "max_tokens" || (calls.length === 0 && !text.trim());
  if (unusable) throw new ClaudeError("Model returned no usable tool call or text", 0, trace({ httpStatus: 200, failure: "bad_output", data }));
  return { content: { role: "model", parts: blocks.map((b) => ({ anthropic: b })) }, calls, text, trace: trace({ httpStatus: 200, data }) };
}
