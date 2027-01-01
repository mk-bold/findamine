import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import type { StopWalk, WalkMethod } from "./walk";

/** Reads hunt_stop_walks (migration 115). Service role only: notes can hold answers. */

type Db = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

export const WALK_COLUMNS = "find_id, notes, walked_at, method, pin_latitude, pin_longitude";

interface WalkRow {
  find_id: string;
  notes: string | null;
  walked_at: string | null;
  method: WalkMethod | null;
  pin_latitude: number | null;
  pin_longitude: number | null;
}

export function toStopWalk(row: WalkRow): StopWalk {
  const { walked_at, method, pin_latitude, pin_longitude } = row;
  return {
    findId: row.find_id,
    notes: row.notes ?? "",
    walked: walked_at && method && typeof pin_latitude === "number" && typeof pin_longitude === "number" ? { at: walked_at, method, pin: { lat: pin_latitude, lng: pin_longitude } } : null,
  };
}

/** Every stop's walk in these hunts, by stop id. Throws when they can't be read. */
export async function loadWalks(db: Db, huntIds: readonly string[]): Promise<Map<string, StopWalk>> {
  if (huntIds.length === 0) return new Map();
  const { data, error } = await db.from("hunt_stop_walks").select(WALK_COLUMNS).in("hunt_id", [...huntIds]);
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as WalkRow[]).map((row) => [row.find_id, toStopWalk(row)]));
}

/** Which of these hunts have to be walked before they go out. Throws when that can't be read. */
export async function huntsNeedingWalk(db: Db, huntIds: readonly string[]): Promise<Set<string>> {
  if (huntIds.length === 0) return new Set();
  const { data, error } = await db.from("hunts").select("id").in("id", [...huntIds]).eq("needs_walk", true);
  if (error) throw new Error(error.message);
  return new Set(((data ?? []) as { id: string }[]).map((row) => row.id));
}
