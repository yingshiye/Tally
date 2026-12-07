// A model call that reports its trace to a sink, for routes that hand a `generate(prompt)` function to a
// handler. The sink may be slow or broken; it can never change what the caller sees.
import { GeminiError, generateJsonTraced } from "./gemini";
import type { AiTrace } from "./trace";

export type TraceSink = (trace: AiTrace) => void | Promise<void>;

export function tracedGenerator(opts: {
  apiKey: string;
  feature: string;
  schema: object;
  requestId?: string;
  sink: TraceSink;
  fetchImpl?: typeof fetch;
}): (prompt: string) => Promise<unknown> {
  const report = async (trace: AiTrace | null | undefined) => {
    if (!trace) return;
    try {
      await opts.sink(trace);
    } catch (e) {
      console.error("ai trace: sink failed:", e instanceof Error ? e.name : "unknown error");
    }
  };
  return async (prompt) => {
    try {
      const { data, trace } = await generateJsonTraced({
        apiKey: opts.apiKey,
        prompt,
        schema: opts.schema,
        feature: opts.feature,
        requestId: opts.requestId,
        fetchImpl: opts.fetchImpl,
      });
      await report(trace);
      return data;
    } catch (e) {
      if (e instanceof GeminiError) await report(e.trace);
      throw e;
    }
  };
}
