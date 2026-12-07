// Meaning-based search over the user's resume-bullet library, for the agent's search_my_experience tool.
// The query is embedded, the closest stored vectors are found by the database (scoped to this user), and the bullets
// are read back through the user's own RLS client. Nothing is written.
import { EMBEDDING_MODEL, embedTexts, toVectorLiteral, type EmbedInput } from "@/lib/ai/embed";
import type { Supabase } from "@/lib/planner/server/context";
import type { ExperienceHit } from "../agent/tools";
import { bulletDocText } from "../retrieval/index-plan";

type EmbedOptions = Pick<EmbedInput, "apiKey" | "fetchImpl" | "requestId" | "onTrace">;

export function searchExperience(supabase: Supabase, userId: string, embed: EmbedOptions) {
  return async (query: string, limit: number): Promise<ExperienceHit[]> => {
    const [vector] = await embedTexts({ ...embed, texts: [query], role: "query", feature: "embedding_query" });
    const matched = await supabase.rpc("match_embeddings", {
      query_embedding: toVectorLiteral(vector),
      in_model: EMBEDDING_MODEL,
      in_source_types: ["resume_bullet"],
      match_count: limit,
    });
    if (matched.error) throw matched.error;
    if (matched.data.length === 0) return [];

    const ids = matched.data.map((m) => m.source_id);
    const bullets = await supabase.from("resume_library_bullets").select("id,block_id,content").eq("user_id", userId).in("id", ids);
    if (bullets.error) throw bullets.error;
    const blocks = await supabase.from("resume_library_blocks").select("id,title,organization").eq("user_id", userId).in("id", [...new Set(bullets.data.map((b) => b.block_id))]);
    if (blocks.error) throw blocks.error;

    const blockById = new Map(blocks.data.map((b) => [b.id, b]));
    const bulletById = new Map(bullets.data.map((b) => [b.id, b]));
    return matched.data.flatMap((m) => {
      const b = bulletById.get(m.source_id);
      const block = b && blockById.get(b.block_id);
      // A vector whose bullet is gone (cleanup lag) is skipped, never shown.
      return b && block ? [{ id: b.id, text: bulletDocText(block, b.content), score: m.similarity }] : [];
    });
  };
}
