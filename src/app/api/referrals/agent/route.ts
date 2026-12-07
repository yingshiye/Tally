import { after } from "next/server";
import { recordAiCall } from "@/lib/ai/server/ai-calls";
import { getPreferences } from "@/lib/planner/server/queries";
import { AGENT_FEATURE, claudeAgentModel } from "@/lib/referrals/agent/prompt";
import { agentDeps } from "@/lib/referrals/server/agent-deps";
import { handleAgent, runReferralAgent } from "@/lib/referrals/server/agent-handler";
import { getSupabaseServerClient } from "@/lib/supabase/server";

// The referral agent: prepares unsent drafts for today's follow-ups. All logic and the rules live in agent-handler.ts.
// A run is ~5-12 model calls (about 5-11 s on Haiku); the loop stops itself at 45 s, so 60 leaves room on every Vercel plan.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  let userId: string | null = null;
  return handleAgent(request, {
    apiKey: process.env.ANTHROPIC_API_KEY,
    now: () => new Date(),
    getUserId: async () => {
      const { data, error } = await supabase.auth.getUser();
      userId = error ? null : (data.user?.id ?? null);
      return userId;
    },
    countRunsSince: async (uid, sinceIso) => {
      const { data, error } = await supabase
        .from("ai_calls")
        .select("request_id")
        .eq("user_id", uid)
        .eq("feature", AGENT_FEATURE)
        .gte("created_at", sinceIso)
        .limit(500);
      if (error) throw error;
      return new Set(data.map((r) => r.request_id ?? "none")).size;
    },
    run: async (uid, { useStyle, useSearch }) => {
      const now = new Date();
      const prefs = await getPreferences(supabase, uid);
      const requestId = crypto.randomUUID();
      return runReferralAgent(
        agentDeps(supabase, uid, {
          now,
          timeZone: prefs.timezone,
          useStyle,
          // Only with the opt-in AND a key; otherwise the model never sees the tool.
          search: useSearch && process.env.GEMINI_API_KEY ? { apiKey: process.env.GEMINI_API_KEY, requestId, onTrace: (trace) => after(() => recordAiCall(supabase, uid, trace)) } : undefined,
        }),
        (tools) =>
          claudeAgentModel({
            apiKey: process.env.ANTHROPIC_API_KEY ?? "",
            tools: tools.map((t) => t.declaration),
            requestId,
            // Written after the response is sent, so tracing never slows a run down.
            sink: (trace) => after(() => recordAiCall(supabase, uid, trace)),
          }),
      );
    },
  });
}
