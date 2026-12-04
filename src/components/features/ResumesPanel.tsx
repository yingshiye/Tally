"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Copy, Ellipsis, FileText, Pencil, SquarePen, Trash2 } from "lucide-react";
import { formatAgo } from "@/lib/format/relative";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { deleteResume, duplicateResume, setResumeArchived } from "@/lib/resume/resumes";
import type { Resume } from "@/lib/resume/types";
import { AddResumeModal } from "./AddResumeModal";
import { RenameResumeModal } from "./RenameResumeModal";

export function ResumesPanel({
  activeResumes,
  archivedResumes,
}: {
  activeResumes: Resume[];
  archivedResumes: Resume[];
}) {
  const [tab, setTab] = useState<"active" | "archived">("active");
  const resumes = tab === "active" ? activeResumes : archivedResumes;

  return (
    <TooltipProvider>
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-md border border-border p-0.5 ">
          <button
            type="button"
            onClick={() => setTab("active")}
            className={`rounded px-3 py-1 text-sm transition-colors ${
              tab === "active"
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => setTab("archived")}
            className={`rounded px-3 py-1 text-sm transition-colors ${
              tab === "archived"
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Archived
          </button>
        </div>
        <AddResumeModal />
      </div>

      {resumes.length === 0 ? (
        <Card className="items-center justify-center py-12 text-center">
          <p className="text-sm text-muted-foreground">
            {tab === "active" ? "No resumes yet. Create one to get started." : "No archived resumes."}
          </p>
        </Card>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
          {resumes.map((resume) => (
            <ResumeRow key={resume.id} resume={resume} />
          ))}
        </ul>
      )}
    </div>
    </TooltipProvider>
  );
}

function ResumeRow({ resume }: { resume: Resume }) {
  const router = useRouter();
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDuplicate() {
    setBusy(true);
    setError(null);
    const supabase = getSupabaseBrowserClient();
    const result = await duplicateResume(supabase, resume.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.refresh();
  }

  async function handleArchiveToggle() {
    setBusy(true);
    setError(null);
    const supabase = getSupabaseBrowserClient();
    const result = await setResumeArchived(supabase, resume.id, resume.revision, resume.archived_at === null);
    setBusy(false);
    if (!result.ok) {
      setError(
        result.reason === "revision_conflict"
          ? "This resume changed elsewhere — refresh and try again."
          : result.message,
      );
      return;
    }
    router.refresh();
  }

  async function handleDelete() {
    setBusy(true);
    setError(null);
    const supabase = getSupabaseBrowserClient();
    const result = await deleteResume(supabase, resume.id, resume.revision);
    setBusy(false);
    if (!result.ok) {
      setError(
        result.reason === "has_versions"
          ? "This resume has saved versions and can't be permanently deleted — archive it instead."
          : result.reason === "revision_conflict"
            ? "This resume changed elsewhere — refresh and try again."
            : result.message,
      );
      return;
    }
    setDeleteOpen(false);
    router.refresh();
  }

  return (
    <>
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <FileText className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{resume.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {[resume.target_role, resume.target_company].filter(Boolean).join(" · ") ||
                "No target role or company set"}
            </p>
          </div>
        </div>
        <p className="w-28 shrink-0 text-xs text-muted-foreground" suppressHydrationWarning>
          Edited {formatAgo(new Date(resume.updated_at))}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href={`/resumes/${resume.id}`} aria-label={`Open ${resume.name} editor`}>
              <SquarePen aria-hidden="true" />
              Open editor
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={handleDuplicate} disabled={busy} aria-label={`Duplicate ${resume.name}`}>
            <Copy aria-hidden="true" />
            Duplicate
          </Button>
          <DropdownMenu>
            <Tooltip label="Rename, archive, delete">
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`More actions for ${resume.name}`}
                  className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted"
                >
                  <Ellipsis className="size-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent onCloseAutoFocus={(e) => e.preventDefault()}>
              <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
                <Pencil aria-hidden="true" /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem disabled={busy} onSelect={handleArchiveToggle}>
                {resume.archived_at ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
                {resume.archived_at ? "Unarchive" : "Archive"}
              </DropdownMenuItem>
              <DropdownMenuItem destructive onSelect={() => setDeleteOpen(true)}>
                <Trash2 aria-hidden="true" /> Delete permanently
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </li>
      {error && !deleteOpen && (
        <li className="px-4 py-2 text-xs text-danger-text">{error}</li>
      )}

      <RenameResumeModal resume={resume} open={renameOpen} onOpenChange={setRenameOpen} />

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!next) setError(null);
          setDeleteOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">Permanently delete resume?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This removes{" "}
            <span className="font-medium text-foreground">{resume.name}</span> and
            all its sections, entries, and bullets. This can&apos;t be undone.
          </p>
          {error && <p className="text-sm text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={busy}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
