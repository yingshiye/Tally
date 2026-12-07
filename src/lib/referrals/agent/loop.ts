// The agent loop: call the model, run the tools it asks for, feed the results back, repeat until it answers or a
// limit is hit. Pure: the model and the tools are passed in, and so is the clock, so every path is testable
// without a network. Nothing here knows about referrals; the tools do.
import { z } from "zod";
import type { Content, ToolCall, ToolDeclaration, ToolTurn } from "@/lib/ai/gemini";
import { toolResultsContent } from "@/lib/ai/gemini";
import { isRetryable, type AiTrace } from "@/lib/ai/trace";

/** One model call. `NONE` forbids tool calls. */
export type Model = (req: { contents: Content[]; toolMode: "AUTO" | "NONE" }) => Promise<ToolTurn>;

/** An error whose message is safe to show the model. Any other error becomes a generic "tool failed". */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

export type Tool<A = unknown> = {
  declaration: ToolDeclaration;
  /** Arguments are untrusted model output: they are parsed with this before `run` sees them. */
  args: z.ZodType<A>;
  run: (args: A) => Promise<Record<string, unknown>>;
};

/** Keeps the argument type tied to the schema when declaring a tool. */
export const defineTool = <A>(tool: Tool<A>): Tool<unknown> => tool as Tool<unknown>;

export type Limits = {
  maxSteps: number;
  maxToolCalls: number;
  /** Sum of tokens the model calls reported. Checked between steps, so a run can overshoot by one step. */
  maxTokens: number;
  maxWallMs: number;
  /** Largest tool result, in characters of JSON. Bigger ones are replaced by an error. */
  maxResultChars: number;
  /** Extra tries for a model call that failed in a way that may pass (rate limit, timeout). */
  maxRetries: number;
};

export const DEFAULT_LIMITS: Limits = { maxSteps: 14, maxToolCalls: 24, maxTokens: 40_000, maxWallMs: 45_000, maxResultChars: 6_000, maxRetries: 1 };

export type StopReason = "done" | "max_steps" | "max_tool_calls" | "token_budget" | "time" | "repeat" | "model_error";

export type CallRecord = { name: string; args: Record<string, unknown>; outcome: "ok" | "error" | "not_run"; error?: string };
export type StepRecord = { index: number; calls: CallRecord[]; text: string; trace: AiTrace };

export type RunResult = {
  reason: StopReason;
  /** The model's answer when `done`. When a limit stopped the run, a summary written in code (the model is not asked:
   * a summary call straight after tool results came back empty in half the baseline runs). Empty on `model_error`. */
  finalText: string;
  steps: StepRecord[];
  toolCalls: number;
  tokens: number;
  retries: number;
  elapsedMs: number;
  /** Traces of every model call, including failures. */
  traces: AiTrace[];
  /** The full conversation, for debugging and evals. Never log it: it holds the user's data. */
  contents: Content[];
};

export type RunInput = {
  model: Model;
  tools: readonly Tool[];
  /** The opening user message. */
  task: string;
  limits?: Partial<Limits>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const RETRY_WAIT_MS = 1_000;
const STOP_LABEL: Record<Exclude<StopReason, "done" | "model_error">, string> = {
  max_steps: "reached the step limit",
  max_tool_calls: "reached the tool-call limit",
  token_budget: "reached the token budget",
  time: "ran out of time",
  repeat: "kept repeating the same call",
};

/** Same name and same arguments, regardless of key order. */
export function callKey(c: { name: string; args: Record<string, unknown> }): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sort(x)])) : v;
  return `${c.name}:${JSON.stringify(sort(c.args))}`;
}

const tokensOf = (t: AiTrace) => t.totalTokens ?? (t.promptTokens ?? 0) + (t.outputTokens ?? 0) + (t.thinkingTokens ?? 0);

