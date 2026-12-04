import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BrandMark } from "@/components/brand/BrandMark";
import { SharedProgress } from "@/components/progress/SharedProgress";
import { Button } from "@/components/ui/button";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { ProgressShare } from "@/lib/progress/share";
import { brand } from "@/lib/brand";

const TOKEN_PATTERN = /^[a-f0-9]{32}$/;

export const metadata: Metadata = {
  title: `Shared progress · ${brand.productName}`,
  robots: { index: false, follow: false },
};

async function loadShare(token: string): Promise<ProgressShare | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_public_progress_share", { p_token: token });
  if (!error) return data as ProgressShare | null;

  // PGRST202: this database does not have progress sharing yet, so existing
  // links keep showing OA prep.
  if (error.code !== "PGRST202") return null;
  const { data: rows } = await supabase.rpc("get_public_prep_share", { p_token: token });
  const row = rows?.[0];
  if (!row) return null;
  return {
    display_name: row.display_name,
    journey: null,
    momentum: null,
    prep: { completed_ids: row.completed_ids, solved_last_7d: row.solved_last_7d },
  };
}

export default async function PublicProgressPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!TOKEN_PATTERN.test(token)) notFound();

  const share = await loadShare(token);
  if (!share || (!share.journey && !share.momentum && !share.prep)) notFound();

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:py-10">
      <div className="mx-auto flex max-w-4xl flex-col gap-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 rounded-md">
            <span className="flex size-7 items-center justify-center rounded-md bg-foreground text-background">
              <BrandMark className="size-[18px]" />
            </span>
            <span className="font-semibold tracking-tight">{brand.productName}</span>
          </Link>
          <Button asChild size="lg">
            <Link href="/signup">Track your own progress</Link>
          </Button>
        </header>
        <SharedProgress share={share} />
        <p className="text-center text-xs text-muted-foreground">
          Shared by link. Counts only: no company names, roles or notes.
        </p>
      </div>
    </main>
  );
}
