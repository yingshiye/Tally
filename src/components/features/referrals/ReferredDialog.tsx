"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { nextStepFor } from "@/lib/referrals/hold";
import { closeReferralAsks, recordAskEvent, type SiblingAsk } from "@/lib/referrals/server/actions";
import type { ReferralRow } from "@/lib/referrals/server/queries";
import type { ReferralMethod } from "@/lib/referrals/types";
import { cn } from "@/lib/utils";
import { errorText } from "./messages";

const METHODS: { value: ReferralMethod; label: string; hint: string }[] = [
  { value: "portal", label: "Through their referral portal", hint: "They submitted you; the company emails you a link to apply." },
  { value: "link", label: "With a referral link", hint: "They sent you a link to apply through." },
  { value: "name_on_form", label: "By name on my application", hint: "You list them as your referrer when you apply." },
];

export function ReferredDialog({
  row,
  open,
  onOpenChange,
}: {
  row: ReferralRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [method, setMethod] = useState<ReferralMethod>("portal");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [siblings, setSiblings] = useState<SiblingAsk[] | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    const res = await recordAskEvent({ askId: row.ask.id, event: { type: "referred", method } });
    setSaving(false);
    if (!res.ok) {
      setError(errorText(res, "Couldn't save. Try again."));
      return;
    }
    if (res.data.siblings.length) setSiblings(res.data.siblings);
    else onOpenChange(false);
  }

  async function closeOthers() {
    if (!siblings) return;
    setSaving(true);
    const res = await closeReferralAsks({ askIds: siblings.map((s) => s.id) });
    setSaving(false);
    if (!res.ok) {
      setError(errorText(res, "Couldn't close them. Try again."));
      return;
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-medium">
            {siblings ? "You're referred" : `How did ${row.contact.full_name.split(" ")[0]} refer you?`}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {row.role.role} at {row.role.company}
          </DialogDescription>
        </DialogHeader>

        {!siblings ? (
          <div className="flex flex-col gap-4 pt-1">
            <div role="radiogroup" aria-label="Referral method" className="flex flex-col gap-1.5">
              {METHODS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={method === m.value}
                  onClick={() => setMethod(m.value)}
                  className={cn(
                    "flex flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition-colors",
                    method === m.value ? "border-primary bg-accent" : "border-border hover:bg-muted",
                  )}
                >
                  <span className="text-sm font-medium">{m.label}</span>
                  <span className="text-xs text-muted-foreground">{m.hint}</span>
                </button>
              ))}
            </div>
            <p className="rounded-md bg-success-bg px-3 py-2 text-xs text-success-text">Next: {nextStepFor(method)}.</p>
            {error && <p className="text-sm text-danger-text">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 pt-1">
            <p className="text-sm text-muted-foreground">
              {`You also asked ${siblings.map((s) => s.contactName).join(", ")} about this role. `}
              {siblings.length === 1
                ? "Close that ask? You can thank them and let them know you're set."
                : "Close those asks? You can thank them and let them know you're set."}
            </p>
            {error && <p className="text-sm text-danger-text">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Keep open
              </Button>
              <Button onClick={closeOthers} disabled={saving}>
                {saving ? "Closing…" : siblings.length === 1 ? "Close it" : `Close ${siblings.length}`}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
