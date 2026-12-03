"use client";

import { ZoomIn, ZoomOut } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";

const ZOOM_STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3];
// A fit scale just under a step (59% next to 60%) skips it, so every press
// makes a visible change.
const MIN_CHANGE = 0.025;

const BUTTON =
  "rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-gray-700";

/** Floating zoom pill shared by the edit and preview views. */
export function ZoomControl({
  zoom,
  onZoomChange,
  onFit,
}: {
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onFit: () => void;
}) {
  const lower = ZOOM_STEPS.findLast((s) => s < zoom - MIN_CHANGE);
  const higher = ZOOM_STEPS.find((s) => s > zoom + MIN_CHANGE);

  return (
    <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white px-2 py-1 text-xs shadow-md ring-1 ring-gray-200 print:hidden dark:bg-gray-800 dark:ring-gray-700">
      <Tooltip label="Zoom out">
        <span className="inline-flex">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={lower === undefined}
            onClick={() => lower !== undefined && onZoomChange(lower)}
            className={BUTTON}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
        </span>
      </Tooltip>
      <span className="w-10 text-center tabular-nums text-gray-500">
        {Math.round(zoom * 100)}%
      </span>
      <Tooltip label="Zoom in">
        <span className="inline-flex">
          <button
            type="button"
            aria-label="Zoom in"
            disabled={higher === undefined}
            onClick={() => higher !== undefined && onZoomChange(higher)}
            className={BUTTON}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </span>
      </Tooltip>
      <span className="mx-1 h-4 w-px bg-gray-200 dark:bg-gray-600" aria-hidden />
      <button
        type="button"
        onClick={onFit}
        className="rounded px-2 py-1 font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700"
      >
        Fit
      </button>
    </div>
  );
}
