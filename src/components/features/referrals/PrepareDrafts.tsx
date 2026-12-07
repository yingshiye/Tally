"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AgentRunView } from "@/lib/referrals/server/agent-handler";
import { cn } from "@/lib/utils";

// What each tool did, in plain words. Anything unknown shows its own name.
const STEP_LABEL: Record<string, string> = {
  list_due_asks: "Found who's due",
  get_ask: "Read the ask",
  get_job_description: "Read the job description",
  list_resumes: "Listed your resumes",
  get_resume_facts: "Read the resume",
  get_style_examples: "Read your sent messages",
  check_draft: "Checked a draft",
  save_draft: "Saved a draft",
};

type Phase = { type: "idle" } | { type: "running" } | { type: "done"; run: AgentRunView } | { type: "error"; message: string };

/** The header button for the due box. Drafts the assistant saves show up on their rows after a refresh. */
export function PrepareDraftsButton({ onPhase }: { onPhase: (p: Phase) => void }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);

  async function run() {
    setRunning(true);
    onPhase({ type: "running" });
    try {
      const res = await fetch("/api/referrals/agent", { method: "POST" });
      const body = (await res.json().catch(() => null)) as (AgentRunView & { message?: string }) | { message?: string } | null;
      if (!res.ok || !body || !("steps" in body)) {
        onPhase({ type: "error", message: (body && "message" in body && body.message) || "Couldn't prepare drafts. Try again, or start from a template." });
      } else {
        onPhase({ type: "done", run: body });
        router.refresh();
      }
    } catch {
      onPhase({ type: "error", message: "Couldn't reach the server. Try again." });
    } finally {
      setRunning(false);
    }
  }

  return (
    <Button size="sm" variant="outline" onClick={run} disabled={running} aria-busy={running}>
      {running ? "Preparing…" : "Prepare drafts"}
    </Button>
  );
}

/** One quiet line under the due rows saying what the assistant did, with the steps a click away. */
export function PrepareDraftsResult({ phase }: { phase: Phase }) {
  const [open, setOpen] = useState(false);
  if (phase.type === "idle") return null;
  if (phase.type === "running") return <p className="mt-2 text-xs text-muted-foreground" role="status">Reading your asks and writing drafts. This takes about 10 seconds.</p>;
  if (phase.type === "error") return <p className="mt-2 text-xs text-danger-text" role="alert">{phase.message}</p>;

  const { run } = phase;
  const secs = Math.max(1, Math.round(run.elapsedMs / 1000));
  const saved = run.drafts.length;
  return (
    <div className="mt-2 text-xs text-muted-foreground" role="status">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="tabular-nums">
          {saved === 0 ? "No drafts saved" : `${saved} draft${saved === 1 ? "" : "s"} saved`} · {run.steps.length} steps · {secs}s
        </span>
        <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {run.reason !== "done" && <p className="mt-1">{run.summary || "The run stopped early."}</p>}
      {open && (
        <>
          <ol className="mt-1.5 flex flex-col gap-1">
            {run.steps.map((s) => (
              <li key={s.index} className="flex items-start gap-2">
                <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", s.calls.some((c) => c.outcome !== "ok") ? "bg-warning" : "bg-success")} aria-hidden="true" />
                <span className="min-w-0">
                  {s.calls.length === 0 ? "Wrote the summary" : s.calls.map((c) => STEP_LABEL[c.name] ?? c.name).join(", ")}
                </span>
              </li>
            ))}
          </ol>
          {run.reason === "done" && run.summary && <p className="mt-1.5">{run.summary}</p>}
          <p className="mt-1.5">Nothing is sent. Review each draft before you copy it.</p>
        </>
      )}
    </div>
  );
}

export type { Phase as PrepareDraftsPhase };
