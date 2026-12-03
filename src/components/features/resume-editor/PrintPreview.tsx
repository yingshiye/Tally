"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DPI, PAGE_WIDTH_PX, printableHeightPx } from "@/lib/resume/measure";
import { draftToComparable } from "@/lib/resume/snapshot";
import { useEditor } from "./useEditorController";
import { useMeasurements } from "./MeasurementContext";
import { ResumeDocumentContent } from "./PrintDocument";

const PAGE_HEIGHT_PX = 11 * DPI;
const GUTTER_PX = 32;

/**
 * The live draft rendered by the same document component as PDF export, with
 * no editing controls, scaled so one whole Letter page is visible at once.
 */
export function PrintPreview() {
  const { draft, style } = useEditor();
  const { measurements } = useMeasurements();
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  const snapshot = useMemo(
    () =>
      draftToComparable({
        resume: draft.resume,
        header: draft.header,
        sections: draft.sections,
        entries: draft.entries,
        bullets: draft.bullets,
      }),
    [draft],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const fit = () => {
      // A hidden pane has no size; keep the last real scale.
      if (host.clientWidth === 0 || host.clientHeight === 0) return;
      setScale(
        Math.min(
          1,
          (host.clientWidth - GUTTER_PX) / PAGE_WIDTH_PX,
          (host.clientHeight - GUTTER_PX) / PAGE_HEIGHT_PX,
        ),
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const padding = style.margin_in * DPI;
  const printable = printableHeightPx(style.margin_in);
  const height = Math.max(PAGE_HEIGHT_PX, measurements.pageCount * printable + padding * 2);

  return (
    <div ref={hostRef} className="h-full overflow-y-auto overflow-x-hidden bg-muted p-4 print:hidden">
      <div className="mx-auto" style={{ width: PAGE_WIDTH_PX * scale, height: height * scale }}>
        <div
          data-testid="print-preview-page"
          className="relative bg-white shadow-sm ring-1 ring-black/10"
          style={{ width: PAGE_WIDTH_PX, height, padding, transform: `scale(${scale})`, transformOrigin: "top left" }}
        >
          {Array.from({ length: Math.max(0, measurements.pageCount - 1) }, (_, i) => (
            <div
              key={i}
              aria-hidden
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-red-400"
              style={{ top: padding + (i + 1) * printable }}
            >
              <span className="absolute -top-4 right-1 text-[10px] text-red-500">page {i + 2}</span>
            </div>
          ))}
          <ResumeDocumentContent snapshot={snapshot} />
        </div>
      </div>
    </div>
  );
}
