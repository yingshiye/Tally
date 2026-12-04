"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Eye, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatAgo } from "@/lib/format/relative";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Tables } from "@/types/supabase";
import { AddWatchlistModal } from "./AddWatchlistModal";

type WatchlistItem = Tables<"user_watchlist">;

export function WatchlistPanel({
  items,
  userId,
}: {
  items: WatchlistItem[];
  userId: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm tabular-nums text-muted-foreground">
          {items.length === 0
            ? "No pages yet"
            : `${items.filter((i) => i.has_changes).length} of ${items.length} ${items.length === 1 ? "page has" : "pages have"} changed`}
        </p>
        <AddWatchlistModal userId={userId} />
      </div>

      {items.length === 0 ? (
        <Card className="items-center justify-center py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Eye className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-1 text-sm font-medium text-foreground">
            No pages watched yet
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Add a company careers page and you&apos;ll see a dot here when new
            roles open up.
          </p>
        </Card>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
          {items.map((item) => (
            <WatchlistRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function WatchlistRow({ item }: { item: WatchlistItem }) {
  const [markingAsSeen, setMarkingAsSeen] = useState(false);
  const [seenError, setSeenError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const router = useRouter();

  async function handleMarkAsSeen() {
    setSeenError(null);
    setMarkingAsSeen(true);
    const supabase = getSupabaseBrowserClient();

    // has_changes is the only "seen" state and it lives entirely in
    // user_watchlist — no read of the shared url_snapshots row required.
    const { error } = await supabase
      .from("user_watchlist")
      .update({ has_changes: false })
      .eq("id", item.id);

    if (error) {
      setSeenError(error.message);
      setMarkingAsSeen(false);
    } else {
      setMarkingAsSeen(false);
      router.refresh();
    }
  }

  async function handleRemove() {
    setDeleteError(null);
    setDeleting(true);
    const supabase = getSupabaseBrowserClient();
    const { error } = await supabase
      .from("user_watchlist")
      .delete()
      .eq("id", item.id);

    if (error) {
      setDeleteError(error.message);
      setDeleting(false);
    } else {
      setDeleteOpen(false);
      router.refresh();
    }
  }

  return (
    <>
      <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground">
            {item.company.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{item.company}</p>
            <p className="truncate text-xs text-muted-foreground" title={item.url}>
              {hostnameOf(item.url)}
            </p>
          </div>
        </div>

        <div className="w-40 shrink-0">
          {item.has_changes ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-warning-bg px-2.5 py-1 text-xs font-medium text-warning-text">
              <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
              New roles · {formatAgo(new Date(item.updated_at))}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-border" aria-hidden="true" />
              No changes
            </span>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button size="sm" variant={item.has_changes ? "default" : "outline"} asChild>
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              Open page
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
          <div className="flex sm:w-28 sm:justify-end">
            {item.has_changes && (
              <Button size="sm" variant="outline" onClick={handleMarkAsSeen} disabled={markingAsSeen}>
                {markingAsSeen ? "Marking…" : "Mark as seen"}
              </Button>
            )}
          </div>
          <Tooltip label="Remove from watchlist">
            <button
              type="button"
              aria-label={`Remove ${item.company} from watchlist`}
              onClick={() => {
                setDeleteError(null);
                setDeleteOpen(true);
              }}
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-danger-bg hover:text-danger-text"
            >
              <Trash2 className="size-3.5" />
            </button>
          </Tooltip>
        </div>
        {seenError && <p className="w-full text-xs text-danger-text">{seenError}</p>}
      </li>

      {/* Remove confirmation */}
      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!next) setDeleteError(null);
          setDeleteOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-medium">
              Remove from watchlist?
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This will stop monitoring{" "}
            <span className="font-medium text-foreground">{item.company}</span>{" "}
            for new job openings.
          </p>
          {deleteError && (
            <p className="text-sm text-danger-text">{deleteError}</p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleRemove}
              disabled={deleting}
            >
              {deleting ? "Removing…" : "Remove"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
