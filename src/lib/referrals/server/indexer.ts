// Keeps the `embeddings` table in step with the user's resume library. Runs with the signed-in user's RLS client.
// Only changed bullets are sent to the embedding model; vectors for deleted bullets are removed.
import { EMBEDDING_MODEL, embedTexts, toVectorLiteral, type EmbedInput } from "@/lib/ai/embed";
import type { Supabase } from "@/lib/planner/server/context";
import { bulletDocText, planIndex } from "../retrieval/index-plan";

export type IndexResult = { embedded: number; unchanged: number; removed: number };

type EmbedOptions = Pick<EmbedInput, "apiKey" | "fetchImpl" | "requestId" | "onTrace">;

const SOURCE = "resume_bullet" as const;

export async function indexResumeBullets(supabase: Supabase, userId: string, embed: EmbedOptions): Promise<IndexResult> {
  const [blocks, bullets, stored] = await Promise.all([
    supabase.from("resume_library_blocks").select("id,title,organization").eq("user_id", userId),
    supabase.from("resume_library_bullets").select("id,block_id,content").eq("user_id", userId),
    supabase.from("embeddings").select("source_id,content_hash").eq("user_id", userId).eq("source_type", SOURCE).eq("model", EMBEDDING_MODEL),
  ]);
  if (blocks.error) throw blocks.error;
  if (bullets.error) throw bullets.error;
  if (stored.error) throw stored.error;

  const blockById = new Map(blocks.data.map((b) => [b.id, b]));
  const sources = bullets.data.flatMap((b) => {
    const block = blockById.get(b.block_id);
    return block ? [{ id: b.id, text: bulletDocText(block, b.content) }] : [];
  });
  const plan = planIndex(sources, stored.data);

  if (plan.toEmbed.length > 0) {
    const vectors = await embedTexts({ ...embed, texts: plan.toEmbed.map((p) => p.text), role: "document", feature: "embedding_index" });
    const { error } = await supabase.from("embeddings").upsert(
      plan.toEmbed.map((p, i) => ({
        user_id: userId,
        source_type: SOURCE,
        source_id: p.id,
        model: EMBEDDING_MODEL,
        content_hash: p.hash,
        embedding: toVectorLiteral(vectors[i]),
      })),
      { onConflict: "user_id,source_type,source_id,model" },
    );
    if (error) throw error;
  }

  if (plan.orphanIds.length > 0) {
    const { error } = await supabase
      .from("embeddings")
      .delete()
      .eq("user_id", userId)
      .eq("source_type", SOURCE)
      .eq("model", EMBEDDING_MODEL)
      .in("source_id", plan.orphanIds);
    if (error) throw error;
  }

  return { embedded: plan.toEmbed.length, unchanged: plan.unchanged, removed: plan.orphanIds.length };
}
