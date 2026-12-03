import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";
import type { LibraryBlock, LibraryBullet, ResumeEntry, ResumeEntryBullet } from "./types";

export type LibraryFieldDiff = { field: string; entryValue: unknown; blockValue: unknown };
export type LibraryBulletRemoval = { entryBulletId: string; content: string };
export type LibraryBulletChange = { entryBulletId: string; entryContent: string; libraryContent: string };

export type LibraryUpdateComparison = {
  blockChanged: boolean;
  blockFieldDiffs: LibraryFieldDiff[];
  bulletsAdded: LibraryBullet[];
  bulletsRemoved: LibraryBulletRemoval[];
  bulletsChanged: LibraryBulletChange[];
};

const COMPARABLE_FIELDS = ["title", "subtitle", "organization", "location", "start_date", "end_date"] as const;

/** One changed part of education_data / skills_data, ready to display. */
export type DetailChange = { label: string; removed: string[]; added: string[]; note: string | null };

const EDUCATION_PARTS = [
  ["degree", "Degree"],
  ["field_of_study", "Field of study"],
  ["minor", "Minor"],
  ["gpa", "GPA"],
  ["honors", "Honors"],
  ["coursework", "Coursework"],
  ["details", "Details"],
] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : [value];
  return items.filter((item): item is string => typeof item === "string" && item !== "");
}

/** Items of `a` that have no counterpart in `b`, counting duplicates. */
function without(a: string[], b: string[]): string[] {
  const remaining = [...b];
  return a.filter((item) => {
    const i = remaining.indexOf(item);
    if (i === -1) return true;
    remaining.splice(i, 1);
    return false;
  });
}

function listChange(label: string, before: string[], after: string[]): DetailChange | null {
  const removed = without(before, after);
  const added = without(after, before);
  if (removed.length > 0 || added.length > 0) return { label, removed, added, note: null };
  if (before.some((item, i) => item !== after[i])) return { label, removed, added, note: "Order changed" };
  return null;
}

function skillCategories(value: unknown): { label: string; items: string[] }[] {
  const categories = asRecord(value).categories;
  if (!Array.isArray(categories)) return [];
  return categories.map((c) => ({ label: String(asRecord(c).label ?? ""), items: asList(asRecord(c).items) }));
}

/**
 * Breaks an education_data / skills_data difference down to only the parts
 * that changed. `removed` is what the resume has and the library doesn't.
 */
export function describeDetailChanges(
  field: "education_data" | "skills_data",
  entryValue: unknown,
  blockValue: unknown,
): DetailChange[] {
  const changes: (DetailChange | null)[] = [];

  if (field === "education_data") {
    const before = asRecord(entryValue);
    const after = asRecord(blockValue);
    for (const [key, label] of EDUCATION_PARTS) {
      changes.push(listChange(label, asList(before[key]), asList(after[key])));
    }
  } else {
    const before = skillCategories(entryValue);
    const after = skillCategories(blockValue);
    const unmatched = [...after];
    for (const category of before) {
      const i = unmatched.findIndex((c) => c.label === category.label);
      if (i === -1) {
        changes.push({ label: category.label, removed: category.items, added: [], note: "Category removed" });
      } else {
        changes.push(listChange(category.label, category.items, unmatched.splice(i, 1)[0].items));
      }
    }
    for (const category of unmatched) {
      changes.push({ label: category.label, removed: [], added: category.items, note: "Category added" });
    }
    const beforeLabels = before.map((c) => c.label);
    const afterLabels = after.map((c) => c.label);
    const sameSet = without(beforeLabels, afterLabels).length === 0 && without(afterLabels, beforeLabels).length === 0;
    if (sameSet && beforeLabels.some((label, i) => label !== afterLabels[i])) {
      changes.push({ label: "Categories", removed: [], added: [], note: "Order changed" });
    }
  }

  return changes.filter((c): c is DetailChange => c !== null);
}

