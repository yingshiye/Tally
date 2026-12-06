"use client";

import { useState } from "react";
import { Library, FileText, SlidersHorizontal, MonitorSmartphone, PanelRightClose, PanelRightOpen } from "lucide-react";
import { EditorProvider } from "./useEditorController";
import { MeasurementProvider } from "./MeasurementContext";
import { EditorTopBar } from "./EditorTopBar";
import { ModuleLibraryPanel } from "./ModuleLibraryPanel";
import { ResumePreview, type ResumeView } from "./ResumePreview";
import { SettingsPanel } from "./SettingsPanel";
import { EntrySelectionProvider } from "./EntrySelection";
import { SelectedEntryBar } from "./SelectedEntryBar";
import { ResumeCheckPanel } from "./ResumeCheckPanel";
import { ResumeMeasurementDocument } from "./ResumeMeasurementDocument";
import { SubmitForApplicationPanel, type SubmitTargetApplication } from "./SubmitForApplicationPanel";
import { Tooltip } from "@/components/ui/tooltip";
import type { EditorDraft, LibraryData } from "./editor-types";
import "@/app/resume-print.css";

type Pane = "library" | "resume" | "settings";

const PANES: { id: Pane; label: string; icon: typeof Library }[] = [
  { id: "library", label: "Library", icon: Library },
  { id: "resume", label: "Resume", icon: FileText },
  { id: "settings", label: "Settings", icon: SlidersHorizontal },
];

export function ResumeEditor({
  initialDraft,
  library,
  userId,
  application,
}: {
  initialDraft: EditorDraft;
  library: LibraryData;
  userId: string;
  /** Present only when the editor was opened from an application. */
  application?: SubmitTargetApplication | null;
}) {
  // A stable per-tab id for BroadcastChannel conflict attribution.
  const [tabId] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
  );
  // Below xl the three columns cannot all be usable at once, so they become
  // tabs instead of three unreadable slivers. The Letter page keeps its real
  // layout width and is scaled to fit the column until the user picks a zoom.
  const [pane, setPane] = useState<Pane>("resume");
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const [view, setView] = useState<ResumeView>("edit");
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  // Picking a different entry reopens a collapsed panel, since its actions live
  // there. Further clicks in the same entry leave the panel as the user set it.
  const selectEntry = (entryId: string) => {
    if (entryId === selectedEntryId) return;
    setSelectedEntryId(entryId);
    setSettingsCollapsed(false);
  };

  return (
    <EditorProvider initialDraft={initialDraft} library={library} tabId={tabId} userId={userId}>
      <MeasurementProvider>
        <EntrySelectionProvider value={{ selectedEntryId, selectEntry }}>
          <ResumeMeasurementDocument />
          <div className="flex h-[calc(100dvh-3.5rem)] flex-col md:h-dvh">
            <EditorTopBar userId={userId} />
            {application && <SubmitForApplicationPanel application={application} />}

            {/* Tab bar: only present on narrow screens. */}
            <div
              className="flex items-center gap-1 border-b border-border px-2 py-1.5 xl:hidden print:hidden "
              role="tablist"
              aria-label="Editor panes"
            >
              {PANES.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`editor-tab-${id}`}
                  aria-selected={pane === id}
                  aria-controls={`editor-pane-${id}`}
                  onClick={() => setPane(id)}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 ${
                    pane === id
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>

            <div className={`grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden ${settingsCollapsed ? "xl:grid-cols-[260px_1fr_44px]" : "xl:grid-cols-[260px_1fr_340px]"}`}>
              <div
                role="tabpanel"
                id="editor-pane-library"
                aria-labelledby="editor-tab-library"
                className={`overflow-y-auto ${pane === "library" ? "" : "hidden"} xl:block`}
              >
                <ModuleLibraryPanel />
              </div>

              <div
                role="tabpanel"
                id="editor-pane-resume"
                aria-labelledby="editor-tab-resume"
                className={`overflow-hidden ${pane === "resume" ? "" : "hidden"} xl:block`}
              >
                <ResumePreview view={view} onViewChange={setView} />
              </div>

              <aside
                role="tabpanel"
                id="editor-pane-settings"
                aria-labelledby="editor-tab-settings"
                className={`flex-col overflow-y-auto border-l border-border  ${
                  pane === "settings" ? "flex" : "hidden"
                } xl:flex`}
              >
                <Tooltip label={settingsCollapsed ? "Expand settings" : "Collapse settings"}>
                  <button
                    type="button"
                    onClick={() => setSettingsCollapsed((value) => !value)}
                    className="hidden h-11 items-center justify-center border-b border-border text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] xl:flex"
                    aria-label={settingsCollapsed ? "Expand settings panel" : "Collapse settings panel"}
                  >
                    {settingsCollapsed ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
                  </button>
                </Tooltip>
                <p className="flex items-start gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground xl:hidden ">
                  <MonitorSmartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Reliable Letter-size PDF export needs desktop Google Chrome. Everything else — editing, version
                  history, snapshots — works here.
                </p>
                {!settingsCollapsed && <SelectedEntryBar />}
                {!settingsCollapsed && <SettingsPanel />}
                {!settingsCollapsed && (
                  <ResumeCheckPanel
                    userId={userId}
                    onLocate={() => {
                      // The target only exists in the editing view.
                      setView("edit");
                      setPane("resume");
                    }}
                  />
                )}
              </aside>
            </div>
          </div>
        </EntrySelectionProvider>
      </MeasurementProvider>
    </EditorProvider>
  );
}
