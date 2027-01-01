/**
 * Closing finished weeks (issue #62). close_group_week (migration 110) stores
 * one week's results for every group and awards the badge, once, in one
 * transaction. This decides which weeks are due.
 *
 * Safe to run at any time and any number of times: a closed week is skipped, a
 * missed one is caught up, oldest first, and a failure leaves the rest for the
 * next run. Results are the same however late a week is closed, except that
 * settings, study status and points count as they are at that moment.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";
import { shiftXpWeek, xpWeekAt, type XpWeek } from "./weekly-xp";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Weeks further back than this are not closed late: nobody is waiting for them. */
export const MAX_WEEKS_LATE = 4;

export interface ClosedWeek {
  week: string;
  /** False when another run closed it first. */
  closed: boolean;
  results: number;
  badges: number;
}

/**
 * The weeks to close now, oldest first. `latestClosed` is null on the very
 * first run: the week that has just ended then began before the boards were
 * switched on, so it is closed without results. Pure.
 */
export function weeksDue(latestClosed: string | null, now: Date): { week: XpWeek; withResults: boolean }[] {
  const last = shiftXpWeek(xpWeekAt(now), -1);
  if (latestClosed === null) return [{ week: last, withResults: false }];
  return Array.from({ length: MAX_WEEKS_LATE }, (_, i) => shiftXpWeek(last, i - MAX_WEEKS_LATE + 1))
    .filter((week) => week.key > latestClosed)
    .map((week) => ({ week, withResults: true }));
}

export async function closeFinishedWeeks(supabase: ServiceClient, now: Date = new Date()): Promise<ClosedWeek[]> {
  const { data: latest, error } = await supabase
    .from("group_weeks")
    .select("week_start")
    .order("week_start", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`reading closed weeks failed: ${error.message}`);

  const done: ClosedWeek[] = [];
  for (const { week, withResults } of weeksDue((latest?.week_start as string | undefined) ?? null, now)) {
    const { data, error: closeError } = await supabase.rpc("close_group_week", {
      p_week_start: week.key,
      p_starts_at: week.startsAt,
      p_ends_at: week.endsAt,
      p_sharing_version: GROUP_SHARING_VERSION,
      p_with_results: withResults,
    });
    // Stop here: closing a later week first would leave this one behind for good.
    if (closeError) throw new Error(`closing week ${week.key} failed: ${closeError.message}`);
    const [row] = data as { closed: boolean; results: number; badges: number }[];
    done.push({ week: week.key, closed: row.closed, results: Number(row.results), badges: Number(row.badges) });
  }
  return done;
}
