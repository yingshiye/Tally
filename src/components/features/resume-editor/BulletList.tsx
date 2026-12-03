"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2, BookmarkPlus, Library } from "lucide-react";
import { ActionMenu } from "./ActionMenu";
import { useEditor } from "./useEditorController";
import { SortableItem } from "./dnd/SortableItem";
import { SortableList } from "./dnd/SortableList";
import { SaveAsLibraryBulletDialog } from "./SaveAsLibraryBulletDialog";
import type { ResumeEntryBullet } from "@/lib/resume/types";

export function BulletList({ entryId, hasSourceBlock, addLabel = "Add bullet" }: { entryId: string; hasSourceBlock: boolean; addLabel?: string }) {
  const { draft, library, addCustomBullet, addBulletFromLibrary, reorderBullets } = useEditor();

  const bullets = useMemo(
    () => draft.bullets.filter((b) => b.entry_id === entryId).sort((a, b) => a.sort_order - b.sort_order),
    [draft.bullets, entryId],
  );
  const ids = bullets.map((b) => b.id);
  const entry = draft.entries.find((e) => e.id === entryId);

  // Library bullets from this entry's source block that aren't already present.
  const availableLibraryBullets = useMemo(() => {
    if (!entry?.source_block_id) return [];
    const usedSources = new Set(bullets.map((b) => b.source_bullet_id).filter(Boolean));
    return library.bullets.filter((lb) => lb.block_id === entry.source_block_id && !usedSources.has(lb.id));
  }, [entry, library.bullets, bullets]);

  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);

  return (
    <div style={{ marginTop: 2 }}>
      <ul style={{ listStyle: "disc", paddingLeft: "1.2em", margin: 0 }}>
        <SortableList id={`bullets:${entryId}`} ids={ids} onReorder={(next) => void reorderBullets(entryId, next)}>
          {bullets.map((bullet, i) => (
            <BulletRow
              key={bullet.id}
              bullet={bullet}
              index={i}
              entryLabel={entry?.title || entry?.organization || "Untitled entry"}
            />
          ))}
        </SortableList>
      </ul>

      <div className="mt-1 flex items-center gap-2 print:hidden">
        <button type="button" onClick={() => void addCustomBullet(entryId)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-muted-foreground">
          <Plus className="h-3 w-3" /> {addLabel}
        </button>
        {hasSourceBlock && availableLibraryBullets.length > 0 && (
          <div className="relative">
            <button type="button" onClick={() => setLibraryPickerOpen((o) => !o)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-muted-foreground">
              <Library className="h-3 w-3" /> From library
            </button>
            {libraryPickerOpen && (
              <div className="absolute left-0 top-6 z-20 w-72 rounded-md border border-border bg-card p-1 shadow-md">
                {availableLibraryBullets.map((lb) => (
                  <button
                    key={lb.id}
                    type="button"
                    className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-muted"
                    onClick={() => {
                      void addBulletFromLibrary(entryId, lb.id);
                      setLibraryPickerOpen(false);
                    }}
                  >
                    {lb.content}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function BulletRow({
  bullet,
  index,
  entryLabel,
}: {
  bullet: ResumeEntryBullet;
  index: number;
  entryLabel: string;
}) {
  const { updateBullet, removeBullet } = useEditor();
  const [saveOpen, setSaveOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <li data-bullet-id={bullet.id} className="group relative" style={{ marginBottom: 1 }}>
      <SortableItem id={bullet.id} handleLabel="Reorder bullet">
        <div className={`flex items-start gap-1 rounded-sm ${menuOpen ? "outline outline-2 outline-offset-2 outline-primary" : ""}`}>
          <textarea
            value={bullet.content}
            onChange={(e) => updateBullet(bullet.id, e.target.value)}
            onKeyDown={(e) => {
              // Enter saves/creates a new bullet — never a paragraph break inside one bullet.
              if (e.key === "Enter") e.preventDefault();
            }}
            aria-label={`${entryLabel} — bullet ${index + 1}`}
            rows={1}
            className="flex-1 resize-none overflow-hidden"
            style={{ border: "none", outline: "none", background: "transparent", fontFamily: "inherit", fontSize: "inherit", lineHeight: "inherit" }}
            ref={(el) => {
              if (el) {
                el.style.height = "auto";
                el.style.height = `${el.scrollHeight}px`;
              }
            }}
          />
          <ActionMenu
            label="Bullet actions"
            onOpenChange={setMenuOpen}
            className="absolute -right-6 top-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
            items={[
              { label: "Save as library bullet", icon: <BookmarkPlus className="h-3.5 w-3.5" />, onSelect: () => setSaveOpen(true) },
              { label: "Delete bullet", icon: <Trash2 className="h-3.5 w-3.5" />, danger: true, onSelect: () => void removeBullet(bullet.id) },
            ]}
          />
        </div>
      </SortableItem>
      {saveOpen && <SaveAsLibraryBulletDialog bulletId={bullet.id} open={saveOpen} onOpenChange={setSaveOpen} />}
    </li>
  );
}
