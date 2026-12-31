import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";

/**
 * Creating a stop under an id the builder workspace chose. It makes the
 * request safe to send again: when the reply to the first one was lost, the
 * second finds the stop already there instead of adding another. It is also
 * how removing a stop is undone, with everything the stop pointed at intact.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = "*, locations(*), tasks(*), primers(*)";

export function parseFindId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new ApiError(400, "id must be an id");
  return value;
}

/** The stop that already has this id. A removed one is put back at `sortOrder`; a live one is returned untouched. */
export async function findWithId(
  supabase: SupabaseClient,
  input: { huntId: string; findId: string; sortOrder: number; route: string }
): Promise<Record<string, unknown>> {
  const { huntId, findId, sortOrder, route } = input;
  const restored = await supabase
    .from("finds")
    .update({ deleted_at: null, sort_order: sortOrder })
    .eq("id", findId)
    .eq("hunt_id", huntId)
    .not("deleted_at", "is", null)
    .select(COLUMNS)
    .maybeSingle();
  if (restored.error) throw internalError(route, restored.error);
  if (restored.data) return restored.data;

  const live = await supabase.from("finds").select(COLUMNS).eq("id", findId).eq("hunt_id", huntId).is("deleted_at", null).maybeSingle();
  if (live.error) throw internalError(route, live.error);
  // Someone else's stop has this id. Say nothing about it.
  if (!live.data) throw new ApiError(409, "That stop couldn't be added. Add it again.");
  return live.data;
}
