"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { withTimeout } from "@/lib/utils";
import type { ShareChoices, ShareRecord } from "@/lib/progress/share";

const SUPABASE_TIMEOUT_MS = 10_000;

const SECTIONS: { key: keyof ShareChoices; title: string; detail: string }[] = [
  { key: "include_journey", title: "Application journey", detail: "Counts per stage. No company names." },
  { key: "include_momentum", title: "Weekly momentum", detail: "Applications and problems per week." },
  { key: "include_prep", title: "OA prep", detail: "Problems solved, by difficulty." },
];

const SHARE_COLUMNS = "token,display_name,include_prep,include_journey,include_momentum";

const subscribeNoop = () => () => {};

function Option({
  id,
  title,
  detail,
  checked,
  onChange,
}: {
  id: string;
  title: string;
  detail: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 border-t border-border py-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 accent-primary"
      />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

export function ShareProgressDialog({
  userId,
  initialShare,
  sectionsSupported,
}: {
  userId: string;
  initialShare: ShareRecord | null;
  sectionsSupported: boolean;
}) {
  const [share, setShare] = useState<ShareRecord | null>(initialShare);
  const [name, setName] = useState(initialShare?.display_name ?? "");
  const [showName, setShowName] = useState(Boolean(initialShare?.display_name));
  const [choices, setChoices] = useState<ShareChoices>({
    include_journey: initialShare?.include_journey ?? sectionsSupported,
    include_momentum: initialShare?.include_momentum ?? sectionsSupported,
    include_prep: initialShare?.include_prep ?? true,
  });
  const displayName = showName && name.trim() !== "" ? name.trim() : null;
  const nothingPicked = !Object.values(choices).some(Boolean);
  const changed =
    share !== null &&
    (displayName !== share.display_name || SECTIONS.some(({ key }) => choices[key] !== share[key]));
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const origin = useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => "",
  );
  const url = share ? `${origin}/p/${share.token}` : "";

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    try {
      const { error: actionError } = await withTimeout(action(), SUPABASE_TIMEOUT_MS);
      if (actionError) {
        setError(actionError.message);
        return false;
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createLink() {
    const supabase = getSupabaseBrowserClient();
    let created: ShareRecord | null = null;
    const ok = await run(async () => {
      if (sectionsSupported) {
        const { data, error: insertError } = await supabase
          .from("prep_shares")
          .insert({ user_id: userId, display_name: displayName, ...choices })
          .select(SHARE_COLUMNS)
          .single();
        created = data as ShareRecord | null;
        return { error: insertError };
      }
      const { data, error: insertError } = await supabase
        .from("prep_shares")
        .insert({ user_id: userId, display_name: displayName })
        .select("token,display_name")
        .single();
      created = data ? { ...data, ...choices } : null;
      return { error: insertError };
    });
    if (ok && created) setShare(created);
  }

  async function saveChanges() {
    if (!share) return;
    const supabase = getSupabaseBrowserClient();
    const ok = await run(async () =>
      supabase
        .from("prep_shares")
        .update(sectionsSupported ? { display_name: displayName, ...choices } : { display_name: displayName })
        .eq("user_id", userId),
    );
    if (ok) setShare({ ...share, ...choices, display_name: displayName });
  }

  async function stopSharing() {
    const supabase = getSupabaseBrowserClient();
    const ok = await run(async () =>
      supabase.from("prep_shares").delete().eq("user_id", userId),
    );
    if (ok) setShare(null);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy automatically. Select the link and copy it.");
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Share2 />
          {share ? "Shared" : "Share progress"}
          {share && (
            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-medium">Share your progress</DialogTitle>
          <DialogDescription>
            Anyone with the link can view what you pick. Nothing is shared until you create it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 pt-2">
          <div>
            {sectionsSupported ? (
              SECTIONS.map(({ key, title, detail }) => (
                <Option
                  key={key}
                  id={`share-${key}`}
                  title={title}
                  detail={detail}
                  checked={choices[key]}
                  onChange={(checked) => setChoices((c) => ({ ...c, [key]: checked }))}
                />
              ))
            ) : (
              <p className="border-t border-border py-3 text-xs text-muted-foreground">
                This link shows your OA prep: problems solved, by difficulty.
              </p>
            )}
            <Option
              id="share-show-name"
              title="Show my name"
              detail="Otherwise the page has no name on it."
              checked={showName}
              onChange={setShowName}
            />
            {showName && (
              <div className="flex flex-col gap-1.5 pl-7">
                <Label htmlFor="share-name">Display name</Label>
                <Input
                  id="share-name"
                  placeholder="Ada"
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}
          </div>

          {nothingPicked && (
            <p className="text-sm text-warning-text">Pick at least one thing to share.</p>
          )}

          {share ? (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="share-url">Public link</Label>
                <div className="flex gap-2">
                  <Input id="share-url" readOnly value={url} onFocus={(e) => e.target.select()} />
                  <Button onClick={copyLink} className="gap-1.5">
                    {copied ? <Check /> : <Copy />}
                    {copied ? "Copied" : "Copy link"}
                  </Button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger-text"
                  disabled={busy}
                  onClick={stopSharing}
                >
                  Stop sharing
                </Button>
                <Button variant="outline" disabled={busy || !changed || nothingPicked} onClick={saveChanges}>
                  Save changes
                </Button>
              </div>
            </>
          ) : (
            <Button disabled={busy || nothingPicked} onClick={createLink}>
              Create link
            </Button>
          )}

          {error && (
            <p role="alert" className="text-sm text-danger-text">
              {error}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
