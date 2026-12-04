"use client";

import { useState } from "react";
import { PrepProgressCard } from "@/components/features/PrepProgressCard";
import { computeShareStats } from "@/lib/prep/share";
import { buildJourney } from "@/lib/progress/journey";
import type { ProgressShare } from "@/lib/progress/share";
import { cn } from "@/lib/utils";
import { JourneyChart } from "./JourneyChart";
import { WeekBars } from "./WeekBars";

type Tab = "journey" | "momentum" | "prep";

const TAB_LABELS: Record<Tab, string> = { journey: "Applications", momentum: "Momentum", prep: "OA prep" };

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-2xl font-semibold leading-tight tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function WeekPanel({ title, values, tone }: { title: string; values: number[]; tone: "primary" | "success" }) {
  const total = values.reduce((sum, v) => sum + v, 0);
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs tabular-nums text-muted-foreground">{total} in 8 weeks</p>
      </div>
      <WeekBars values={values} tone={tone} label={title} />
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>8 weeks ago</span>
        <span>This week</span>
      </div>
    </section>
  );
}

/** The public view of a share link. Only the sections its owner picked exist. */
export function SharedProgress({ share }: { share: ProgressShare }) {
  const tabs = (["journey", "momentum", "prep"] as const).filter((t) => share[t] !== null);
  const [tab, setTab] = useState<Tab>(tabs[0]);
  const journey = share.journey ? buildJourney(share.journey) : null;
  const reached = (key: "reached_oa" | "reached_interview") =>
    (share.journey ?? []).filter((r) => r[key]).reduce((sum, r) => sum + r.count, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {share.display_name ? `${share.display_name}'s progress` : "Internship search progress"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Updated live from their tracker.</p>
        </div>
        {tabs.length > 1 && (
          <div role="group" aria-label="What to view" className="flex gap-1 rounded-lg bg-muted p-1">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                className={cn(
                  "h-9 rounded-md px-3.5 text-sm",
                  tab === t ? "bg-card font-semibold shadow-sm dark:bg-background" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === "journey" && journey && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat value={journey.nodes.applied} label="applications sent" />
            <Stat value={reached("reached_oa")} label="reached assessment" />
            <Stat value={reached("reached_interview")} label="reached interview" />
            <Stat value={journey.nodes.offer} label="offers" />
          </div>
          <section aria-label="Application journey" className="rounded-xl border border-border bg-card p-4 sm:p-6">
            <JourneyChart journey={journey} />
          </section>
        </>
      )}

      {tab === "momentum" && share.momentum && (
        <>
          <WeekPanel title="Applications per week" values={share.momentum.applications} tone="primary" />
          <WeekPanel title="Practice problems per week" values={share.momentum.problems} tone="success" />
        </>
      )}

      {tab === "prep" && share.prep && (
        <div className="mx-auto w-full max-w-md">
          <PrepProgressCard
            displayName={share.display_name}
            stats={computeShareStats(share.prep.completed_ids)}
            solvedLast7d={share.prep.solved_last_7d}
          />
        </div>
      )}
    </div>
  );
}
