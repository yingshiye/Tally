"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type ActionMenuItem = {
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
};

/**
 * The single "⋯" control used at every level of the resume editor (section,
 * entry, bullet, skill category). Dragging is the only way to reorder, so this
 * menu only holds actions. While it is open, `onOpenChange(true)` lets the
 * caller outline the thing the menu acts on.
 */
export function ActionMenu({
  label,
  items,
  onOpenChange,
  className = "",
  menuClassName,
  icon,
}: {
  label: string;
  items: ActionMenuItem[];
  onOpenChange?: (open: boolean) => void;
  /** Classes for the ⋯ button itself — use them to place it inside the (positioned) element the menu acts on. */
  className?: string;
  /** Overrides where the open menu sits, for callers inside a container that would clip it. */
  menuClassName?: string;
  /** Replaces the ⋯ glyph; the caller then supplies all of the button styling. */
  icon?: React.ReactNode;
}) {
  const [open, setOpenState] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpenState(false);
        onOpenChange?.(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenState(false);
        onOpenChange?.(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={rootRef} className="contents print:hidden">
      <Tooltip label={label}>
        <button
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
          }}
          className={icon ? className : `rounded p-0.5 text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 ${open ? "bg-muted opacity-100" : ""} ${className}`}
        >
          {icon ?? <MoreHorizontal className="h-3.5 w-3.5" />}
        </button>
      </Tooltip>
      {open && (
        <div
          id={menuId}
          role="menu"
          className={cn("absolute right-0 top-full z-30 mt-2 w-44 rounded-md border border-border bg-card p-1 text-xs shadow-md", menuClassName)}
          style={{ fontFamily: "var(--font-sans)", fontStyle: "normal", fontWeight: 400 }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                item.onSelect();
              }}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted disabled:opacity-40 ${item.danger ? "text-destructive" : "text-foreground"}`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
