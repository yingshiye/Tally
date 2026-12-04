import type { Tables } from "@/types/supabase";

export type ApplicationStatus = Tables<"applications">["status"];
export type StatusFilter = ApplicationStatus | "all";

/** Forward stages of the pipeline, in order. */
export const PIPELINE_STAGES = [
  { status: "applied", label: "Applied", fill: "bg-info" },
  { status: "oa", label: "OA", fill: "bg-primary" },
  { status: "interview", label: "Interview", fill: "bg-warning" },
  { status: "offer", label: "Offer", fill: "bg-success" },
] as const;

/** States that are not a step forward, shown apart from the pipeline. */
export const SIDE_STAGES = [
  { status: "wishlist", label: "Wishlist", fill: "bg-subtle-foreground" },
  { status: "rejected", label: "Rejected", fill: "bg-danger" },
] as const;

export function statusLabel(status: ApplicationStatus): string {
  return [...PIPELINE_STAGES, ...SIDE_STAGES].find((s) => s.status === status)!.label;
}
