"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useEditor } from "./useEditorController";
import { useMeasurements } from "./MeasurementContext";
import { EditableHeader } from "./EditableHeader";
import { SectionBlock } from "./SectionBlock";
import { SortableList } from "./dnd/SortableList";
import { DragScaleContext } from "./dnd/SortableItem";
import { AddSectionDialog } from "./AddSectionDialog";
import { PrintPreview } from "./PrintPreview";
import { ZoomControl } from "./ZoomControl";
import {
  PAGE_WIDTH_PX,
  DPI,
  printableHeightPx,
  targetPageLimit,
} from "@/lib/resume/measure";
import { LINE_HEIGHT, SECTION_GAP_PT } from "@/lib/resume/style";

const PT_TO_PX = DPI / 72;

export type ResumeView = "edit" | "preview";

const VIEWS: { id: ResumeView; label: string }[] = [
  { id: "edit", label: "Edit" },
  { id: "preview", label: "Preview" },
];

export function ResumePreview({
  view,
  onViewChange,
}: {
  view: ResumeView;
  onViewChange: (view: ResumeView) => void;
}) {
  const { draft, style, reorderSections } = useEditor();
  const { measurements } = useMeasurements();
  const scrollRef = useRef<HTMLDivElement>(null);
  // null follows the fit-to-width scale; a number is a zoom the user picked.
  const [editZoom, setEditZoom] = useState<number | null>(null);
  const [fitScale, setFitScale] = useState(1);
  const zoom = editZoom ?? fitScale;
  // null follows the whole-page fit; kept here so it survives a trip to Edit.
  const [previewZoom, setPreviewZoom] = useState<number | null>(null);

  const orderedSections = useMemo(
    () => [...draft.sections].sort((a, b) => a.sort_order - b.sort_order),
    [draft.sections],
  );

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const fit = () => {
      // A hidden pane has no size; keep the last real scale.
      if (el.clientWidth === 0) return;
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      const available = el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      setFitScale(Math.min(1, available / PAGE_WIDTH_PX));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const pagePadding = style.margin_in * DPI;
  const printable = printableHeightPx(style.margin_in);
  const limit = targetPageLimit(draft.resume.target_length);
  const overTarget = limit !== null && measurements.pageCount > limit;
  // Fill is measured against the target length (or the current page count when
  // there is no target), using the same measurement as the Resume Check.
  const capacityPages = limit ?? measurements.pageCount;
  const fillPercent = Math.round(
    ((measurements.pageCount - 1 + measurements.nearOverflowRatio) /
      capacityPages) *
      100,
  );

  // One boundary line per page break. Positioned from the same printable
  // height the page-count maths uses, so the indicator and the warning can
  // never disagree about where page 2 starts.
  const boundaries = Array.from(
    { length: Math.max(0, measurements.pageCount - 1) },
    (_, i) => ({
      index: i + 1,
      top: pagePadding + (i + 1) * printable,
    }),
  );

  const pageStyle: React.CSSProperties = {
    width: PAGE_WIDTH_PX,
    minHeight: 11 * DPI,
    padding: pagePadding,
    fontFamily: '"Times New Roman", Times, serif',
    fontSize: style.body_font_size_pt * PT_TO_PX,
    lineHeight: LINE_HEIGHT[style.line_spacing],
    color: "#111",
    background: "#fff",
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-3 py-1.5 text-xs print:hidden">
        <div role="group" aria-label="Resume view" className="flex shrink-0 gap-0.5 rounded-md border border-border p-0.5">
          {VIEWS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => onViewChange(id)}
              className={`rounded px-2.5 py-0.5 focus-visible:outline-2 focus-visible:outline-offset-1 ${
                view === id ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span
          className={`flex shrink-0 items-center gap-1.5 ${overTarget ? "text-warning-text" : "text-muted-foreground"}`}
          role="status"
          aria-live="polite"
        >
          {overTarget && <AlertTriangle className="h-3.5 w-3.5" />}
          {measurements.pageCount} page{measurements.pageCount === 1 ? "" : "s"}
          {limit !== null && ` of ${limit}`}
          {overTarget && " — over target"}
        </span>
        <div
          className="h-1.5 w-24 overflow-hidden sm:w-40 rounded-full bg-muted"
          role="img"
          aria-label={`${fillPercent}% of the target length used`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-[250ms] ${
              overTarget
                ? "bg-danger"
                : fillPercent >= 85
                  ? "bg-warning"
                  : "bg-success"
            }`}
            style={{ width: `${Math.min(100, fillPercent)}%` }}
          />
        </div>
        <span className="tabular-nums text-muted-foreground">
          {fillPercent}% full
        </span>
      </div>

      {view === "preview" && (
        <div className="min-h-0 flex-1">
          <PrintPreview zoom={previewZoom} onZoomChange={setPreviewZoom} />
        </div>
      )}

      {/* Hidden rather than unmounted, so zoom and scroll position survive a
          round trip through the preview. */}
      <div className={`relative flex-1 overflow-hidden ${view === "edit" ? "" : "hidden"}`}>
        <div
          ref={scrollRef}
          data-testid="resume-edit-scroller"
          // A stable gutter keeps a scrollbar appearing from changing the fit.
          className="h-full overflow-auto bg-gray-100 p-2 pb-16 [scrollbar-gutter:stable] sm:p-4 sm:pb-16 dark:bg-gray-900"
        >
          {/* Zoom scales the rendered page without changing its layout width, so
              measurement keeps working in real Letter pixels at any zoom. */}
          <div
            style={{
              width: PAGE_WIDTH_PX * zoom,
              margin: "0 auto",
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
            }}
          >
            <div
              className="relative shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
              style={pageStyle}
            >
              {boundaries.map((b) => (
                <div
                  key={b.index}
                  aria-hidden
                  className="resume-print-page-marker pointer-events-none absolute left-0 right-0 print:hidden"
                  style={{ top: b.top }}
                >
                  <div className="border-t border-dashed border-red-300" />
                  <span className="absolute right-1 -top-4 text-[10px] text-red-400">
                    page {b.index + 1}
                  </span>
                </div>
              ))}

              <div data-measure="content">
                <EditableHeader />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: SECTION_GAP_PT[style.section_spacing] * PT_TO_PX,
                    marginTop: 8,
                  }}
                >
                  <DragScaleContext value={zoom}>
                    <SortableList
                      id={`sections:${draft.resume.id}`}
                      ids={orderedSections.map((s) => s.id)}
                      onReorder={(ids) => void reorderSections(ids)}
                    >
                      {orderedSections.map((section) => (
                        <SectionBlock key={section.id} section={section} />
                      ))}
                    </SortableList>
                  </DragScaleContext>
                  <div className="print:hidden">
                    <AddSectionDialog inline />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <ZoomControl zoom={zoom} onZoomChange={setEditZoom} onFit={() => setEditZoom(null)} />
      </div>
    </div>
  );
}
