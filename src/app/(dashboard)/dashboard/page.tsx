import { ShareProgressDialog } from "@/components/features/ShareProgressDialog";
import { loadShareRecord } from "@/lib/progress/load-share";
import { redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { ApplicationsPanel } from "@/components/features/ApplicationsPanel";
import { AddApplicationModal } from "@/components/features/AddApplicationModal";
import { loadApplicationAsks } from "@/lib/referrals/server/application-asks";

export default async function DashboardPage() {
  const supabase = await getSupabaseServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: applications } = await supabase
    .from("applications")
    .select("*")
    .order("updated_at", { ascending: false });

  const { data: events } = await supabase
    .from("events")
    .select("*")
    .order("event_date", { ascending: true });

  const { share, sectionsSupported } = await loadShareRecord(supabase, user.id);
  // Referrals are extra context on this page: if they fail to load, the table still works.
  const asksByApp = await loadApplicationAsks(supabase, user.id).catch(() => ({}));

  const apps = applications ?? [];
  const allEvents = events ?? [];
  const now = new Date().getTime();
  const upcomingEvents = allEvents.filter(
    (event) => new Date(event.event_date).getTime() >= now,
  );

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Applications
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track your internship pipeline
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ShareProgressDialog userId={user.id} initialShare={share} sectionsSupported={sectionsSupported} />
          <AddApplicationModal
            userId={user.id}
            existing={apps.map(({ id, company, role, status }) => ({
              id,
              company,
              role,
              status,
            }))}
          />
        </div>
      </div>
      <ApplicationsPanel
        applications={apps}
        events={allEvents}
        upcomingEvents={upcomingEvents}
        asksByApp={asksByApp}
        userId={user.id}
      />
    </div>
  );
}
