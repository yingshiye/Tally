import { redirect } from "next/navigation";
import { NeetCode150Tracker } from "@/components/features/NeetCode150Tracker";
import { ShareProgressDialog } from "@/components/features/ShareProgressDialog";
import { loadShareRecord } from "@/lib/progress/load-share";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export default async function PrepPage() {
  const supabase = await getSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: progress } = await supabase
    .from("study_task_progress")
    .select("task_id,status,notes")
    .eq("user_id", user.id);

  const { share, sectionsSupported } = await loadShareRecord(supabase, user.id);

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">OA Prep</h1>
          <p className="mt-1 text-sm text-muted-foreground">NeetCode 150, grouped by pattern.</p>
        </div>
        <ShareProgressDialog userId={user.id} initialShare={share} sectionsSupported={sectionsSupported} />
      </div>

      <NeetCode150Tracker userId={user.id} initialProgress={progress ?? []} />
    </div>
  );
}
