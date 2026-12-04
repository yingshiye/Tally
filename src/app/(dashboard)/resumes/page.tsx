import { redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { ResumesPanel } from "@/components/features/ResumesPanel";

export default async function ResumesPage() {
  const supabase = await getSupabaseServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: activeResumes } = await supabase
    .from("resumes")
    .select("*")
    .is("archived_at", null)
    .order("updated_at", { ascending: false });

  const { data: archivedResumes } = await supabase
    .from("resumes")
    .select("*")
    .not("archived_at", "is", null)
    .order("updated_at", { ascending: false });

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Resumes
        </h1>
        <p className="text-sm text-muted-foreground">
          Open one to edit it, or start a new draft.
        </p>
      </div>
      <ResumesPanel activeResumes={activeResumes ?? []} archivedResumes={archivedResumes ?? []} />
    </div>
  );
}
