"use client";

import { createContext, useContext } from "react";

type EntrySelection = {
  selectedEntryId: string | null;
  selectEntry: (entryId: string) => void;
};

const Ctx = createContext<EntrySelection | null>(null);

export const EntrySelectionProvider = Ctx.Provider;

export function useEntrySelection(): EntrySelection {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useEntrySelection must be used within EntrySelectionProvider");
  return ctx;
}