async function execute(call: ToolCall, tools: readonly Tool[], maxResultChars: number): Promise<{ response: Record<string, unknown>; record: CallRecord }> {
  const fail = (error: string) => ({ response: { error }, record: { name: call.name, args: call.args, outcome: "error" as const, error } });
  const tool = tools.find((t) => t.declaration.name === call.name);
  if (!tool) return fail(`Unknown tool "${call.name}". Available tools: ${tools.map((t) => t.declaration.name).join(", ")}.`);
  const parsed = tool.args.safeParse(call.args);
  if (!parsed.success) return fail(`Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; ")}`);
  try {
    const result = await tool.run(parsed.data);
    if (JSON.stringify(result).length > maxResultChars) return fail("Result was too large to return. Ask for less, for example a single item.");
    return { response: result, record: { name: call.name, args: call.args, outcome: "ok" } };
  } catch (e) {
    return fail(e instanceof ToolError ? e.message : "The tool failed.");
  }
}

export async function runAgent({ model, tools, task, limits: over, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: RunInput): Promise<RunResult> {
  const limits = { ...DEFAULT_LIMITS, ...over };
  const started = now();
  const contents: Content[] = [{ role: "user", parts: [{ text: task }] }];
  const steps: StepRecord[] = [];
  const traces: AiTrace[] = [];
  let toolCalls = 0;
  let tokens = 0;
  let retries = 0;
  let lastKey: string | null = null;

  const result = (reason: StopReason, finalText: string): RunResult => ({ reason, finalText, steps, toolCalls, tokens, retries, elapsedMs: now() - started, traces, contents });

  /** One model call with the retry policy. Returns null when it failed for good. */
  async function callModel(toolMode: "AUTO" | "NONE"): Promise<ToolTurn | null> {
    for (let attempt = 0; ; attempt++) {
      try {
        const turn = await model({ contents, toolMode });
        traces.push(turn.trace);
        tokens += tokensOf(turn.trace);
        return turn;
      } catch (e) {
        const trace = (e as { trace?: AiTrace | null }).trace ?? null;
        if (trace) {
          traces.push(trace);
          tokens += tokensOf(trace);
        }
        if (trace && isRetryable(trace.outcome) && attempt < limits.maxRetries) {
          retries++;
          await sleep(RETRY_WAIT_MS);
          continue;
        }
        return null;
      }
    }
  }

  /** Stop for `reason`. The summary is built from what actually ran, so it cannot be empty or wrong. */
  function stop(reason: Exclude<StopReason, "done" | "model_error">): RunResult {
    const ran = steps.flatMap((s) => s.calls).filter((c) => c.outcome !== "not_run");
    const counts = new Map<string, number>();
    for (const c of ran) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
    const what = [...counts].map(([n, k]) => (k > 1 ? `${n} x${k}` : n)).join(", ") || "no tools";
    return result(reason, `The run stopped early: it ${STOP_LABEL[reason]} after ${steps.length} steps and ${toolCalls} tool calls (${what}).`);
  }

  for (let index = 1; ; index++) {
    if (steps.length >= limits.maxSteps) return stop("max_steps");
    if (now() - started >= limits.maxWallMs) return stop("time");
    if (tokens >= limits.maxTokens) return stop("token_budget");

    const turn = await callModel("AUTO");
    if (!turn) return result("model_error", "");
    contents.push(turn.content);

    if (turn.calls.length === 0) {
      steps.push({ index, calls: [], text: turn.text, trace: turn.trace });
      return result("done", turn.text);
    }

    // Decide before running anything, so a stopped run never half-executes a batch of calls.
    const keys = turn.calls.map(callKey);
    const repeated = keys.some((k, i) => k === (i === 0 ? lastKey : keys[i - 1]));
    const record = (outcome: CallRecord["outcome"]) => turn.calls.map((c) => ({ name: c.name, args: c.args, outcome }));
    if (toolCalls + turn.calls.length > limits.maxToolCalls || repeated) {
      steps.push({ index, calls: record("not_run"), text: turn.text, trace: turn.trace });
      return stop(repeated ? "repeat" : "max_tool_calls");
    }

    // One at a time, in the order the model gave them: tools share per-run state (draft counts), so no races.
    const done: Awaited<ReturnType<typeof execute>>[] = [];
    for (const c of turn.calls) done.push(await execute(c, tools, limits.maxResultChars));
    toolCalls += turn.calls.length;
    lastKey = keys[keys.length - 1];
    steps.push({ index, calls: done.map((d) => d.record), text: turn.text, trace: turn.trace });
    contents.push(toolResultsContent(turn.calls.map((c, i) => ({ name: c.name, id: c.id, response: done[i].response }))));
  }
}
