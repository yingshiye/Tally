// Fills the `embeddings` table for one user's resume library. LOCAL SUPABASE ONLY: it refuses any other URL.
//
//   # Index a local user's library (their email and password are read from the environment, never printed):
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... INDEX_EMAIL=... INDEX_PASSWORD=... npm run index:embeddings
//   # Or try it on a throwaway fictional user (needs the local service-role key; the user is deleted afterwards):
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... npm run index:embeddings -- --demo
// Take the three values from `npx supabase status -o json`. The Gemini key comes from GEMINI_API_KEY or .env.local.
// Re-running is cheap: only changed bullets are sent to the embedding model.
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { embedTexts, EMBEDDING_MODEL, toVectorLiteral } from "../src/lib/ai/embed";
import { indexResumeBullets } from "../src/lib/referrals/server/indexer";
import { LIBRARY } from "../evals/referrals/retrieval-cases";
import type { Database } from "../src/types/supabase";

const need = (name: string) => {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Set ${name} (see the header of this script).`);
  return v;
};

function geminiKey(): string {
  const fromEnv = process.env.GEMINI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(__dirname, "..", ".env.local");
  const m = existsSync(file) ? /^GEMINI_API_KEY=(.*)$/m.exec(readFileSync(file, "utf8")) : null;
  const key = m?.[1]?.trim().replace(/^["']|["']$/g, "");
  if (!key) throw new Error("No GEMINI_API_KEY in the environment or .env.local");
  return key;
}

async function main() {
  const url = need("SUPABASE_URL");
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) throw new Error("Refusing to run: this script only works against a local Supabase.");
  const anon = need("SUPABASE_ANON_KEY");
  const demo = process.argv.includes("--demo");
  const apiKey = geminiKey();

  const client = createClient<Database>(url, anon, { auth: { persistSession: false } });
  let cleanup: (() => Promise<void>) | null = null;

  let email: string;
  let password: string;
  if (demo) {
    const admin = createClient<Database>(url, need("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    email = `embed-demo-${Date.now()}@example.test`;
    password = `pw-${crypto.randomUUID()}`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw created.error ?? new Error("could not create demo user");
    const demoId = created.data.user.id;
    cleanup = async () => {
      await client.from("resume_library_blocks").delete().eq("user_id", demoId);
      await admin.auth.admin.deleteUser(demoId);
    };
  } else {
    email = need("INDEX_EMAIL");
    password = need("INDEX_PASSWORD");
  }

  try {
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error || !signed.data.user) throw new Error("Sign-in failed");
    const userId = signed.data.user.id;

    if (demo) {
      // Fictional library: bullets grouped into blocks by their "Title at Org" prefix.
      const groups = new Map<string, string[]>();
      for (const d of LIBRARY) {
        const i = d.text.indexOf(": ");
        const head = d.text.slice(0, i);
        groups.set(head, [...(groups.get(head) ?? []), d.text.slice(i + 2)]);
      }
      let order = 0;
      for (const [head, bullets] of groups) {
        const [title, organization] = head.includes(" at ") ? head.split(" at ") : [head, null];
        const block = await client
          .from("resume_library_blocks")
          .insert({ user_id: userId, name: head, default_section_title: "Experience", layout_kind: "entry", title, organization, sort_order: order++ })
          .select("id")
          .single();
        if (block.error) throw block.error;
        const ins = await client.from("resume_library_bullets").insert(bullets.map((content, j) => ({ user_id: userId, block_id: block.data.id, content, sort_order: j })));
        if (ins.error) throw ins.error;
      }
      console.log(`Seeded ${LIBRARY.length} fictional bullets.`);
    }

    const first = await indexResumeBullets(client, userId, { apiKey });
    console.log(`First run:  embedded ${first.embedded}, unchanged ${first.unchanged}, removed ${first.removed}`);
    const second = await indexResumeBullets(client, userId, { apiKey });
    console.log(`Second run: embedded ${second.embedded}, unchanged ${second.unchanged}, removed ${second.removed}`);

    if (demo) {
      const [q] = await embedTexts({ apiKey, texts: ["ETL jobs that load data into a warehouse"], role: "query" });
      const norm = Math.sqrt(q.reduce((s, x) => s + x * x, 0));
      console.log(`Query vector: ${q.length} numbers, length ${norm.toFixed(4)} (1 means normalized)`);
      const hits = await client.rpc("match_embeddings", { query_embedding: toVectorLiteral(q), in_model: EMBEDDING_MODEL, in_source_types: ["resume_bullet"], match_count: 3 });
      if (hits.error) throw hits.error;
      console.log("Top 3 for a paraphrased query:", hits.data.map((h) => h.source_id.slice(0, 8)));
    }
  } finally {
    await cleanup?.();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "failed");
  process.exit(1);
});
