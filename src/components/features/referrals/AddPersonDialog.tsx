"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { normalizeLinkedInUrl } from "@/lib/referrals/linkedin";
import { createReferralContact } from "@/lib/referrals/server/actions";
import type { ReferralRoleOption } from "@/lib/referrals/server/queries";
import { RELATIONSHIP_LABEL, RELATIONSHIPS, type Relationship } from "@/lib/referrals/types";
import { emptyRoleChoice, NEW_ROLE, RolePicker, roleInput, type RoleChoice } from "./RolePicker";
import { errorText } from "./messages";

const EMPTY = { fullName: "", company: "", title: "", linkedinUrl: "", relationship: "alumni" as Relationship, hook: "" };

export function AddPersonDialog({
  roles,
  triggerLabel = "Add person",
  initialRoleId = null,
}: {
  roles: ReferralRoleOption[];
  triggerLabel?: string;
  /** Open on load with this role picked (a link from the Applications page). */
  initialRoleId?: string | null;
}) {
  const linkedRole = initialRoleId ? roles.find((r) => r.id === initialRoleId) : undefined;
  const startRole = (): RoleChoice => (linkedRole ? { ...emptyRoleChoice(roles), value: linkedRole.id } : emptyRoleChoice(roles));
  const [open, setOpen] = useState(!!linkedRole);
  const [form, setForm] = useState(EMPTY);
  const [role, setRole] = useState<RoleChoice>(startRole);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  function reset(next: boolean) {
    setOpen(next);
    if (next) {
      setForm(EMPTY);
      setRole(startRole());
      setError(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (form.linkedinUrl.trim() && !normalizeLinkedInUrl(form.linkedinUrl)) {
      setError("Use a LinkedIn profile link, like linkedin.com/in/name");
      return;
    }
    setSaving(true);
    const res = await createReferralContact({
      fullName: form.fullName,
      company: form.company,
      title: form.title,
      linkedinUrl: form.linkedinUrl,
      relationship: form.relationship,
      hook: form.hook,
      ...roleInput(role),
    });
    setSaving(false);
    if (!res.ok) {
      setError(errorText(res, "Couldn't save. Try again."));
      return;
    }
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <UserPlus className="size-4" aria-hidden="true" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-medium">Add person</DialogTitle>
          <DialogDescription className="text-xs">
            Someone you&apos;ll ask for a referral. You send messages yourself on LinkedIn.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4 pt-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ref-name">Name</Label>
              <Input id="ref-name" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} placeholder="Maya Chen" required maxLength={120} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ref-relationship">How you know them</Label>
              <Select value={form.relationship} onValueChange={(v) => set("relationship", v as Relationship)}>
                <SelectTrigger id="ref-relationship" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RELATIONSHIPS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {RELATIONSHIP_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ref-company">Company</Label>
              <Input
                id="ref-company"
                value={form.company}
                onChange={(e) => {
                  set("company", e.target.value);
                  if (role.value === NEW_ROLE && (!role.company || role.company === form.company)) setRole({ ...role, company: e.target.value });
                }}
                placeholder="Lumen Labs"
                maxLength={120}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ref-title">Their title</Label>
              <Input id="ref-title" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Senior Software Engineer" maxLength={120} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ref-url">LinkedIn profile link</Label>
            <Input
              id="ref-url"
              value={form.linkedinUrl}
              onChange={(e) => {
                set("linkedinUrl", e.target.value);
                setError(null);
              }}
              placeholder="linkedin.com/in/maya-chen"
              maxLength={300}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ref-hook">What you have in common (optional)</Label>
            <Input id="ref-hook" value={form.hook} onChange={(e) => set("hook", e.target.value)} placeholder="We both went to State U" maxLength={300} />
            <p className="text-xs text-muted-foreground">Goes into your message. Only write what&apos;s true.</p>
          </div>

          <RolePicker
            roles={roles}
            value={role}
            onChange={(next) =>
              // A new role is usually at the person's company; start from it.
              setRole(next.value === NEW_ROLE && role.value !== NEW_ROLE && !next.company ? { ...next, company: form.company } : next)
            }
            idPrefix="ref-new"
          />

          {error && <p className="text-sm text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Adding…" : "Add person"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
