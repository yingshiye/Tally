"use client";

import { useState } from "react";
import { BookmarkPlus, ChevronDown, ChevronUp, MoveRight, RefreshCw, Trash2 } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { ActionMenu } from "./ActionMenu";
import { useEntrySelection } from "./EntrySelection";
import { LibraryUpdateDialog } from "./LibraryUpdateDialog";
import { SaveEntryToLibraryDialog } from "./SaveEntryToLibraryDialog";
import { useEditor } from "./useEditorController";
import type { ResumeEntry, ResumeSection } from "@/lib/resume/types";

const buttonClass =
  "flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 aria-expanded:bg-muted aria-expanded:text-foreground";

/**
 * Whole-entry actions for the entry last clicked in the preview. They live at a
 * fixed spot in the right panel so reordering never means chasing controls to
 * the edge of the page.
 */
export function SelectedEntryBar() {
  const { draft } = useEditor();
  const { selectedEntryId } = useEntrySelection();
  const entry = draft.entries.find((e) => e.id === selectedEntryId);
  const section = entry && draft.sections.find((s) => s.id === entry.section_id);

  return (
    <div className="sticky top-0 z-20 shrink-0 border-b border-border bg-background p-3 print:hidden">
      {entry && section ? (
        <EntryActions key={entry.id} entry={entry} section={section} />
      ) : (
        <p className="flex h-[3.25rem] items-center text-xs text-muted-foreground">
          Click an entry on the resume to move or remove it.
        </p>
      )}
    </div>
  );
}

function EntryActions({ entry, section }: { entry: ResumeEntry; section: ResumeSection }) {
  const { draft, removeEntry, moveEntryToPosition } = useEditor();
  const [updateOpen, setUpdateOpen] = useState(false);
  const [saveEntryOpen, setSaveEntryOpen] = useState(false);

  const idsIn = (sectionId: string) =>
    draft.entries
      .filter((e) => e.section_id === sectionId)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((e) => e.id);

  const siblingIds = idsIn(section.id);
  const index = siblingIds.indexOf(entry.id);
  const compatibleSections = draft.sections.filter(
    (s) => s.layout_kind === section.layout_kind && s.id !== section.id,
  );
  const name = entry.title || entry.organization || section.title || "Untitled entry";
  const hasLibraryLink = entry.source_block_id !== null;

  const moveWithin = (dir: -1 | 1) => {
    const next = [...siblingIds];
    [next[index], next[index + dir]] = [next[index + dir], next[index]];
    void moveEntryToPosition(entry.id, section.id, next);
  };

  return (
    <div role="group" aria-label={`Actions for ${name}`}>
      <p className="text-xs text-muted-foreground">Selected entry</p>
      <p className="mb-1.5 truncate text-sm font-medium text-foreground">{name}</p>
      {/* The section menu spans this row: anchored to its own button it runs off the panel. */}
      <div className="relative flex items-center gap-1.5">
        {hasLibraryLink ? (
          <IconButton label="View library changes" onClick={() => setUpdateOpen(true)}>
            <RefreshCw className="size-4" />
          </IconButton>
        ) : (
          <IconButton label="Save entry to library" onClick={() => setSaveEntryOpen(true)}>
            <BookmarkPlus className="size-4" />
          </IconButton>
        )}
        <IconButton label="Move entry up" disabled={index <= 0} onClick={() => moveWithin(-1)}>
          <ChevronUp className="size-4" />
        </IconButton>
        <IconButton label="Move entry down" disabled={index >= siblingIds.length - 1} onClick={() => moveWithin(1)}>
          <ChevronDown className="size-4" />
        </IconButton>
        {compatibleSections.length > 0 && (
          <ActionMenu
            label="Move to another section"
            icon={<MoveRight className="size-4" />}
            className={buttonClass}
            menuClassName="left-0 w-auto"
            items={compatibleSections.map((s) => ({
              label: `Move to ${s.title || "Untitled section"}`,
              onSelect: () => void moveEntryToPosition(entry.id, s.id, [...idsIn(s.id), entry.id]),
            }))}
          />
        )}
        {/* Wording matters: this only detaches the entry from this resume.
            The master library block, if there is one, is untouched. */}
        <IconButton label="Remove from this resume" danger onClick={() => void removeEntry(entry.id)}>
          <Trash2 className="size-4" />
        </IconButton>
      </div>

      {updateOpen && <LibraryUpdateDialog entryId={entry.id} open={updateOpen} onOpenChange={setUpdateOpen} />}
      {saveEntryOpen && <SaveEntryToLibraryDialog entryId={entry.id} open={saveEntryOpen} onOpenChange={setSaveEntryOpen} />}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={`${buttonClass} ${danger ? "ml-auto hover:text-destructive" : ""}`}
      >
        {children}
      </button>
    </Tooltip>
  );
}
