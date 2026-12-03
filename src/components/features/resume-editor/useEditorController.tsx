"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { RpcResult } from "@/lib/resume/rpc";
import type { StyleSettings, TargetLength, LayoutKind, CustomLinks } from "@/lib/resume/types";
import * as sectionsApi from "@/lib/resume/sections";
import * as entriesApi from "@/lib/resume/entries";
import * as resumesApi from "@/lib/resume/resumes";
import * as versionsApi from "@/lib/resume/versions";
import { describeRpcError } from "@/lib/resume/rpc";
import { normalizeStyleSettings } from "@/lib/resume/style";
import { loadResumeDraft } from "@/lib/resume/draft";
import { addLibraryBullet, createLibraryBlock, deleteLibraryBlock, type LibraryBlockInput } from "@/lib/resume/library";
import type { VersionType } from "@/lib/resume/types";
import type { EditorDraft, SaveStatus, LibraryData, TabMessage, UndoThunk, HistoryMode } from "./editor-types";
import type { ResumeEntry, ResumeEntryBullet } from "@/lib/resume/types";

type PerformArgs<T> = {
  call: (rev: number) => Promise<RpcResult<T>>;
  newRevision: (data: T) => number;
  onSuccess: (data: T, newRev: number) => void;
  inverse?: (data: T) => UndoThunk;
  /**
   * Where the inverse goes. "undo" is a new user action (it also clears redo);
   * "redo" is an undo being applied; "replay" is a redo being applied, which
   * goes back on the undo stack without discarding the remaining redos.
   */
  record?: HistoryMode | "undo" | "none";
};

