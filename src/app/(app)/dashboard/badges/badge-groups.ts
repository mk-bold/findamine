/**
 * Sorting and labels for the badges page. Pure, so it is unit tested.
 */

export interface BadgeProgress {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  icon_url: string | null;
  earned: boolean;
  earned_at: string | null;
}

export type BadgeFilter = "all" | "earned" | "locked";

export interface BadgeGroup {
  category: string;
  label: string;
  /** Earned and total for the whole category, whatever the filter shows. */
  earned: number;
  total: number;
  badges: BadgeProgress[];
}

/** "physical" -> "Physical", "team_play" -> "Team play". */
export function categoryLabel(category: string): string {
  const words = category.trim().replace(/[_-]+/g, " ").toLowerCase();
  if (!words) return "Other";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function time(iso: string | null): number {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
}

/** Earned badges lead, newest first. Locked ones follow by name. */
function byEarnedThenName(a: BadgeProgress, b: BadgeProgress): number {
  if (a.earned !== b.earned) return a.earned ? -1 : 1;
  if (a.earned) return time(b.earned_at) - time(a.earned_at) || a.name.localeCompare(b.name);
  return a.name.localeCompare(b.name);
}

/**
 * One group per category. A category the player has started comes before one
 * they have not, so the first thing on the page is something they earned. The
 * counts always cover the whole category: "1 of 5" stays true while the
 * filter lists only the locked four. A category the filter empties is left out.
 */
export function groupBadges(badges: readonly BadgeProgress[], filter: BadgeFilter): BadgeGroup[] {
  const byCategory = new Map<string, BadgeProgress[]>();
  for (const badge of badges) {
    const key = badge.category || "other";
    byCategory.set(key, [...(byCategory.get(key) ?? []), badge]);
  }
  const groups: BadgeGroup[] = [];
  for (const [category, all] of byCategory) {
    const shown = all.filter((b) => (filter === "earned" ? b.earned : filter === "locked" ? !b.earned : true));
    if (shown.length === 0) continue;
    groups.push({
      category,
      label: categoryLabel(category),
      earned: all.filter((b) => b.earned).length,
      total: all.length,
      badges: [...shown].sort(byEarnedThenName),
    });
  }
  return groups.sort((a, b) => b.earned - a.earned || a.label.localeCompare(b.label));
}

/** "Earned Dec 3, 2026"; "" for a missing or unparseable date. */
export function earnedLabel(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `Earned ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(date)}`;
}
