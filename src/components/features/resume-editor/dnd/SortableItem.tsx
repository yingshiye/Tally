"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";

/**
 * One sortable row. Renders a drag handle plus its children. The handle is the
 * only pointer drag affordance; keyboard users can also reorder via the
 * explicit Move buttons that callers render inside `children`.
 */
export function SortableItem({
  id,
  children,
  handleLabel,
}: {
  id: string;
  children: React.ReactNode;
  handleLabel: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="flex items-start gap-1.5">
      <Tooltip label={handleLabel}>
        <button
          type="button"
          className="mt-0.5 cursor-grab touch-none text-muted-foreground hover:text-muted-foreground active:cursor-grabbing"
          aria-label={handleLabel}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </Tooltip>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * One inline sortable chip (a single skill inside a wrapping line). Unlike
 * SortableItem it draws no handle of its own: `children` receives the handle
 * button so the caller can tuck it into a hover toolbar.
 */
export function SortableChip({
  id,
  handleLabel,
  className,
  children,
}: {
  id: string;
  handleLabel: string;
  className?: string;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <Tooltip label={handleLabel}>
      <button
        type="button"
        className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
        aria-label={handleLabel}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-2.5 w-2.5" />
      </button>
    </Tooltip>
  );
  return (
    <span
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 }}
      className={className}
    >
      {children(handle)}
    </span>
  );
}
