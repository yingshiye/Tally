import { redirect } from "next/navigation";
import { ReferralsPanel } from "@/components/features/referrals/ReferralsPanel";
import { brand } from "@/lib/brand";
import { getPreferences } from "@/lib/planner/server/queries";
import { loadReferrals } from "@/lib/referrals/server/queries";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export default async function ReferralsPage({ searchParams }: { searchParams: Promise<{ compose?: string; add?: string }> }) {
  const supabase = await getSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const now = new Date();
  const prefs = await getPreferences(supabase, user.id);
  const [data, { compose, add }] = await Promise.all([loadReferrals(supabase, user.id, now, prefs.timezone), searchParams]);

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{brand.modules.referrals}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          People you&apos;ve asked for a referral, and who to follow up with.
        </p>
      </div>
      <ReferralsPanel data={data} nowIso={now.toISOString()} composeAskId={compose ?? null} addForRoleId={add ?? null} />
    </div>
  );
}
