import type { JourneyRow } from "./journey";

/** Shape returned by the `get_public_progress_share` RPC. */
export type ProgressShare = {
  display_name: string | null;
  journey: JourneyRow[] | null;
  momentum: { applications: number[]; problems: number[] } | null;
  prep: { completed_ids: string[]; solved_last_7d: number } | null;
};

export type ShareChoices = {
  include_journey: boolean;
  include_momentum: boolean;
  include_prep: boolean;
};

export type ShareRecord = { token: string; display_name: string | null } & ShareChoices;
