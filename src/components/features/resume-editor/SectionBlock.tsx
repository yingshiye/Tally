"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionMenu } from "./ActionMenu";
import { useEditor } from "./useEditorController";
import { SortableItem } from "./dnd/SortableItem";
import { SortableList } from "./dnd/SortableList";
import { EntryCard } from "./EntryCard";
import { CopyBlockMenu } from "./CopyBlockMenu";
import { DPI } from "@/lib/resume/measure";
import type { ResumeSection } from "@/lib/resume/types";

const PT_TO_PX = DPI / 72;

export function SectionBlock({
  section,
}: {
  section: ResumeSection;
}) {
  const { draft, style, renameSection, deleteSection, addCustomEntry, moveEntryToPosition } = useEditor();
  const [copyOpen, setCopyOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const entries = useMemo(
    () => draft.entries.filter((e) => e.section_id === section.id).sort((a, b) => a.sort_order - b.sort_order),
    [draft.entries, section.id],
  );
  const entryIds = entries.map((e) => e.id);

  const handleDelete = async () => {
    setDeleteError(null);
    if (entries.length > 0) {
      setDeleteError("Remove all entries before deleting this section.");
      return;
    }
    await deleteSection(section.id);
  };

  const headingSize = style.heading_font_size_pt * PT_TO_PX;

  return (
    <SortableItem id={section.id} handleLabel={`Reorder section ${section.title}`}>
      <section>
        <div className={`group/section relative flex items-center gap-1 border-b border-border ${menuOpen ? "outline outline-2 outline-offset-2 outline-primary" : ""}`} style={{ marginBottom: 4 }}>
          <input
            value={section.title}
            onChange={(e) => void renameSection(section.id, e.target.value)}
            aria-label="Section title"
            style={{
              fontSize: headingSize,
              fontWeight: 400,
              fontVariant: "small-caps",
              border: "none",
              outline: "none",
              background: "transparent",
              fontFamily: "inherit",
              flex: 1,
            }}
          />
          <ActionMenu
            label="Section actions"
            onOpenChange={setMenuOpen}
            className="absolute -right-12 top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover/section:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
            items={[{ label: "Delete section", icon: <Trash2 className="h-3.5 w-3.5" />, danger: true, onSelect: () => void handleDelete() }]}
          />
        </div>

        {deleteError && <p className="mb-1 text-xs text-danger-text">{deleteError}</p>}

        <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingLeft: "0.15in" }}>
          <SortableList
            id={`entries:${section.id}`}
            ids={entryIds}
            onReorder={(ids) => {
              // Within-section reorder: any in-section entry id is a valid pivot.
              if (ids.length > 0) void moveEntryToPosition(ids[0], section.id, ids);
            }}
          >
            {entries.map((entry) => (
              <EntryCard key={entry.id} entry={entry} section={section} />
            ))}
          </SortableList>
        </div>

        <div className="mt-1.5 flex items-center gap-2 print:hidden">
          <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-muted-foreground" onClick={() => void addCustomEntry(section.id)}>
            <Plus className="h-3 w-3" /> Add entry
          </Button>
          <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-muted-foreground" onClick={() => setCopyOpen(true)}>
            <BookOpen className="h-3 w-3" /> From library
          </Button>
        </div>

        {copyOpen && <CopyBlockMenu section={section} onClose={() => setCopyOpen(false)} />}
      </section>
    </SortableItem>
  );
}