/**
 * Pure, read-only diff between a resume entry (plus its copied bullets)
 * and its source library block (plus the library's current bullets).
 * Never mutates anything — "apply this update" is a separate, later
 * decision this function intentionally does not make.
 */
export function diffEntryAgainstLibrary(
  entry: Pick<ResumeEntry, (typeof COMPARABLE_FIELDS)[number] | "education_data" | "skills_data">,
  entryBullets: Pick<ResumeEntryBullet, "id" | "content" | "source_bullet_id">[],
  block: Pick<LibraryBlock, (typeof COMPARABLE_FIELDS)[number] | "education_data" | "skills_data">,
  libraryBullets: Pick<LibraryBullet, "id" | "content">[],
): LibraryUpdateComparison {
  const blockFieldDiffs: LibraryFieldDiff[] = [];

  for (const field of COMPARABLE_FIELDS) {
    if (entry[field] !== block[field]) {
      blockFieldDiffs.push({ field, entryValue: entry[field], blockValue: block[field] });
    }
  }
  if (JSON.stringify(entry.education_data) !== JSON.stringify(block.education_data)) {
    blockFieldDiffs.push({ field: "education_data", entryValue: entry.education_data, blockValue: block.education_data });
  }
  if (JSON.stringify(entry.skills_data) !== JSON.stringify(block.skills_data)) {
    blockFieldDiffs.push({ field: "skills_data", entryValue: entry.skills_data, blockValue: block.skills_data });
  }

  const libraryById = new Map(libraryBullets.map((b) => [b.id, b]));
  const copiedSourceIds = new Set(
    entryBullets.map((b) => b.source_bullet_id).filter((id): id is string => id !== null),
  );

  const bulletsAdded = libraryBullets.filter((lb) => !copiedSourceIds.has(lb.id)) as LibraryBullet[];

  const bulletsRemoved: LibraryBulletRemoval[] = entryBullets
    .filter((eb) => eb.source_bullet_id !== null && !libraryById.has(eb.source_bullet_id))
    .map((eb) => ({ entryBulletId: eb.id, content: eb.content }));

  const bulletsChanged: LibraryBulletChange[] = entryBullets
    .filter((eb) => eb.source_bullet_id !== null && libraryById.has(eb.source_bullet_id))
    .map((eb) => ({
      entryBulletId: eb.id,
      entryContent: eb.content,
      libraryContent: libraryById.get(eb.source_bullet_id as string)!.content,
    }))
    .filter((d) => d.entryContent !== d.libraryContent);

  return {
    blockChanged: blockFieldDiffs.length > 0,
    blockFieldDiffs,
    bulletsAdded,
    bulletsRemoved,
    bulletsChanged,
  };
}

/**
 * Fetches the live entry/block/bullets and runs the diff. Returns null
 * when there's nothing to compare against — either the entry was never
 * copied from a library block, or that block has since been deleted
 * (source_block_id was set null by the library block's own deletion).
 */
export async function prepareLibraryUpdateComparison(
  supabase: SupabaseClient<Database>,
  entryId: string,
): Promise<LibraryUpdateComparison | null> {
  const { data: entry, error: entryErr } = await supabase
    .from("resume_entries")
    .select("*")
    .eq("id", entryId)
    .single();
  if (entryErr) throw entryErr;
  if (!entry.source_block_id) return null;

  const { data: block, error: blockErr } = await supabase
    .from("resume_library_blocks")
    .select("*")
    .eq("id", entry.source_block_id)
    .maybeSingle();
  if (blockErr) throw blockErr;
  if (!block) return null;

  const { data: entryBullets, error: ebErr } = await supabase
    .from("resume_entry_bullets")
    .select("*")
    .eq("entry_id", entryId);
  if (ebErr) throw ebErr;

  const { data: libraryBullets, error: lbErr } = await supabase
    .from("resume_library_bullets")
    .select("*")
    .eq("block_id", block.id);
  if (lbErr) throw lbErr;

  return diffEntryAgainstLibrary(entry, entryBullets ?? [], block, libraryBullets ?? []);
}
