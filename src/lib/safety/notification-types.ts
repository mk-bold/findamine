/**
 * Bell notification types for stop safety (plan 8.6) and where tapping one
 * goes. Plain values, so the bell (a client component) can import them without
 * pulling in the server code that writes them (lib/moderation/notify.ts).
 */

/** notifications.type for admins: a stop safety item to review. */
export const SAFETY_REVIEW_NOTIFICATION_TYPE = "stop_safety_review";
/** notifications.type for a creator: one of their stops is on hold. */
export const STOP_HOLD_NOTIFICATION_TYPE = "stop_safety_hold";

/** The admin review queue for stop safety reports and removal requests. */
export const SAFETY_QUEUE_PATH = "/admin/moderation/safety";

/** A hold notice opens the creator's hunt, where they can fix or remove the stop. */
export function stopHoldHref(entityType: string | null, entityId: string | null): string {
  return entityType === "hunt" && entityId ? `/dashboard/hunts/${encodeURIComponent(entityId)}` : "/dashboard/hunts";
}
