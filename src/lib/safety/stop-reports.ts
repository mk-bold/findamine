/**
 * Stop safety reports (plan section 8.6, decisions D13 and D19).
 *
 * Three report reasons are about the place, not the content: an unsafe place,
 * private property or no access, and a place that is closed or has changed.
 * They go into moderation_reports like every other report, and they also:
 *   - email admins at once (no 10-minute debounce for "unsafe_place"),
 *   - count toward an automatic hold: when AUTO_HOLD_THRESHOLD different
 *     players report the same stop as unsafe or private, the stop is hidden
 *     from players (public.stop_safety_holds) until a reviewer looks.
 *
 * "removal_request" is the reason used for a property owner's request from
 * the public form (public.removal_requests); it is never sent by players.
 */

export const STOP_SAFETY_CATEGORIES = ["unsafe_place", "private_property", "closed_changed"] as const;
export type StopSafetyCategory = (typeof STOP_SAFETY_CATEGORIES)[number];

/** Reasons that count toward hiding a stop. "Closed or changed" alone does not. */
export const HOLD_CATEGORIES: ReadonlySet<string> = new Set(["unsafe_place", "private_property"]);

/** Distinct players' reports that hide a stop until review (D13). */
export const AUTO_HOLD_THRESHOLD = 2;

/** Business days a property owner waits at most before the stop is hidden (D19). */
export const REMOVAL_RESPONSE_BUSINESS_DAYS = 2;

/** A stop within this many meters of a private home is removed on request (D19). */
export const HOME_REMOVAL_RADIUS_METERS = 40;

export const STOP_SAFETY_LABELS: Record<StopSafetyCategory, string> = {
  unsafe_place: "Unsafe place",
  private_property: "Private property or no access",
  closed_changed: "Closed or changed",
};

export function isStopSafetyCategory(value: unknown): value is StopSafetyCategory {
  return typeof value === "string" && (STOP_SAFETY_CATEGORIES as readonly string[]).includes(value);
}

/**
 * `start` plus `days` business days (Monday to Friday), keeping the time of day.
 * Holidays are not counted out; the deadline is a target, not a legal promise.
 */
export function addBusinessDays(start: Date, days: number): Date {
  const result = new Date(start.getTime());
  let added = 0;
  while (added < days) {
    result.setUTCDate(result.getUTCDate() + 1);
    const dow = result.getUTCDay();
    if (dow !== 0 && dow !== 6) added += 1;
  }
  return result;
}
