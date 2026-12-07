import assert from "node:assert/strict";
import test from "node:test";
import { buildTrace, classifyOutcome, isRetryable, isTimeout, parseUsage } from "./trace";

test("parseUsage reads Gemini's token counts and finish reason; anything odd becomes null", () => {
  assert.deepEqual(
    parseUsage({
      usageMetadata: { promptTokenCount: 812, candidatesTokenCount: 140, thoughtsTokenCount: 60, totalTokenCount: 1012 },
      candidates: [{ finishReason: "STOP" }],
    }),
    { promptTokens: 812, outputTokens: 140, thinkingTokens: 60, totalTokens: 1012, finishReason: "STOP" },
  );
  const none = { promptTokens: null, outputTokens: null, thinkingTokens: null, totalTokens: null, finishReason: null };
  assert.deepEqual(parseUsage(null), none);
  assert.deepEqual(parseUsage({}), none);
  assert.deepEqual(parseUsage({ usageMetadata: { promptTokenCount: "12", candidatesTokenCount: -1, totalTokenCount: NaN }, candidates: [{ finishReason: 3 }] }), none);
  assert.equal(parseUsage({ usageMetadata: { promptTokenCount: 10.4 } }).promptTokens, 10);
});

test("classifyOutcome separates rate limits, overload, timeouts, network and bad output", () => {
  assert.equal(classifyOutcome({ httpStatus: 200 }), "ok");
  assert.equal(classifyOutcome({ httpStatus: 200, failure: "bad_output" }), "bad_output");
  assert.equal(classifyOutcome({ httpStatus: 429 }), "rate_limited");
  assert.equal(classifyOutcome({ httpStatus: 503 }), "overloaded");
  assert.equal(classifyOutcome({ httpStatus: 529 }), "overloaded");
  assert.equal(classifyOutcome({ httpStatus: 400 }), "http_error");
  assert.equal(classifyOutcome({ httpStatus: 500 }), "http_error");
  assert.equal(classifyOutcome({ httpStatus: null, failure: "timeout" }), "timeout");
  assert.equal(classifyOutcome({ httpStatus: null, failure: "network" }), "network");
  assert.equal(classifyOutcome({ httpStatus: null }), "network");
});

test("only transient outcomes are worth retrying", () => {
  for (const o of ["rate_limited", "overloaded", "timeout", "network"] as const) assert.equal(isRetryable(o), true, o);
  for (const o of ["ok", "bad_output", "http_error"] as const) assert.equal(isRetryable(o), false, o);
});

test("isTimeout recognises the error an AbortSignal.timeout raises", () => {
  assert.equal(isTimeout(new DOMException("timed out", "TimeoutError")), true);
  assert.equal(isTimeout(new Error("boom")), false);
  assert.equal(isTimeout(null), false);
});

test("buildTrace rounds latency, carries the labels, and holds no content", () => {
  const t = buildTrace({
    feature: "referral_draft",
    model: "m",
    promptChars: 4200,
    latencyMs: 1234.6,
    httpStatus: 200,
    data: { usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, totalTokenCount: 1200 }, candidates: [{ finishReason: "STOP" }] },
    requestId: "r1",
  });
  assert.equal(t.latencyMs, 1235);
  assert.equal(t.outcome, "ok");
  assert.equal(t.requestId, "r1");
  assert.deepEqual(Object.keys(t).sort(), [
    "feature", "finishReason", "httpStatus", "latencyMs", "model", "outcome", "outputTokens", "promptChars", "promptTokens", "requestId", "thinkingTokens", "totalTokens",
  ]);
  assert.equal(buildTrace({ feature: "f", model: "m", promptChars: 1, latencyMs: -5, httpStatus: null, failure: "timeout" }).latencyMs, 0);
});
