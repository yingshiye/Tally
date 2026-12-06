import Link from "next/link";
import { brand } from "@/lib/brand";
import type { ReferralFollowUp } from "@/lib/planner/schemas";
import { NEXT_ACTION_LABEL } from "@/lib/referrals/stats";
import { cn } from "@/lib/utils";

const ACTION: Record<ReferralFollowUp["kind"], string> = {
  check_accept: "Check",
  follow_up: "Write",
  suggest_no_reply: "Review",
  thank_you: "Thank",
};

/** Referral steps due today. Each one opens the Referrals composer for that person. */
export function ReferralFollowUps({ items }: { items: ReferralFollowUp[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="referral-followups-h" className="border-t border-border pt-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="referral-followups-h" className="text-xs font-medium text-muted-foreground">
          Referral follow-ups
        </h2>
        <Link href="/referrals" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
          {brand.modules.referrals}
        </Link>
      </div>
      <ul className="flex flex-col">
        {items.map((f) => (
          <li key={f.askId} className="flex items-center gap-2 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">
                {f.contactName} <span className="text-muted-foreground">· {f.company}</span>
              </p>
              <p className="truncate text-xs text-muted-foreground">
                <span
                  className={cn(
                    "font-medium",
                    f.kind === "thank_you" ? "text-success-text" : f.overdue ? "text-danger-text" : "text-warning-text",
                  )}
                >
                  {NEXT_ACTION_LABEL[f.kind]}
                  {f.overdue && f.kind !== "thank_you" ? " (overdue)" : ""}
                </span>
                {" · "}
                {f.role}
              </p>
            </div>
            <Link
              href={`/referrals?compose=${f.askId}`}
              aria-label={`${ACTION[f.kind]}: ${f.contactName}`}
              className="inline-flex h-7 shrink-0 items-center rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              {ACTION[f.kind]}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
