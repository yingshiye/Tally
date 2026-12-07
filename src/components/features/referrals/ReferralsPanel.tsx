"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Handshake, MoreHorizontal, Trash2, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { formatUntil } from "@/lib/format/relative";
import {
  createReferralAsk,
  deleteReferralAsk,
  deleteReferralContact,
  recordAskEvent,
} from "@/lib/referrals/server/actions";
import type { ReferralRow, ReferralsData } from "@/lib/referrals/server/queries";
import { isOffPipeline, pipelineDots, STAGE_LABEL } from "@/lib/referrals/stages";
import { NEXT_ACTION_LABEL, type Funnel } from "@/lib/referrals/stats";
import { RELATIONSHIP_LABEL, RELATIONSHIPS, type MessageKind, type Relationship, type Stage } from "@/lib/referrals/types";
import type { Tables } from "@/types/supabase";
import { cn } from "@/lib/utils";
import { AddPersonDialog } from "./AddPersonDialog";
import { Chip, ComposerDialog } from "./ComposerDialog";
import { initials, menuActions, primaryAction, STAGE_DOT, type PrimaryAction } from "./actions-for";
import { PrepareDraftsButton, PrepareDraftsResult, type PrepareDraftsPhase } from "./PrepareDrafts";
import { ReferredDialog } from "./ReferredDialog";
import { emptyRoleChoice, RolePicker, roleInput, type RoleChoice } from "./RolePicker";
import { errorText } from "./messages";

type StageGroup = "connecting" | "asked" | "replied" | "referred" | "planned" | "no_reply" | "closed";
type Filter = StageGroup | "all";

const GROUP_OF: Record<Stage, StageGroup> = {
  planned: "planned",
  request_sent: "connecting",
  connected: "connecting",
  asked: "asked",
  replied: "replied",
  referred: "referred",
  declined: "no_reply",
  no_reply: "no_reply",
  closed: "closed",
};

const PIPELINE: { group: StageGroup; label: string; fill: string; key: keyof Funnel }[] = [
  { group: "connecting", label: "Connecting", fill: "bg-info", key: "connecting" },
  { group: "asked", label: "Asked", fill: "bg-primary", key: "asked" },
  { group: "replied", label: "Replied", fill: "bg-warning", key: "replied" },
  { group: "referred", label: "Referred", fill: "bg-success", key: "referred" },
];
const SIDE: { group: StageGroup; label: string; fill: string; key: keyof Funnel }[] = [
  { group: "planned", label: "To contact", fill: "bg-subtle-foreground", key: "planned" },
  { group: "no_reply", label: "No reply", fill: "bg-danger", key: "noReply" },
];

type Dialogs =
  | { type: "compose"; row: ReferralRow; kind: MessageKind }
  | { type: "referred"; row: ReferralRow }
  | null;

