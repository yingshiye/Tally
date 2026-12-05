"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { statusLabel } from "@/lib/applications/stages";
import type { ReferralRoleOption } from "@/lib/referrals/server/queries";

export const NEW_ROLE = "__new__";

export type RoleChoice = {
  /** An application id, or NEW_ROLE. */
  value: string;
  company: string;
  role: string;
  jobRef: string;
  jobUrl: string;
};

export const emptyRoleChoice = (roles: ReferralRoleOption[], company = ""): RoleChoice => ({
  value: roles.find((r) => r.status === "wishlist")?.id ?? NEW_ROLE,
  company,
  role: "",
  jobRef: "",
  jobUrl: "",
});

/** Server input for the chosen role: an existing application, or a new Wishlist one. */
export function roleInput(c: RoleChoice) {
  return c.value === NEW_ROLE
    ? { newRole: { company: c.company, role: c.role, jobRef: c.jobRef || undefined, jobUrl: c.jobUrl || undefined } }
    : { applicationId: c.value };
}

export function RolePicker({
  roles,
  value,
  onChange,
  idPrefix,
}: {
  roles: ReferralRoleOption[];
  value: RoleChoice;
  onChange: (next: RoleChoice) => void;
  idPrefix: string;
}) {
  const set = (patch: Partial<RoleChoice>) => onChange({ ...value, ...patch });
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-role`}>Role you want a referral for</Label>
        <Select value={value.value} onValueChange={(v) => set({ value: v })}>
          {/* Long role names truncate instead of widening the dialog. */}
          <SelectTrigger
            id={`${idPrefix}-role`}
            className="w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-w-[min(32rem,calc(100vw-2rem))]">
            <SelectItem value={NEW_ROLE}>New role (saved to Wishlist)</SelectItem>
            {roles.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.company} · {r.role}
                {r.job_ref ? ` (${r.job_ref})` : ""} — {statusLabel(r.status)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {value.value !== NEW_ROLE && roles.find((r) => r.id === value.value)?.status !== "wishlist" && (
          <p className="text-xs text-warning-text">
            You&apos;ve already moved this role past Wishlist. Some referral portals only count a referral made before you apply.
          </p>
        )}
      </div>

      {value.value === NEW_ROLE && (
        <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-company`}>Company</Label>
            <Input id={`${idPrefix}-company`} value={value.company} onChange={(e) => set({ company: e.target.value })} placeholder="Lumen Labs" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-title`}>Role</Label>
            <Input id={`${idPrefix}-title`} value={value.role} onChange={(e) => set({ role: e.target.value })} placeholder="Software Engineer Intern" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-jobref`}>Job ID (optional)</Label>
            <Input id={`${idPrefix}-jobref`} value={value.jobRef} onChange={(e) => set({ jobRef: e.target.value })} placeholder="R-24817" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-joburl`}>Job link (optional)</Label>
            <Input id={`${idPrefix}-joburl`} type="url" value={value.jobUrl} onChange={(e) => set({ jobUrl: e.target.value })} placeholder="https://lumenlabs.example/jobs/24817" />
          </div>
        </div>
      )}
    </div>
  );
}
