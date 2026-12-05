"use client";

import { useState } from "react";
import type { Tables } from "@/types/supabase";
import type { StatusFilter } from "@/lib/applications/stages";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StatsBar } from "./StatsBar";
import { UpcomingPanel } from "./UpcomingPanel";
import { WeeklyActivity } from "./WeeklyActivity";
import { ApplicationList } from "./ApplicationList";
import { ApplicationReferralsProvider } from "./referrals/ApplicationReferrals";
import type { ApplicationAsk } from "@/lib/referrals/hold";

/** Holds the stage and week picked above so they filter the table below. */
export function ApplicationsPanel({
  applications,
  events,
  upcomingEvents,
  asksByApp,
  userId,
}: {
  applications: Tables<"applications">[];
  events: Tables<"events">[];
  upcomingEvents: Tables<"events">[];
  /** Referral asks by application id. */
  asksByApp: Record<string, ApplicationAsk[]>;
  userId: string;
}) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null);

  return (
    <TooltipProvider>
      <ApplicationReferralsProvider asksByApp={asksByApp}>
        <StatsBar applications={applications} filter={filter} onFilter={setFilter} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-5">
          <UpcomingPanel
            events={upcomingEvents}
            allEvents={events}
            applications={applications}
            userId={userId}
          />
          <WeeklyActivity
            applications={applications}
            selectedWeek={selectedWeek}
            onSelectWeek={setSelectedWeek}
          />
        </div>
        <ApplicationList
          applications={applications}
          events={events}
          userId={userId}
          filter={filter}
          onFilterChange={setFilter}
          weekFilter={selectedWeek}
          onClearWeek={() => setSelectedWeek(null)}
        />
      </ApplicationReferralsProvider>
    </TooltipProvider>
  );
}
