// Decides what needs embedding. Pure: no database, no network, no clock.
//
// A vector is only worth recomputing when the text it came from changed, so each row stores a SHA-256 of the exact
// text that was embedded (plus the model name). Same hash and same model means the stored vector is still right.
import { createHash } from "node:crypto";

export type IndexSource = { id: string; text: string };
export type StoredEmbedding = { source_id: string; content_hash: string };
export type PlannedItem = IndexSource & { hash: string };

export type IndexPlan = {
  /** New or changed texts that need a vector. */
  toEmbed: PlannedItem[];
  /** How many stored vectors are still valid. */
  unchanged: number;
  /** Stored vectors whose source no longer exists. */
  orphanIds: string[];
};

export const contentHash = (text: string): string => createHash("sha256").update(text).digest("hex");

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** The text that is embedded for one library bullet: "Title at Organization: bullet", the same shape the agent reads. */
export function bulletDocText(block: { title: string | null; organization: string | null }, content: string): string {
  const head = [clean(block.title), clean(block.organization)].filter(Boolean).join(" at ");
  const body = clean(content);
  return head ? `${head}: ${body}` : body;
}

export function planIndex(sources: readonly IndexSource[], stored: readonly StoredEmbedding[]): IndexPlan {
  const hashById = new Map(stored.map((s) => [s.source_id, s.content_hash]));
  const toEmbed: PlannedItem[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const s of sources) {
    if (!clean(s.text) || seen.has(s.id)) continue;
    seen.add(s.id);
    const hash = contentHash(s.text);
    if (hashById.get(s.id) === hash) unchanged += 1;
    else toEmbed.push({ ...s, hash });
  }
  const orphanIds = stored.filter((s) => !seen.has(s.source_id)).map((s) => s.source_id);
  return { toEmbed, unchanged, orphanIds };
}
