/**
 * Server side of the second-hunt rule (lib/hunts/second-hunt): reads the
 * player's finished play sessions. Only hunt ids and statuses are read.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import type { SessionForGate } from "@/lib/hunts/second-hunt";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** The player's completed play sessions (hunt id and status only). */
export async function completedSessionsFor(supabase: ServiceClient, userId: string): Promise<SessionForGate[]> {
  const { data, error } = await supabase
    .from("play_sessions")
    .select("hunt_id, status")
    .eq("user_id", userId)
    .eq("status", "completed");
  if (error) throw new Error(error.message);
  return (data ?? []) as SessionForGate[];
}
