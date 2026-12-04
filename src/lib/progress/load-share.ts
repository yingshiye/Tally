import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";
import type { ShareRecord } from "./share";

/**
 * The signed-in person's share link. `sectionsSupported` is false on a database
 * without progress sharing, where a link can only show OA prep.
 */
export async function loadShareRecord(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ share: ShareRecord | null; sectionsSupported: boolean }> {
  const full = await supabase
    .from("prep_shares")
    .select("token,display_name,include_prep,include_journey,include_momentum")
    .eq("user_id", userId)
    .maybeSingle();
  if (!full.error) return { share: full.data, sectionsSupported: true };

  const basic = await supabase
    .from("prep_shares")
    .select("token,display_name")
    .eq("user_id", userId)
    .maybeSingle();
  return {
    share: basic.data
      ? { ...basic.data, include_prep: true, include_journey: false, include_momentum: false }
      : null,
    sectionsSupported: false,
  };
}