export type EditorController = {
  draft: EditorDraft;
  library: LibraryData;
  style: StyleSettings;
  saveStatus: SaveStatus;
  conflict: boolean;
  canUndo: boolean;
  canRedo: boolean;
  // header
  updateHeader: (patch: Partial<HeaderFields>) => void;
  // sections
  addSection: (title: string, layoutKind: LayoutKind) => Promise<string | null>;
  renameSection: (sectionId: string, title: string) => Promise<void>;
  deleteSection: (sectionId: string) => Promise<void>;
  reorderSections: (orderedIds: string[]) => Promise<void>;
  // entries
  copyBlock: (sectionId: string, blockId: string, bulletIds: string[]) => Promise<void>;
  addCustomEntry: (sectionId: string) => Promise<void>;
  updateEntry: (entryId: string, patch: Partial<EntryFields>) => void;
  removeEntry: (entryId: string) => Promise<void>;
  moveEntryToPosition: (entryId: string, targetSectionId: string, orderedIds: string[]) => Promise<void>;
  // bullets
  addCustomBullet: (entryId: string) => Promise<void>;
  addBulletFromLibrary: (entryId: string, libraryBulletId: string) => Promise<void>;
  updateBullet: (bulletId: string, content: string) => void;
  removeBullet: (bulletId: string) => Promise<void>;
  reorderBullets: (entryId: string, orderedIds: string[]) => Promise<void>;
  saveBulletToLibrary: (bulletId: string, blockId: string) => Promise<string | null>;
  createLibraryBlockAndSaveBullet: (bulletId: string, input: LibraryBlockInput) => Promise<string | null>;
  saveEntryToLibrary: (entryId: string, name: string, defaultSectionTitle: string) => Promise<boolean>;
  applyLibraryUpdate: (entryId: string, sel: entriesApi.ApplyLibraryUpdateSelection) => Promise<boolean>;
  // resume metadata + style
  updateMetadata: (input: { name: string; targetCompany: string | null; targetRole: string | null }) => Promise<boolean>;
  setStyle: (patch: Partial<StyleSettings>) => void;
  setTargetLength: (t: TargetLength) => Promise<void>;
  // undo/redo + conflict
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  reconcile: () => void;
  retryLast: () => void;
  lastError: string | null;
  // ── Step 3 ────────────────────────────────────────────────────────────────
  /** True while a debounced write is scheduled but has not run yet. */
  hasUnsavedChanges: boolean;
  /**
   * Run every scheduled debounced write now and wait for the whole serial
   * queue to drain. Resolves true when the draft is fully persisted.
   * This is what makes "export the saved draft, not the editor state" real.
   */
  flushPendingSaves: () => Promise<boolean>;
  /** The revision currently persisted on the server, as far as this tab knows. */
  currentRevision: () => number;
  /**
   * Mint an immutable version. Never called by autosave — only by the
   * checkpoint button, the export flow, and the submit flow.
   */
  createVersion: (
    versionType: VersionType,
  ) => Promise<{ ok: true; versionId: string; versionNumber: number } | { ok: false; message: string; conflict: boolean }>;
  /** Atomic restore from one of this resume's own versions. */
  restoreFromVersion: (versionId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
};

export type HeaderFields = {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  /** Ordered extra links. Edited as a whole array, never field by field. */
  custom_links: CustomLinks;
};

export type EntryFields = Pick<
  ResumeEntry,
  "title" | "subtitle" | "organization" | "location" | "start_date" | "end_date" | "education_data" | "skills_data"
>;

const Ctx = createContext<EditorController | null>(null);

const entryFields = (e: ResumeEntry): EntryFields => ({
  title: e.title, subtitle: e.subtitle, organization: e.organization, location: e.location,
  start_date: e.start_date, end_date: e.end_date, education_data: e.education_data, skills_data: e.skills_data,
});

export function useEditor(): EditorController {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useEditor must be used within EditorProvider");
  return ctx;
}

export function EditorProvider({
  initialDraft,
  library,
  tabId,
  userId,
  children,
}: {
  initialDraft: EditorDraft;
  library: LibraryData;
  tabId: string;
  userId: string;
  children: React.ReactNode;
}) {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const router = useRouter();
  const [draft, setDraft] = useState<EditorDraft>(initialDraft);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [conflict, setConflict] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [undoDepth, setUndoDepth] = useState(0);
  const [redoDepth, setRedoDepth] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);

  const revisionRef = useRef(initialDraft.resume.revision);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const undoStack = useRef<UndoThunk[]>([]);
  const redoStack = useRef<UndoThunk[]>([]);
  const lastFailedRef = useRef<(() => void) | null>(null);
  // What each field held before the first keystroke of a not-yet-saved edit, so
  // one undo reverts the whole edit rather than the last character.
  const editStartRef = useRef<Map<string, unknown>>(new Map());
  // Removing and restoring a row gives it a new id. Older history entries still
  // name the old one, so they resolve it through this map.
  const aliasRef = useRef<Map<string, string>>(new Map());
  const selfRemove = useRef({
    section: async (id: string, mode: HistoryMode): Promise<void> => void [id, mode],
    entry: async (id: string, mode: HistoryMode): Promise<void> => void [id, mode],
    bullet: async (id: string, mode: HistoryMode): Promise<void> => void [id, mode],
  });
  const draftRef = useRef(initialDraft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const liveId = useCallback((id: string) => {
    let current = id;
    while (aliasRef.current.has(current)) current = aliasRef.current.get(current)!;
    return current;
  }, []);
  // Each pending debounce keeps its timer *and* the work it was going to do,
  // so `flushPendingSaves` can run that work immediately instead of waiting
  // out the delay. Without the stored thunk there would be no way to make
  // "save everything now, then export" reliable.
  const debounceTimers = useRef<Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>>(new Map());
  const conflictRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const resumeId = initialDraft.resume.id;

  const syncStackDepth = useCallback(() => {
    setUndoDepth(undoStack.current.length);
    setRedoDepth(redoStack.current.length);
  }, []);

  /**
   * Schedule a debounced write, replacing any pending write for the same key.
   * `pendingCount` drives the "Unsaved changes" indicator, so it must be
   * decremented on exactly one path — here, when the timer fires.
   */
  const scheduleDebounced = useCallback((key: string, run: () => void, delayMs = 700) => {
    const existing = debounceTimers.current.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      debounceTimers.current.delete(key);
      setPendingCount((n) => Math.max(0, n - 1));
    }
    const fire = () => {
      debounceTimers.current.delete(key);
      setPendingCount((n) => Math.max(0, n - 1));
      run();
    };
    const timer = setTimeout(fire, delayMs);
    debounceTimers.current.set(key, { timer, run: fire });
    setPendingCount((n) => n + 1);
    setSaveStatus((s) => (s === "failed" || s === "offline" ? s : "unsaved"));
  }, []);

  // ── Cross-tab conflict detection via BroadcastChannel ─────────────────────
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(`resume-editor:${resumeId}`);
    channelRef.current = ch;
    ch.onmessage = (ev: MessageEvent<TabMessage>) => {
      const msg = ev.data;
      if (!msg || msg.sourceTabId === tabId || msg.resumeId !== resumeId) return;
      if (msg.revision > revisionRef.current) setConflict(true);
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [resumeId, tabId]);

  const broadcast = useCallback(
    (revision: number) => {
      channelRef.current?.postMessage({ resumeId, revision, sourceTabId: tabId, ts: Date.now() } satisfies TabMessage);
    },
    [resumeId, tabId],
  );

  const enqueue = useCallback(<T,>(op: () => Promise<T>): Promise<T> => {
    const run = queueRef.current.then(op, op);
    queueRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  const perform = useCallback(
    <T,>(args: PerformArgs<T>): Promise<T | null> => {
      const record = args.record ?? "undo";
      const attempt = (): Promise<T | null> => enqueue(async () => {
        // Once the server is known to be ahead, every queued write behind this
        // point is based on a stale revision. Dropping them is what makes this
        // not last-write-wins: nothing newer on the server is ever overwritten,
        // and the local text stays in state for the user to re-apply.
        if (conflictRef.current) return null;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          lastFailedRef.current = () => void attempt();
          setSaveStatus("offline");
          setLastError("You appear to be offline.");
          return null;
        }
        setSaveStatus("saving");
        const result = await args.call(revisionRef.current);
        if (result.ok) {
          const newRev = args.newRevision(result.data);
          revisionRef.current = newRev;
          args.onSuccess(result.data, newRev);
          setDraft((d) => ({ ...d, resume: { ...d.resume, revision: newRev } }));
          lastFailedRef.current = null;
          setSaveStatus("saved");
          setLastError(null);
          broadcast(newRev);
          if (args.inverse && record !== "none") {
            const thunk = args.inverse(result.data);
            if (record === "redo") {
              redoStack.current.push(thunk);
            } else {
              undoStack.current.push(thunk);
              if (record === "undo") redoStack.current = [];
            }
            syncStackDepth();
          }
          return result.data;
        }
        if (result.reason === "revision_conflict") {
          conflictRef.current = true;
          setConflict(true);
          setSaveStatus("failed");
          setLastError(
            "This resume changed somewhere else, so your last change was not saved. Reload to get the latest version — your unsaved text stays on screen until you do.",
          );
          return null;
        }
        setSaveStatus("failed");
        // Raw Postgres/PostgREST text never reaches the UI.
        lastFailedRef.current = () => void attempt();
        setLastError(describeRpcError(result.reason));
        return null;
      });
      return attempt();
    },
    [enqueue, broadcast, syncStackDepth],
  );

  /**
   * Write `to`, and remember how to get back to `from`. Undo and redo are the
   * same call with the two swapped, so they can alternate indefinitely.
   */
  const change = useCallback(
    <V,>(write: (value: V, replaying: boolean) => Omit<PerformArgs<unknown>, "inverse" | "record">, from: V, to: V, record: HistoryMode | "undo" = "undo") => {
      const run = (a: V, b: V, mode: HistoryMode | "undo"): Promise<unknown> =>
        perform({ ...write(b, mode !== "undo"), record: mode, inverse: () => (next) => run(b, a, next) });
      return run(from, to, record);
    },
    [perform],
  );

  // ── Local immutable helpers ───────────────────────────────────────────────
  const patchEntryLocal = useCallback((entryId: string, patch: Partial<ResumeEntry>) => {
    setDraft((d) => ({ ...d, entries: d.entries.map((e) => (e.id === entryId ? { ...e, ...patch } : e)) }));
  }, []);
  const patchBulletLocal = useCallback((bulletId: string, patch: Partial<ResumeEntryBullet>) => {
    setDraft((d) => ({ ...d, bullets: d.bullets.map((b) => (b.id === bulletId ? { ...b, ...patch } : b)) }));
  }, []);

  // Re-load the full draft from the database. Used after operations whose RPCs
  // don't return the ids of newly-created child rows (copy_block_into_section,
  // apply_library_update), so the client state always carries real ids. The
  // client draft is useState-owned, so router.refresh() alone cannot update it.
  //
  // A field with a debounced write still pending (scheduled but not yet fired)
  // has not reached the database yet, so the row this just read back is stale
  // for that field specifically. Keeping the local value there — instead of
  // letting this refetch clobber it — is what stops "copy a block right after
  // editing the header" from reverting the edit: without this guard, the
  // in-flight debounce would later fire reading `headerRef.current`, which the
  // sync effect below would by then have overwritten with the stale value,
  // turning a transient UI flicker into a real, persisted loss.
  const refetchDraft = useCallback(
    async (opts?: { force?: boolean }) => {
      const fresh = await loadResumeDraft(supabase, resumeId);
      if (!fresh) return;
      revisionRef.current = fresh.resume.revision;
      if (opts?.force) {
        setDraft(fresh);
        return;
      }
      setDraft((prev) => {
        const header = debounceTimers.current.has("header") ? prev.header : fresh.header;
        const sections = fresh.sections.map((s) => {
          const local = prev.sections.find((p) => p.id === s.id);
          return local && debounceTimers.current.has(`section:${s.id}`) ? local : s;
        });
        const entries = fresh.entries.map((e) => {
          const local = prev.entries.find((p) => p.id === e.id);
          return local && debounceTimers.current.has(`entry:${e.id}`) ? local : e;
        });
        const bullets = fresh.bullets.map((b) => {
          const local = prev.bullets.find((p) => p.id === b.id);
          return local && debounceTimers.current.has(`bullet:${b.id}`) ? local : b;
        });
        return { ...fresh, header, sections, entries, bullets };
      });
    },
    [supabase, resumeId],
  );

  // Latest-state refs so debounced timer callbacks read current values. Kept
  // in sync two ways: this effect (for state changes that don't go through
  // the update* helpers below, e.g. refetchDraft/restoreFromVersion), and a
  // direct synchronous assignment inside each update* helper itself — the
  // effect alone is not enough, because it only runs after React commits the
  // render, which is too late for a caller that patches state and then
  // immediately flushes the pending write in the same synchronous tick (see
  // CustomLinksDialog.handleSave: updateHeader() followed straight away by
  // flushPendingSaves(), with no render in between).
  const headerRef = useRef(draft.header);
  useEffect(() => {
    headerRef.current = draft.header;
  }, [draft.header]);
  // A ref to the controller itself, so undo/redo thunks can re-invoke the
  // high-level methods without a declaration-order (TDZ) cycle.
  const selfRef = useRef<EditorController | null>(null);

  // ── Header (debounced text) ───────────────────────────────────────────────
  const updateHeader = useCallback(
    (patch: Partial<HeaderFields>) => {
      if (!headerRef.current) return;
      // Synchronous, not via the effect above: a caller may read headerRef
      // through a debounce fired by an immediate flushPendingSaves() call
      // before React has re-rendered, and that read must see this patch.
      const next = { ...headerRef.current, ...patch };
      headerRef.current = next;
      setDraft((d) => (d.header ? { ...d, header: next } : d));
      scheduleDebounced("header", () => {
          const h = headerRef.current;
          if (!h) return;
          void perform({
            call: (rev) =>
              resumesApi.updateResumeHeader(supabase, resumeId, rev, {
                fullName: h.full_name,
                email: h.email,
                phone: h.phone,
                location: h.location,
                linkedinUrl: h.linkedin_url,
                githubUrl: h.github_url,
                portfolioUrl: h.portfolio_url,
                customLinks: h.custom_links,
              }),
            newRevision: (r) => r,
            onSuccess: () => {},
            record: "none",
          });
      });
    },
    [perform, resumeId, supabase, scheduleDebounced],
  );

  // ── Sections ──────────────────────────────────────────────────────────────
  const removeSectionWith = useCallback(
    async (sectionId: string, record: HistoryMode | "undo") => {
      const { sections } = draftRef.current;
      const sec = sections.find((s) => s.id === sectionId);
      if (!sec) return;
      const position = sections.filter((s) => s.sort_order <= sec.sort_order).length;
      await perform({
        call: (rev) => sectionsApi.deleteSection(supabase, resumeId, rev, sectionId),
        newRevision: (r) => r,
        onSuccess: () => setDraft((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== sectionId) })),
        record,
        inverse: () => async (mode) => {
          await perform({
            call: (rev) => sectionsApi.restoreSection(supabase, resumeId, rev, { position, title: sec.title, layoutKind: sec.layout_kind }),
            newRevision: (d) => d[0].revision,
            onSuccess: (d) => {
              aliasRef.current.set(sectionId, d[0].section_id);
              setDraft((p) => ({
                ...p,
                sections: [...p.sections, { ...sec, id: d[0].section_id }].sort((a, b) => a.sort_order - b.sort_order),
              }));
            },
            record: mode,
            inverse: (d) => (next) => selfRemove.current.section(d[0].section_id, next),
          });
        },
      });
    },
    [perform, resumeId, supabase],
  );

  const addSection = useCallback(
    async (title: string, layoutKind: LayoutKind) => {
      let createdId: string | null = null;
      await perform({
        call: (rev) => sectionsApi.createSection(supabase, resumeId, rev, { title, layoutKind }),
        newRevision: (d) => d[0].revision,
        onSuccess: (d, rev) => {
          const newId = d[0].section_id;
          createdId = newId;
          setDraft((prev) => ({
            ...prev,
            sections: [...prev.sections, {
              id: newId, user_id: prev.resume.user_id, resume_id: resumeId, title, layout_kind: layoutKind,
              sort_order: prev.sections.length + 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            }],
          }));
          void rev;
        },
        inverse: (d) => (mode) => removeSectionWith(liveId(d[0].section_id), mode),
      });
      return createdId;
    },
    [perform, resumeId, supabase, removeSectionWith, liveId],
  );

  const renameSection = useCallback(
    async (sectionId: string, title: string) => {
      const key = `section:${sectionId}`;
      const current = draftRef.current.sections.find((s) => s.id === sectionId);
      if (!current) return;
      if (!editStartRef.current.has(key)) editStartRef.current.set(key, current.title);
      const patch = (id: string, value: string) =>
        setDraft((p) => ({ ...p, sections: p.sections.map((s) => (s.id === id ? { ...s, title: value } : s)) }));
      // Shown at once: an input that waits for the server drops keystrokes.
      draftRef.current = {
        ...draftRef.current,
        sections: draftRef.current.sections.map((s) => (s.id === sectionId ? { ...s, title } : s)),
      };
      patch(sectionId, title);
      scheduleDebounced(key, () => {
        const now = draftRef.current.sections.find((s) => s.id === sectionId)?.title;
        // A cleared heading is mid-retype; it is saved once there is text again.
        if (now === undefined || now.trim() === "") {
          setSaveStatus((status) => (status === "unsaved" ? "saved" : status));
          return;
        }
        const before = editStartRef.current.get(key) as string;
        editStartRef.current.delete(key);
        void change(
          (value: string, replaying) => ({
            call: (rev) => {
              if (replaying) patch(liveId(sectionId), value);
              return sectionsApi.renameSection(supabase, resumeId, rev, liveId(sectionId), value);
            },
            newRevision: (r) => r as number,
            onSuccess: () => {},
          }),
          before,
          now,
        );
      });
    },
    [resumeId, supabase, scheduleDebounced, change, liveId],
  );

  const deleteSection = useCallback(
    (sectionId: string) => removeSectionWith(sectionId, "undo"),
    [removeSectionWith],
  );

  const reorderSections = useCallback(
    async (orderedIds: string[]) => {
      const prevOrder = [...draftRef.current.sections].sort((a, b) => a.sort_order - b.sort_order).map((s) => s.id);
      await change(
        (order: string[]) => ({
          call: (rev) => sectionsApi.reorderSections(supabase, resumeId, rev, order.map(liveId)),
          newRevision: (r) => r as number,
          onSuccess: () => {
            const ids = order.map(liveId);
            setDraft((p) => ({ ...p, sections: p.sections.map((s) => ({ ...s, sort_order: ids.indexOf(s.id) + 1 })) }));
          },
        }),
        prevOrder,
        orderedIds,
      );
    },
    [resumeId, supabase, change, liveId],
  );

  // ── Entries ───────────────────────────────────────────────────────────────
  const removeEntryWith = useCallback(
    async (entryId: string, record: HistoryMode | "undo") => {
      const { entries, bullets } = draftRef.current;
      const entry = entries.find((e) => e.id === entryId);
      if (!entry) return;
      const entryBullets = bullets.filter((b) => b.entry_id === entryId).sort((a, b) => a.sort_order - b.sort_order);
      const sectionEntries = entries.filter((e) => e.section_id === entry.section_id).sort((a, b) => a.sort_order - b.sort_order);
      const position = sectionEntries.findIndex((e) => e.id === entryId) + 1;
      const snapshot = {
        sectionId: entry.section_id, position,
        title: entry.title, subtitle: entry.subtitle, organization: entry.organization, location: entry.location,
        startDate: entry.start_date, endDate: entry.end_date, educationData: entry.education_data, skillsData: entry.skills_data,
        sourceBlockId: entry.source_block_id,
        bullets: entryBullets.map((b) => ({ content: b.content, source_bullet_id: b.source_bullet_id })),
      };
      await perform({
        call: (rev) => entriesApi.removeEntry(supabase, resumeId, rev, entryId),
        newRevision: (r) => r,
        onSuccess: () =>
          setDraft((p) => ({
            ...p,
            entries: p.entries.filter((e) => e.id !== entryId),
            bullets: p.bullets.filter((b) => b.entry_id !== entryId),
          })),
        record,
        inverse: () => async (mode) => {
          const sectionId = liveId(snapshot.sectionId);
          await perform({
            call: (rev) => entriesApi.restoreEntry(supabase, resumeId, rev, { ...snapshot, sectionId }),
            newRevision: (d) => d[0].revision,
            onSuccess: (d) => {
              aliasRef.current.set(entryId, d[0].entry_id);
              entryBullets.forEach((b, i) => aliasRef.current.set(b.id, d[0].bullet_ids[i]));
              const newEntry: ResumeEntry = { ...entry, id: d[0].entry_id, section_id: sectionId };
              const newBullets: ResumeEntryBullet[] = entryBullets.map((b, i) => ({
                ...b, id: d[0].bullet_ids[i], entry_id: d[0].entry_id,
              }));
              setDraft((p) => ({ ...p, entries: [...p.entries, newEntry], bullets: [...p.bullets, ...newBullets] }));
            },
            record: mode,
            inverse: (d) => (next) => selfRemove.current.entry(d[0].entry_id, next),
          });
        },
      });
    },
    [perform, resumeId, supabase, liveId],
  );
  const removeEntry = useCallback((entryId: string) => removeEntryWith(entryId, "undo"), [removeEntryWith]);

  const copyBlock = useCallback(
    async (sectionId: string, blockId: string, bulletIds: string[]) => {
      await perform({
        call: (rev) => entriesApi.copyBlockIntoSection(supabase, resumeId, rev, sectionId, blockId, bulletIds),
        newRevision: (d) => d[0].revision,
        // The RPC mints new bullet ids we don't receive — re-fetch for real ids.
        onSuccess: () => void refetchDraft(),
        inverse: (d) => (mode) => removeEntryWith(liveId(d[0].entry_id), mode),
      });
    },
    [perform, resumeId, supabase, refetchDraft, removeEntryWith, liveId],
  );

  const addCustomEntry = useCallback(
    async (sectionId: string) => {
      await perform({
        call: (rev) => entriesApi.addCustomEntry(supabase, resumeId, rev, sectionId, { title: "" }),
        newRevision: (d) => d[0].revision,
        onSuccess: (d) => {
          const now = new Date().toISOString();
          setDraft((p) => ({
            ...p,
            entries: [...p.entries, {
              id: d[0].entry_id, user_id: p.resume.user_id, resume_id: resumeId, section_id: sectionId,
              source_block_id: null, source_block_updated_at: null,
              title: "", subtitle: null, organization: null, location: null, start_date: null, end_date: null,
              education_data: null, skills_data: null,
              sort_order: p.entries.filter((e) => e.section_id === sectionId).length + 1,
              created_at: now, updated_at: now,
            }],
          }));
        },
        inverse: (d) => (mode) => removeEntryWith(liveId(d[0].entry_id), mode),
      });
    },
    [perform, resumeId, supabase, removeEntryWith, liveId],
  );

  const entriesRef = useRef(draft.entries);
  useEffect(() => {
    entriesRef.current = draft.entries;
  }, [draft.entries]);
  const updateEntry = useCallback(
    (entryId: string, patch: Partial<EntryFields>) => {
      const key = `entry:${entryId}`;
      const prev = entriesRef.current.find((e) => e.id === entryId);
      if (prev && !editStartRef.current.has(key)) editStartRef.current.set(key, entryFields(prev));
      patchEntryLocal(entryId, patch);
      scheduleDebounced(key, () => {
          const e = entriesRef.current.find((x) => x.id === entryId);
          const before = editStartRef.current.get(key) as EntryFields | undefined;
          editStartRef.current.delete(key);
          if (!e || !before) return;
          void change(
            (v: EntryFields, replaying) => ({
              call: (rev) => {
                if (replaying) patchEntryLocal(liveId(entryId), v);
                return entriesApi.updateEntry(supabase, resumeId, rev, liveId(entryId), {
                  title: v.title, subtitle: v.subtitle, organization: v.organization, location: v.location,
                  startDate: v.start_date, endDate: v.end_date,
                  educationData: v.education_data ?? undefined, skillsData: v.skills_data ?? undefined,
                });
              },
              newRevision: (r) => r as number,
              onSuccess: () => {},
            }),
            before,
            entryFields(e),
          );
      });
    },
    [resumeId, supabase, patchEntryLocal, scheduleDebounced, change, liveId],
  );

  const moveEntryToPosition = useCallback(
    async (entryId: string, targetSectionId: string, orderedIds: string[]) => {
      const { entries } = draftRef.current;
      const entry = entries.find((e) => e.id === entryId);
      if (!entry) return;
      const prevOrder = entries.filter((e) => e.section_id === entry.section_id).sort((a, b) => a.sort_order - b.sort_order).map((e) => e.id);
      await change(
        (to: { sectionId: string; order: string[] }) => ({
          call: (rev) => entriesApi.moveEntryToPosition(supabase, resumeId, rev, liveId(entryId), liveId(to.sectionId), to.order.map(liveId)),
          newRevision: (d) => (d as { revision: number }[])[0].revision,
          onSuccess: () => {
            const id = liveId(entryId);
            const section = liveId(to.sectionId);
            const order = to.order.map(liveId);
            setDraft((p) => ({
              ...p,
              entries: p.entries
                .map((e) => (e.id === id ? { ...e, section_id: section } : e))
                .map((e) => (e.section_id === section ? { ...e, sort_order: order.indexOf(e.id) + 1 } : e)),
            }));
          },
        }),
        { sectionId: entry.section_id, order: prevOrder },
        { sectionId: targetSectionId, order: orderedIds },
      );
    },
    [resumeId, supabase, change, liveId],
  );

  // ── Bullets ───────────────────────────────────────────────────────────────
  const removeBulletWith = useCallback(
    async (bulletId: string, record: HistoryMode | "undo") => {
      const { bullets } = draftRef.current;
      const bullet = bullets.find((b) => b.id === bulletId);
      if (!bullet) return;
      const entryBullets = bullets.filter((b) => b.entry_id === bullet.entry_id).sort((a, b) => a.sort_order - b.sort_order);
      const position = entryBullets.findIndex((b) => b.id === bulletId) + 1;
      await perform({
        call: (rev) => entriesApi.removeEntryBullet(supabase, resumeId, rev, bulletId),
        newRevision: (r) => r,
        onSuccess: () => setDraft((p) => ({ ...p, bullets: p.bullets.filter((b) => b.id !== bulletId) })),
        record,
        inverse: () => async (mode) => {
          const entryId = liveId(bullet.entry_id);
          await perform({
            call: (rev) => entriesApi.restoreBullet(supabase, resumeId, rev, entryId, position, bullet.content, bullet.source_bullet_id),
            newRevision: (d) => d[0].revision,
            onSuccess: (d) => {
              aliasRef.current.set(bulletId, d[0].bullet_id);
              setDraft((p) => ({ ...p, bullets: [...p.bullets, { ...bullet, id: d[0].bullet_id, entry_id: entryId }] }));
            },
            record: mode,
            inverse: (d) => (next) => selfRemove.current.bullet(d[0].bullet_id, next),
          });
        },
      });
    },
    [perform, resumeId, supabase, liveId],
  );

  const addCustomBullet = useCallback(
    async (entryId: string) => {
      await perform({
        call: (rev) => entriesApi.addCustomBullet(supabase, resumeId, rev, entryId, "New bullet"),
        newRevision: (d) => d[0].revision,
        onSuccess: (d) => {
          setDraft((p) => ({
            ...p,
            bullets: [...p.bullets, {
              id: d[0].bullet_id, user_id: p.resume.user_id, resume_id: resumeId, entry_id: entryId,
              source_bullet_id: null, content: "New bullet",
              sort_order: p.bullets.filter((b) => b.entry_id === entryId).length + 1,
              created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            }],
          }));
        },
        inverse: (d) => (mode) => removeBulletWith(liveId(d[0].bullet_id), mode),
      });
    },
    [perform, resumeId, supabase, removeBulletWith, liveId],
  );

  const addBulletFromLibrary = useCallback(
    async (entryId: string, libraryBulletId: string) => {
      const libBullet = library.bullets.find((b) => b.id === libraryBulletId);
      await perform({
        call: (rev) => entriesApi.addBulletFromLibrary(supabase, resumeId, rev, entryId, libraryBulletId),
        newRevision: (d) => d[0].revision,
        onSuccess: (d) => {
          const now = new Date().toISOString();
          setDraft((p) => ({
            ...p,
            bullets: [...p.bullets, {
              id: d[0].bullet_id, user_id: p.resume.user_id, resume_id: resumeId, entry_id: entryId,
              source_bullet_id: libraryBulletId, content: libBullet?.content ?? "",
              sort_order: p.bullets.filter((b) => b.entry_id === entryId).length + 1,
              created_at: now, updated_at: now,
            }],
          }));
        },
        inverse: (d) => (mode) => removeBulletWith(liveId(d[0].bullet_id), mode),
      });
    },
    [perform, resumeId, supabase, library.bullets, removeBulletWith, liveId],
  );

  const bulletsRef = useRef(draft.bullets);
  useEffect(() => {
    bulletsRef.current = draft.bullets;
  }, [draft.bullets]);
  const updateBullet = useCallback(
    (bulletId: string, content: string) => {
      const key = `bullet:${bulletId}`;
      const prev = bulletsRef.current.find((b) => b.id === bulletId);
      if (prev && !editStartRef.current.has(key)) editStartRef.current.set(key, prev.content);
      patchBulletLocal(bulletId, { content });
      scheduleDebounced(key, () => {
          const b = bulletsRef.current.find((x) => x.id === bulletId);
          const before = editStartRef.current.get(key) as string | undefined;
          editStartRef.current.delete(key);
          if (!b || before === undefined) return;
          void change(
            (value: string, replaying) => ({
              call: (rev) => {
                if (replaying) patchBulletLocal(liveId(bulletId), { content: value });
                return entriesApi.updateEntryBullet(supabase, resumeId, rev, liveId(bulletId), value);
              },
              newRevision: (r) => r as number,
              onSuccess: () => {},
            }),
            before,
            b.content,
          );
      });
    },
    [resumeId, supabase, patchBulletLocal, scheduleDebounced, change, liveId],
  );

  const removeBullet = useCallback((bulletId: string) => removeBulletWith(bulletId, "undo"), [removeBulletWith]);
  // Lets a redo remove a restored row without a declaration-order cycle.
  useEffect(() => {
    selfRemove.current = { section: removeSectionWith, entry: removeEntryWith, bullet: removeBulletWith };
  }, [removeSectionWith, removeEntryWith, removeBulletWith]);

  const reorderBullets = useCallback(
    async (entryId: string, orderedIds: string[]) => {
      const prevOrder = draftRef.current.bullets.filter((b) => b.entry_id === entryId).sort((a, b) => a.sort_order - b.sort_order).map((b) => b.id);
      await change(
        (order: string[]) => ({
          call: (rev) => entriesApi.reorderEntryBullets(supabase, resumeId, rev, liveId(entryId), order.map(liveId)),
          newRevision: (r) => r as number,
          onSuccess: () => {
            const ids = order.map(liveId);
            setDraft((p) => ({
              ...p,
              bullets: p.bullets.map((b) => (b.entry_id === liveId(entryId) ? { ...b, sort_order: ids.indexOf(b.id) + 1 } : b)),
            }));
          },
        }),
        prevOrder,
        orderedIds,
      );
    },
    [resumeId, supabase, change, liveId],
  );

  const saveBulletToLibrary = useCallback(
    async (bulletId: string, blockId: string): Promise<string | null> => {
      const data = await perform({
        call: (rev) => entriesApi.saveBulletAsLibraryBullet(supabase, resumeId, rev, bulletId, blockId),
        newRevision: (d) => d[0].revision,
        onSuccess: (d) => {
          patchBulletLocal(bulletId, { source_bullet_id: d[0].library_bullet_id });
          router.refresh(); // refresh library data (a prop) so the new bullet appears
        },
      });
      return data ? data[0].library_bullet_id : null;
    },
    [perform, resumeId, supabase, patchBulletLocal, router],
  );

  const createLibraryBlockAndSaveBullet = useCallback(
    async (bulletId: string, input: LibraryBlockInput): Promise<string | null> => {
      const block = await createLibraryBlock(supabase, userId, input);
      const libraryBulletId = await saveBulletToLibrary(bulletId, block.id);
      if (!libraryBulletId) {
        // saveBulletToLibrary already surfaced a user-facing error (via
        // setLastError/perform). Roll the block back rather than leave an
        // orphaned, bulletless block a retry would then duplicate.
        await deleteLibraryBlock(supabase, block.id).catch(() => {});
      }
      return libraryBulletId;
    },
    [supabase, userId, saveBulletToLibrary],
  );

  const saveEntryToLibrary = useCallback(
    async (entryId: string, name: string, defaultSectionTitle: string): Promise<boolean> => {
      const entry = draft.entries.find((item) => item.id === entryId);
      const section = entry ? draft.sections.find((item) => item.id === entry.section_id) : undefined;
      if (!entry || !section) return false;

      let blockId: string | null = null;
      try {
        const block = await createLibraryBlock(supabase, userId, {
          name,
          defaultSectionTitle,
          layoutKind: section.layout_kind,
          title: entry.title,
          subtitle: entry.subtitle,
          organization: entry.organization,
          location: entry.location,
          startDate: entry.start_date,
          endDate: entry.end_date,
          educationData: entry.education_data,
          skillsData: entry.skills_data,
        });
        blockId = block.id;
        const bullets = draft.bullets
          .filter((bullet) => bullet.entry_id === entryId)
          .sort((a, b) => a.sort_order - b.sort_order);
        for (const bullet of bullets) {
          await addLibraryBullet(supabase, userId, block.id, bullet.content);
        }
        router.refresh();
        return true;
      } catch {
        if (blockId) await deleteLibraryBlock(supabase, blockId).catch(() => {});
        return false;
      }
    },
    [draft.entries, draft.sections, draft.bullets, supabase, userId, router],
  );

  const applyLibraryUpdate = useCallback(
    async (entryId: string, sel: entriesApi.ApplyLibraryUpdateSelection): Promise<boolean> => {
      const data = await perform({
        call: (rev) => entriesApi.applyLibraryUpdate(supabase, resumeId, rev, entryId, sel),
        newRevision: (d) => d[0].revision,
        // Adds/updates/removes multiple bullets with new ids — re-fetch for truth.
        onSuccess: () => void refetchDraft(),
      });
      return data !== null;
    },
    [perform, resumeId, supabase, refetchDraft],
  );

  // ── Style + target length ─────────────────────────────────────────────────
  const style = useMemo(() => normalizeStyleSettings(draft.resume.style_settings), [draft.resume.style_settings]);
  const styleRef = useRef(style);
  useEffect(() => {
    styleRef.current = style;
  }, [style]);

  const setStyle = useCallback(
    (patch: Partial<StyleSettings>) => {
      const before = styleRef.current;
      const next = normalizeStyleSettings({ ...before, ...patch });
      void change(
        (value: StyleSettings, replaying) => ({
          call: (rev) => {
            if (replaying) setDraft((p) => ({ ...p, resume: { ...p.resume, style_settings: value } }));
            return resumesApi.updateResumeStyle(supabase, resumeId, rev, value);
          },
          newRevision: (r) => r as number,
          onSuccess: () => {},
        }),
        before,
        next,
      );
      // Shown before its turn in the write queue comes up.
      setDraft((p) => ({ ...p, resume: { ...p.resume, style_settings: next } }));
    },
    [resumeId, supabase, change],
  );

  const setTargetLength = useCallback(
    async (t: TargetLength) => {
      const before = draftRef.current.resume.target_length as TargetLength;
      setDraft((p) => ({ ...p, resume: { ...p.resume, target_length: t } }));
      await change(
        (value: TargetLength, replaying) => ({
          call: (rev) => {
            if (replaying) setDraft((p) => ({ ...p, resume: { ...p.resume, target_length: value } }));
            return resumesApi.updateResumeTargetLength(supabase, resumeId, rev, value);
          },
          newRevision: (r) => r as number,
          onSuccess: () => {},
        }),
        before,
        t,
      );
    },
    [resumeId, supabase, change],
  );

  // ── Resume metadata ───────────────────────────────────────────────────────
  const updateMetadata = useCallback(
    async (input: { name: string; targetCompany: string | null; targetRole: string | null }) => {
      const { resume } = draftRef.current;
      const result = await change(
        (value: typeof input) => ({
          call: (rev) => resumesApi.updateResumeMetadata(supabase, resumeId, rev, value),
          newRevision: (r) => r as number,
          onSuccess: () =>
            setDraft((p) => ({
              ...p,
              resume: { ...p.resume, name: value.name, target_company: value.targetCompany, target_role: value.targetRole },
            })),
        }),
        { name: resume.name, targetCompany: resume.target_company, targetRole: resume.target_role },
        input,
      );
      return result !== null;
    },
    [resumeId, supabase, change],
  );

  // ── Step 3: flush, versions, restore ──────────────────────────────────────
  const flushPendingSaves = useCallback(async (): Promise<boolean> => {
    // Fire every pending debounce right now…
    for (const [, entry] of [...debounceTimers.current]) {
      clearTimeout(entry.timer);
      entry.run();
    }
    // …then wait for the serial write queue to drain past them. Enqueuing a
    // no-op is enough: the queue runs strictly in order.
    await enqueue(async () => undefined);
    return !conflictRef.current && debounceTimers.current.size === 0;
  }, [enqueue]);

  const currentRevision = useCallback(() => revisionRef.current, []);

  const versionInFlight = useRef(false);
  const createVersion = useCallback(
    async (versionType: VersionType) => {
      // A second click while the first request is open would mint a duplicate
      // version, and versions cannot be deleted.
      if (versionInFlight.current) {
        return { ok: false as const, message: "A version is already being created.", conflict: false };
      }
      versionInFlight.current = true;
      try {
        const result = await enqueue(() =>
          versionsApi.createResumeVersion(supabase, resumeId, revisionRef.current, versionType),
        );
        if (result.ok) {
          const row = result.data[0];
          // create_resume_version deliberately does not bump the draft
          // revision — a checkpoint is a photograph, not an edit.
          return { ok: true as const, versionId: row.version_id, versionNumber: row.version_number };
        }
        if (result.reason === "revision_conflict") {
          conflictRef.current = true;
          setConflict(true);
          return { ok: false as const, message: describeRpcError(result.reason), conflict: true };
        }
        return { ok: false as const, message: describeRpcError(result.reason), conflict: false };
      } finally {
        versionInFlight.current = false;
      }
    },
    [enqueue, resumeId, supabase],
  );

  const restoreInFlight = useRef(false);
  const restoreFromVersion = useCallback(
    async (versionId: string) => {
      if (restoreInFlight.current) {
        return { ok: false as const, message: "A restore is already running." };
      }
      restoreInFlight.current = true;
      try {
        setSaveStatus("saving");
        const result = await enqueue(() =>
          versionsApi.restoreResumeFromVersion(supabase, resumeId, revisionRef.current, versionId),
        );
        if (!result.ok) {
          if (result.reason === "revision_conflict") {
            conflictRef.current = true;
            setConflict(true);
            setSaveStatus("failed");
            setLastError(describeRpcError(result.reason));
          } else {
            // The restore is atomic, so the draft is as saved as it was before;
            // leaving "failed" here would lock every Restore button.
            setSaveStatus("saved");
          }
          return { ok: false as const, message: describeRpcError(result.reason) };
        }
        // The restore replaced every section/entry/bullet with new rows, so
        // local ids are all stale — re-read rather than trying to patch.
        // Forced: a restore is an intentional, atomic full replace, so it must
        // win even over a field with a (stale, pre-restore) pending debounce.
        revisionRef.current = result.data;
        await refetchDraft({ force: true });
        undoStack.current = [];
        redoStack.current = [];
        editStartRef.current.clear();
        aliasRef.current.clear();
        syncStackDepth();
        setSaveStatus("saved");
        setLastError(null);
        broadcast(result.data);
        return { ok: true as const };
      } finally {
        restoreInFlight.current = false;
      }
    },
    [enqueue, resumeId, supabase, refetchDraft, syncStackDepth, broadcast],
  );

  // ── Undo / redo ───────────────────────────────────────────────────────────
  const undo = useCallback(async () => {
    if (conflict) return;
    // Anything still being typed is saved first, so it is what gets undone.
    await flushPendingSaves();
    const thunk = undoStack.current.pop();
    syncStackDepth();
    if (thunk) await thunk("redo");
  }, [conflict, syncStackDepth, flushPendingSaves]);
  const redo = useCallback(async () => {
    if (conflict) return;
    await flushPendingSaves();
    const thunk = redoStack.current.pop();
    syncStackDepth();
    if (thunk) await thunk("replay");
  }, [conflict, syncStackDepth, flushPendingSaves]);

  const reconcile = useCallback(() => {
    router.refresh();
    setConflict(false);
    window.location.reload();
  }, [router]);

  const retryLast = useCallback(() => {
    const t = lastFailedRef.current;
    if (t) t();
  }, []);

  const hasUnsavedChanges = pendingCount > 0;
  // "Unsaved changes" must win over a stale "Saved": a debounce scheduled
  // after the last successful write means the screen is ahead of the server.
  const effectiveStatus: SaveStatus =
    hasUnsavedChanges && saveStatus !== "saving" && saveStatus !== "failed" && saveStatus !== "offline"
      ? "unsaved"
      : saveStatus;

  const controller: EditorController = {
    draft, library, style, saveStatus: effectiveStatus, conflict,
    canUndo: undoDepth > 0, canRedo: redoDepth > 0,
    updateHeader, addSection, renameSection, deleteSection, reorderSections,
    copyBlock, addCustomEntry, updateEntry, removeEntry, moveEntryToPosition,
    addCustomBullet, addBulletFromLibrary, updateBullet, removeBullet, reorderBullets,
    saveBulletToLibrary, createLibraryBlockAndSaveBullet, saveEntryToLibrary, applyLibraryUpdate,
    updateMetadata, setStyle, setTargetLength, undo, redo, reconcile, retryLast, lastError,
    hasUnsavedChanges, flushPendingSaves, currentRevision, createVersion, restoreFromVersion,
  };

  useEffect(() => {
    selfRef.current = controller;
  });

  return <Ctx.Provider value={controller}>{children}</Ctx.Provider>;
}
