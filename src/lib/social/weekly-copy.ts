/** Words for the weekly boards (issue #62). Pure, shared by the page and tests. */

import { WEEK_TIME_ZONE } from "@/lib/gamification/weekly-stats";
import type { WeekEntry, WeekStandings } from "./weekly-boards";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** "3 days left", "5 hours left", "Less than an hour left". */
export function timeLeft(endsAt: string, nowMs: number): string {
  const ms = Date.parse(endsAt) - nowMs;
  if (ms <= 0) return "Week over";
  if (ms < HOUR_MS) return "Less than an hour left";
  const [amount, unit] = ms < 2 * DAY_MS ? [Math.floor(ms / HOUR_MS), "hour"] : [Math.floor(ms / DAY_MS), "day"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"} left`;
}

const endDay = new Intl.DateTimeFormat("en-US", {
  timeZone: WEEK_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
});

/** "Ends Mon, Jan 4, 12:00 AM Mountain Time" */
export function weekEnds(endsAt: string): string {
  return `Ends ${endDay.format(new Date(endsAt))}, 12:00 AM Mountain Time`;
}

export function entryName(entry: Pick<WeekEntry, "display_name">): string {
  return entry.display_name || "Anonymous";
}

/** "Ada", or "#2" when several people or nobody nameable is on that score. */
function whoIsOn(entries: readonly WeekEntry[], xp: number): string {
  const level = entries.filter((e) => e.xp === xp && !e.is_you);
  if (level.length === 1 && level[0].display_name) return level[0].display_name;
  return level.length > 0 ? `#${level[0].rank}` : "the next player";
}

/**
 * One line on where the viewer stands: the gap to the next person up, or their
 * lead. Null when there is nobody to compare with, so that being alone on a
 * board is never called winning.
 */
export function standingLine({ entries, me }: WeekStandings): string | null {
  const others = entries.filter((e) => !e.is_you);
  if (!me || others.length === 0) return null;
  if (me.gap_to_next !== null) {
    const behind = `${me.gap_to_next} XP behind ${whoIsOn(entries, me.score + me.gap_to_next)}`;
    return me.tied ? `Tied, and ${behind}` : behind;
  }
  if (me.tied) return "Tied for the lead";
  return `In the lead, ${me.score - others[0].xp} XP ahead of ${whoIsOn(entries, others[0].xp)}`;
}

/** "You finished 2nd with 120 XP", for last week. With nobody to compare with, only the XP. */
export function finishLine({ entries, me }: WeekStandings): string | null {
  if (!me) return null;
  if (entries.every((e) => e.is_you)) return `You earned ${me.score} XP`;
  return `You finished ${me.tied ? "tied for " : ""}${ordinal(me.rank)} with ${me.score} XP`;
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}