export function ReferralsPanel({
  data,
  nowIso,
  composeAskId,
  addForRoleId,
}: {
  data: ReferralsData;
  nowIso: string;
  composeAskId: string | null;
  /** From "Ask someone" on an application: open Add person with that role picked. */
  addForRoleId: string | null;
}) {
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  const [filter, setFilter] = useState<Filter>("all");
  const [relationship, setRelationship] = useState<Relationship | "all">("all");
  const [dialog, setDialog] = useState<Dialogs>(() => {
    const row = composeAskId ? data.rows.find((r) => r.ask.id === composeAskId) : undefined;
    const action = row ? primaryAction(row) : null;
    if (row && action?.type === "compose") return { type: "compose", row, kind: action.kind };
    if (row && action?.type === "referred") return { type: "referred", row };
    return null;
  });
  const [rowError, setRowError] = useState<string | null>(null);

  const due = new Set(data.dueAskIds);
  const overdue = new Set(data.overdueAskIds);
  const dueRows = data.rows.filter((r) => due.has(r.ask.id));

  const relCounts = useMemo(() => {
    const m = new Map<Relationship, number>();
    for (const r of data.rows) m.set(r.contact.relationship, (m.get(r.contact.relationship) ?? 0) + 1);
    return m;
  }, [data.rows]);

  const visible = data.rows
    .filter((r) => filter === "all" || GROUP_OF[r.ask.stage] === filter)
    .filter((r) => relationship === "all" || r.contact.relationship === relationship)
    .sort((a, b) => Number(due.has(b.ask.id)) - Number(due.has(a.ask.id)));

  async function runAction(row: ReferralRow, action: PrimaryAction) {
    setRowError(null);
    if (!action) return;
    if (action.type === "compose") return setDialog({ type: "compose", row, kind: action.kind });
    if (action.type === "referred") return setDialog({ type: "referred", row });
    const res = await recordAskEvent({ askId: row.ask.id, event: action.event });
    if (!res.ok) setRowError(errorText(res, "Couldn't save. Try again."));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm tabular-nums text-muted-foreground">
          {data.rows.length === 0
            ? "Nobody yet"
            : `${data.funnel.contacted} contacted · ${dueRows.length} to follow up today`}
        </p>
        <AddPersonDialog roles={data.roles} initialRoleId={addForRoleId} />
      </div>

      {data.rows.length === 0 && data.unlinkedContacts.length === 0 ? (
        <Card className="items-center justify-center py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Handshake className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-1 text-sm font-medium text-foreground">Ask your first person for a referral</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Add someone at a company you&apos;re targeting and the role you want. Keep the role on Wishlist until they refer you.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <FunnelBar funnel={data.funnel} filter={filter} onFilter={setFilter} />
            <DueBox rows={dueRows} overdue={overdue} drafts={data.aiDrafts} onAction={(row) => runAction(row, primaryAction(row))} />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by relationship">
            <Chip active={relationship === "all"} onClick={() => setRelationship("all")}>
              All <span className="ml-1 tabular-nums opacity-70">{data.rows.length}</span>
            </Chip>
            {RELATIONSHIPS.filter((r) => relCounts.has(r)).map((r) => (
              <Chip key={r} active={relationship === r} onClick={() => setRelationship(relationship === r ? "all" : r)}>
                {RELATIONSHIP_LABEL[r]} <span className="ml-1 tabular-nums opacity-70">{relCounts.get(r)}</span>
              </Chip>
            ))}
          </div>

          {rowError && <p className="text-sm text-danger-text" role="alert">{rowError}</p>}

          {visible.length === 0 ? (
            <Card className="py-12 text-center text-sm text-muted-foreground">Nobody matches these filters.</Card>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {visible.map((row) => (
                <Row
                  key={row.ask.id}
                  row={row}
                  now={now}
                  isDue={due.has(row.ask.id)}
                  isOverdue={overdue.has(row.ask.id)}
                  onPrimary={() => runAction(row, primaryAction(row))}
                  onReferred={() => setDialog({ type: "referred", row })}
                  onError={setRowError}
                />
              ))}
            </ul>
          )}

          {data.unlinkedContacts.length > 0 && <UnlinkedContacts contacts={data.unlinkedContacts} roles={data.roles} />}
        </>
      )}

      {dialog?.type === "compose" && (
        <ComposerDialog
          key={`${dialog.row.ask.id}-${dialog.kind}`}
          row={dialog.row}
          initialKind={dialog.kind}
          savedDrafts={data.aiDrafts[dialog.row.ask.id]}
          resumes={data.resumes}
          open
          onOpenChange={(o) => !o && setDialog(null)}
        />
      )}
      {dialog?.type === "referred" && (
        <ReferredDialog key={dialog.row.ask.id} row={dialog.row} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
    </div>
  );
}

function FunnelBar({ funnel, filter, onFilter }: { funnel: Funnel; filter: Filter; onFilter: (f: Filter) => void }) {
  const button = (s: (typeof PIPELINE)[number]) => {
    const n = funnel[s.key];
    const selected = filter === s.group;
    return (
      <button
        key={s.group}
        type="button"
        onClick={() => onFilter(selected ? "all" : s.group)}
        aria-pressed={selected}
        aria-label={`Show ${n} ${s.label.toLowerCase()}`}
        className={cn(
          "flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 transition-colors sm:items-start sm:px-2.5",
          selected ? "bg-accent ring-1 ring-inset ring-primary" : "hover:bg-muted",
        )}
      >
        <span className={cn("text-lg font-semibold leading-tight tabular-nums tracking-tight", n === 0 && "text-muted-foreground")}>{n}</span>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
          <span className={`size-2 shrink-0 rounded-full ${s.fill}`} aria-hidden="true" />
          {s.label}
        </span>
      </button>
    );
  };
  return (
    <section aria-label="Referral overview" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 sm:p-4 xl:flex-row xl:items-center xl:gap-5">
      <button
        type="button"
        onClick={() => onFilter("all")}
        aria-pressed={filter === "all"}
        aria-label={`Show all ${funnel.contacted + funnel.planned} people`}
        className="flex items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-muted xl:flex-col xl:items-start xl:gap-0"
      >
        <span className="text-3xl font-semibold leading-none tabular-nums tracking-tight">{funnel.contacted}</span>
        <span className="text-xs text-muted-foreground xl:mt-1.5">{funnel.contacted === 1 ? "person contacted" : "people contacted"}</span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="mx-1 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted sm:mx-2.5" aria-hidden="true">
          {PIPELINE.map(
            (s) =>
              funnel[s.key] > 0 && (
                <div key={s.group} className={`${s.fill} transition-[flex-grow] duration-[400ms]`} style={{ flexGrow: funnel[s.key], flexBasis: 0 }} />
              ),
          )}
        </div>
        <div className="mt-1.5 grid grid-cols-4 gap-1 sm:flex sm:justify-between">{PIPELINE.map(button)}</div>
      </div>
      <div className="grid grid-cols-2 gap-1 border-t border-border pt-2 sm:flex xl:border-l xl:border-t-0 xl:pl-4 xl:pt-0">{SIDE.map(button)}</div>
    </section>
  );
}

function DueBox({
  rows,
  overdue,
  drafts,
  onAction,
}: {
  rows: ReferralRow[];
  overdue: Set<string>;
  drafts: ReferralsData["aiDrafts"];
  onAction: (row: ReferralRow) => void;
}) {
  const [phase, setPhase] = useState<PrepareDraftsPhase>({ type: "idle" });
  return (
    <section aria-label="Follow up today" className="rounded-lg border border-border bg-card p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          Follow up today
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground">{rows.length}</span>
        </h2>
        {rows.length > 0 && <PrepareDraftsButton onPhase={setPhase} />}
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nothing due. Nice.</p>
      ) : (
        <ul className="mt-2 flex flex-col">
          {rows.slice(0, 4).map((row) => {
            const kind = row.ask.next_action_kind!;
            const action = primaryAction(row);
            const hasDraft = action?.type === "compose" && !!drafts[row.ask.id]?.[action.kind];
            return (
              <li key={row.ask.id} className="flex items-center justify-between gap-3 py-1">
                <button type="button" onClick={() => onAction(row)} className="min-w-0 truncate text-left text-sm hover:underline">
                  {row.contact.full_name} <span className="text-muted-foreground">· {row.role.company}</span>
                </button>
                <span className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-medium",
                      kind === "thank_you" ? "bg-success-bg text-success-text" : overdue.has(row.ask.id) ? "bg-danger-bg text-danger-text" : "bg-warning-bg text-warning-text",
                    )}
                  >
                    {NEXT_ACTION_LABEL[kind]}
                  </span>
                  {hasDraft && (
                    <Button size="sm" onClick={() => onAction(row)} aria-label={`Review draft for ${row.contact.full_name}`}>
                      Review
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
          {rows.length > 4 && <li className="pt-1 text-xs text-muted-foreground">+{rows.length - 4} more below</li>}
        </ul>
      )}
      <PrepareDraftsResult phase={phase} />
    </section>
  );
}

function StageDots({ stage }: { stage: Stage }) {
  const n = pipelineDots(stage);
  return (
    <div>
      <div className="flex items-center gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("size-1.5 rounded-full", i <= n ? STAGE_DOT[n] : "bg-border")} />
        ))}
        {isOffPipeline(stage) && <span className={cn("ml-1 size-1.5 rounded-full", stage === "closed" ? "bg-subtle-foreground" : "bg-danger")} />}
      </div>
      <span className="mt-1 block text-xs text-muted-foreground">{STAGE_LABEL[stage]}</span>
    </div>
  );
}

function NextChip({ row, now, isDue, isOverdue }: { row: ReferralRow; now: Date; isDue: boolean; isOverdue: boolean }) {
  const { next_action_at: at, next_action_kind: kind } = row.ask;
  if (!at || !kind) return <span className="text-sm text-subtle-foreground">—</span>;
  // A thank-you is due as soon as you're referred; "overdue" would read as a scolding.
  const when = isOverdue && kind !== "thank_you" ? "overdue" : formatUntil(new Date(at), now);
  return (
    <div className="min-w-0">
      <span
        className={cn(
          "inline-block rounded-full px-2 py-0.5 text-xs font-medium",
          !isDue ? "bg-muted text-muted-foreground" : kind === "thank_you" ? "bg-success-bg text-success-text" : isOverdue ? "bg-danger-bg text-danger-text" : "bg-warning-bg text-warning-text",
        )}
      >
        {when}
      </span>
      <span className="mt-1 block truncate text-xs text-muted-foreground">{NEXT_ACTION_LABEL[kind]}</span>
    </div>
  );
}

function Row({
  row,
  now,
  isDue,
  isOverdue,
  onPrimary,
  onReferred,
  onError,
}: {
  row: ReferralRow;
  now: Date;
  isDue: boolean;
  isOverdue: boolean;
  onPrimary: () => void;
  onReferred: () => void;
  onError: (msg: string | null) => void;
}) {
  const primary = primaryAction(row);
  const menu = menuActions(row);
  const [confirm, setConfirm] = useState<"ask" | "person" | null>(null);
  const c = row.contact;

  async function menuEvent(m: (typeof menu)[number]) {
    onError(null);
    if (m.referred) return onReferred();
    const res = await recordAskEvent({ askId: row.ask.id, event: m.event! });
    if (!res.ok) onError(errorText(res, "Couldn't save. Try again."));
  }

  async function remove() {
    const res = confirm === "person" ? await deleteReferralContact({ id: c.id }) : await deleteReferralAsk({ id: row.ask.id });
    setConfirm(null);
    if (!res.ok) onError(errorText(res, "Couldn't delete. Try again."));
  }

  return (
    <li className="flex items-center gap-x-3 px-4 py-3 sm:gap-x-4">
      <span className="hidden size-8 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground sm:flex">
        {initials(c.full_name)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-sm font-medium text-foreground">{c.full_name}</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{RELATIONSHIP_LABEL[c.relationship]}</span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {[c.title, c.company].filter(Boolean).join(", ")}
          {(c.title || c.company) && " → "}
          <span className="text-foreground/80">{row.role.role}</span>
          {row.role.company !== c.company && ` at ${row.role.company}`}
          {row.role.job_ref && <span className="tabular-nums"> · {row.role.job_ref}</span>}
        </p>
        {/* Narrow screens: the hidden Stage (below sm) and Next (below md) columns become a meta line. */}
        <p className="mt-0.5 text-xs text-muted-foreground md:hidden">
          <span className="sm:hidden">{STAGE_LABEL[row.ask.stage]}</span>
          {row.ask.next_action_kind && row.ask.next_action_at && (
            <span className={cn(isDue && "font-medium text-foreground")}>
              <span className="sm:hidden"> · </span>
              {NEXT_ACTION_LABEL[row.ask.next_action_kind]}{" "}
              {isOverdue && row.ask.next_action_kind !== "thank_you" ? "(overdue)" : formatUntil(new Date(row.ask.next_action_at), now)}
            </span>
          )}
        </p>
      </div>
      <div className="hidden w-24 shrink-0 sm:block">
        <StageDots stage={row.ask.stage} />
      </div>
      <div className="hidden w-32 shrink-0 md:block">
        <NextChip row={row} now={now} isDue={isDue} isOverdue={isOverdue} />
      </div>
      <div className="flex shrink-0 items-center justify-end gap-1 sm:w-[124px]">
        {primary && (
          <Button size="sm" variant={isDue ? "default" : "outline"} onClick={onPrimary}>
            {primary.label}
          </Button>
        )}
        <DropdownMenu>
          <Tooltip label="More actions">
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`More actions for ${c.full_name}`}>
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end">
            {c.linkedin_url && (
              <DropdownMenuItem asChild>
                <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  Open LinkedIn profile
                </a>
              </DropdownMenuItem>
            )}
            {menu.map((m) => (
              <DropdownMenuItem key={m.key} onSelect={() => menuEvent(m)}>
                {m.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => setConfirm("ask")}>
              <UserMinus aria-hidden="true" />
              Remove from this role
            </DropdownMenuItem>
            <DropdownMenuItem destructive onSelect={() => setConfirm("person")}>
              <Trash2 aria-hidden="true" />
              Delete person
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">{confirm === "person" ? `Delete ${c.full_name}?` : "Remove from this role?"}</DialogTitle>
            <DialogDescription>
              {confirm === "person"
                ? "This deletes the person, every role you asked them about, and your message history with them. It can't be undone."
                : `This removes ${c.full_name} from ${row.role.role} and deletes that message history. The person stays in your list.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={remove}>
              {confirm === "person" ? "Delete person" : "Remove"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </li>
  );
}

function UnlinkedContacts({ contacts, roles }: { contacts: Tables<"referral_contacts">[]; roles: ReferralsData["roles"] }) {
  const [target, setTarget] = useState<Tables<"referral_contacts"> | null>(null);
  const [role, setRole] = useState<RoleChoice>(() => emptyRoleChoice(roles));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!target) return;
    setSaving(true);
    setError(null);
    const res = await createReferralAsk({ contactId: target.id, ...roleInput(role) });
    setSaving(false);
    if (!res.ok) return setError(errorText(res, "Couldn't save. Try again."));
    setTarget(null);
  }

  return (
    <section aria-label="People without a role" className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">Not asked about a role yet</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {contacts.map((c) => (
          <li key={c.id} className="flex items-center gap-x-4 px-4 py-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground">
              {initials(c.full_name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{c.full_name}</p>
              <p className="text-xs text-muted-foreground">{[c.title, c.company].filter(Boolean).join(", ") || RELATIONSHIP_LABEL[c.relationship]}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setRole(emptyRoleChoice(roles, c.company ?? ""));
                setError(null);
                setTarget(c);
              }}
            >
              Pick a role
            </Button>
          </li>
        ))}
      </ul>
      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">Ask {target?.full_name} about a role</DialogTitle>
          </DialogHeader>
          <RolePicker roles={roles} value={role} onChange={setRole} idPrefix="link" />
          {error && <p className="text-sm text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Add"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
