"use client";

import type { Tables } from "@/types/supabase";
import {
  PIPELINE_STAGES,
  SIDE_STAGES,
  type ApplicationStatus,
  type StatusFilter,
} from "@/lib/applications/stages";
import { cn } from "@/lib/utils";

type Application = Tables<"applications">;

/** The pipeline overview. Every number is also the filter for the table. */
export function StatsBar({
  applications,
  filter,
  onFilter,
}: {
  applications: Application[];
  filter: StatusFilter;
  onFilter: (filter: StatusFilter) => void;
}) {
  const count = (status: ApplicationStatus) =>
    applications.filter((a) => a.status === status).length;

  function stageButton(stage: { status: ApplicationStatus; label: string; fill: string }) {
    const n = count(stage.status);
    const selected = filter === stage.status;
    return (
      <button
        key={stage.status}
        type="button"
        onClick={() => onFilter(selected ? "all" : stage.status)}
        aria-pressed={selected}
        className={cn(
          "flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 transition-colors sm:min-w-[88px] sm:items-start sm:px-2.5",
          selected ? "bg-accent ring-1 ring-inset ring-primary" : "hover:bg-muted",
        )}
      >
        <span
          className={cn(
            "text-lg font-semibold leading-tight tabular-nums tracking-tight sm:text-xl",
            n === 0 && "text-muted-foreground",
          )}
        >
          {n}
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
          <span className={`size-2 shrink-0 rounded-full ${stage.fill}`} aria-hidden="true" />
          {stage.label}
        </span>
      </button>
    );
  }

  return (
    <section
      aria-label="Application overview"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 sm:p-4 lg:flex-row lg:items-center lg:gap-5"
    >
      <button
        type="button"
        onClick={() => onFilter("all")}
        aria-pressed={filter === "all"}
        aria-label={`Show all ${applications.length} applications`}
        className="flex items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-muted lg:flex-col lg:items-start lg:gap-0"
      >
        <span className="text-3xl font-semibold leading-none tabular-nums tracking-tight">
          {applications.length}
        </span>
        <span className="text-xs text-muted-foreground lg:mt-1.5">
          {applications.length === 1 ? "application" : "applications"}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <div
          className="mx-1 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted sm:mx-2.5"
          aria-hidden="true"
        >
          {PIPELINE_STAGES.map(
            (stage) =>
              count(stage.status) > 0 && (
                <div
                  key={stage.status}
                  className={`${stage.fill} transition-[flex-grow] duration-[400ms]`}
                  style={{ flexGrow: count(stage.status), flexBasis: 0 }}
                />
              ),
          )}
        </div>
        <div className="mt-1.5 grid grid-cols-4 gap-1 sm:flex sm:justify-between">
          {PIPELINE_STAGES.map(stageButton)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 border-t border-border pt-2 sm:flex lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
        {SIDE_STAGES.map(stageButton)}
      </div>
    </section>
  );
}
