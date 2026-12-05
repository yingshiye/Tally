"use client";

import { createContext, useContext } from "react";
import Link from "next/link";
import { Handshake, Hourglass, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { nextStepFor, referralHold, shortName, type ApplicationAsk } from "@/lib/referrals/hold";
import { isOffPipeline, pipelineDots, STAGE_LABEL } from "@/lib/referrals/stages";
import { NEXT_ACTION_LABEL } from "@/lib/referrals/stats";
import type { Stage } from "@/lib/referrals/types";
import type { ApplicationStatus } from "@/types/supabase";
import { initials, STAGE_DOT } from "./actions-for";

const AsksContext = createContext<Record<string, ApplicationAsk[]>>({});

/** Referral asks by application id, for rows and the edit dialog on the Applications page. */
export function ApplicationReferralsProvider({
  asksByApp,
  children,
}: {
  asksByApp: Record<string, ApplicationAsk[]>;
  children: React.ReactNode;
}) {
  return <AsksContext.Provider value={asksByApp ?? {}}>{children}</AsksContext.Provider>;
}

const NO_ASKS: ApplicationAsk[] = [];
export function useApplicationAsks(applicationId: string): ApplicationAsk[] {
  return useContext(AsksContext)?.[applicationId] ?? NO_ASKS;
}

/** "Waiting for referral · 2 asked" or "Referred · Diego R." under the role name. Nothing otherwise. */
export function ReferralHoldChip({ applicationId }: { applicationId: string }) {
  const asks = useApplicationAsks(applicationId);
  const hold = referralHold(asks);
  if (hold.kind === "none") return null;

  if (hold.kind === "referred") {
    const tip = hold.method ? `Next: ${nextStepFor(hold.method)}` : "Someone referred you";
    return (
      <Tooltip label={tip}>
        <p className="mt-1 w-fit text-xs text-success-text">
          <Handshake className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />
          Referred · {shortName(hold.name)}
        </p>
      </Tooltip>
    );
  }

  // "Planned" people are on the list but haven't been contacted yet.
  const planned = asks.filter((a) => a.stage === "planned").length;
  const contacted = hold.count - planned;
  const tip = `${contacted > 0 ? "Asked" : "Planning to ask"} ${hold.names.join(", ")}. Wait for a referral before you apply.`;
  return (
    <Tooltip label={tip}>
      <p className="mt-1 w-fit text-xs text-warning-text">
        <Hourglass className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />
        Waiting for referral · {contacted > 0 ? `${contacted} asked` : `${planned} to contact`}
      </p>
    </Tooltip>
  );
}

/** Same colors as the Referrals list: pipeline color, red for declined/no reply, grey for closed or not yet contacted. */
const dotFor = (stage: Stage) =>
  isOffPipeline(stage) ? (stage === "closed" ? "bg-subtle-foreground" : "bg-danger") : (STAGE_DOT[pipelineDots(stage)] ?? "bg-subtle-foreground");

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The edit dialog's list of people you asked about this role, with a way to ask someone else. */
export function ApplicationReferralsSection({ applicationId, status }: { applicationId: string; status: ApplicationStatus }) {
  const asks = useApplicationAsks(applicationId);
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Referrals</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {asks.length} {asks.length === 1 ? "person" : "people"} asked
          </p>
        </div>
        <Button size="sm" variant="outline" asChild className="gap-1.5">
          <Link href={`/referrals?add=${applicationId}`}>
            <UserPlus className="size-3.5" aria-hidden="true" />
            Ask someone
          </Link>
        </Button>
      </div>
      {asks.length === 0 ? (
        <p className="py-2 text-center text-xs text-muted-foreground">
          {status === "wishlist"
            ? "Nobody asked yet. A referral usually needs to come before you apply."
            : "Nobody asked about this role."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {asks.map((a) => (
            <li key={a.id} className="flex items-center gap-2.5 py-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-semibold text-muted-foreground">
                {initials(a.contact_name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">{a.contact_name}</p>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={`size-1.5 rounded-full ${dotFor(a.stage)}`} aria-hidden="true" />
                  {STAGE_LABEL[a.stage]}
                  {a.next_action_kind && a.next_action_at && (
                    <span className="truncate">
                      {" · "}
                      {NEXT_ACTION_LABEL[a.next_action_kind]} {fmtDay(a.next_action_at)}
                    </span>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {asks.length > 0 && (
        <Link href="/referrals" className="self-start text-xs font-medium text-primary underline-offset-2 hover:underline">
          Open Referrals
        </Link>
      )}
    </section>
  );
}
