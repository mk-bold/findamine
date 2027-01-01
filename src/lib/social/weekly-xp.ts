/**
 * Weekly XP from play (issue #61).
 *
 * What counts, and how much a replay is worth, is decided in the database
 * (migration 106, get_weekly_xp and weekly_xp_replay_percent) and deliberately
 * not repeated here. This module owns the other half: when a week starts and
 * ends. Weeks run from Monday 00:00 to the next Monday 00:00 in Mountain Time,
 * so a week with a clock change is 167 or 169 hours long.
 *
 * Totals have no privacy settings applied. Before showing one player's XP to
 * another, apply the leaderboard visibility rules
 * (lib/utils/leaderboard-visibility.ts).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { WEEK_TIME_ZONE, shiftWeek, weekKey } from "@/lib/gamification/weekly-stats";
import { fromWallTime } from "@/lib/hunts/schedule";
import { PAGE_SIZE, fetchAllRows } from "@/lib/utils/paginate";

export interface XpWeek {
  /** The Mountain Time date of the week's Monday, "YYYY-MM-DD". Identifies the week. */
  key: string;
  /** First instant of the week (ISO, UTC). */
  startsAt: string;
  /** First instant of the next week (ISO, UTC). Not part of this week. */
  endsAt: string;
}

export interface WeeklyXp {
  userId: string;
  xp: number;
}

interface WeeklyXpRow {
  user_id: string;
  xp: number;
}

function mondayMidnight(key: string): string {
  const ms = fromWallTime({ date: key, time: "00:00" }, WEEK_TIME_ZONE);
  if (ms === null) throw new RangeError(`Not a date: ${key}`);
  return new Date(ms).toISOString();
}

/** The week containing `instant`. Pure. */
export function xpWeekAt(instant: Date): XpWeek {
  const key = weekKey(instant);
  return { key, startsAt: mondayMidnight(key), endsAt: mondayMidnight(shiftWeek(key, 1)) };
}

/** The week `weeks` after `week` (negative for earlier). Pure. */
export function shiftXpWeek(week: XpWeek, weeks: number): XpWeek {
  const key = shiftWeek(week.key, weeks);
  return { key, startsAt: mondayMidnight(key), endsAt: mondayMidnight(shiftWeek(key, 1)) };
}

/**
 * XP for a week, best first. Players with none are left out, so a board of a
 * group has to add them back at zero. Ties are ordered by user id; giving them
 * a shared rank is up to the caller.
 *
 * "everyone" is spelled out so that a missing list can't return every player.
 * Needs the service-role client. Throws when the database call fails.
 */
export async function fetchWeeklyXp(
  supabase: SupabaseClient,
  week: XpWeek,
  players: readonly string[] | "everyone"
): Promise<WeeklyXp[]> {
  if (players !== "everyone" && players.length === 0) return [];

  // The totals are added up in the database, but PostgREST would still cut the
  // list of players at 1,000.
  const rows = await fetchAllRows<WeeklyXpRow>((from) =>
    supabase.rpc("get_weekly_xp", {
      p_week_start: week.startsAt,
      p_week_end: week.endsAt,
      p_user_ids: players === "everyone" ? null : [...players],
      p_limit: PAGE_SIZE,
      p_offset: from,
    })
  );
  return rows.map((row) => ({ userId: row.user_id, xp: Number(row.xp) }));
}
