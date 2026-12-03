/**
 * The second hunt (Mark, 2026-12-03).
 *
 * Most hunts have fewer than 6 stops, and the study's Survey 3 opens at the
 * 6th find, so every player gets one fixed second hunt: The Getaway. A
 * player's "first hunt" is any hunt other than The Getaway that they have
 * finished (a completed play session). The Getaway can't be started until
 * then:
 *
 *   - the start route refuses it (409, needs_first_hunt) before the safety
 *     briefing, so nobody is asked to agree and then turned away;
 *   - migration 094 refuses the insert in the database as a backstop;
 *   - admins and researchers (REVIEWER_ROLES) are let through, as they are
 *     for the other start checks that have a manager exception.
 *
 * After a first hunt the summary screen points to The Getaway. The study's
 * Survey 3 needs 2 of its 6 finds to be in The Getaway (lib/research/qualtrics).
 *
 * Pure: no I/O, unit tested directly.
 */

/**
 * Admins and researchers: the same roles as REVIEWER_ROLES in lib/hunts/review.
 * Copied rather than imported, because review.ts pulls in server code and this
 * module is also used on the client.
 */
const BYPASS_ROLES: readonly string[] = ["admin", "researcher"];

/** The Getaway. Also hard-coded in supabase/migrations/094_second_hunt_prerequisite.sql. */
export const SECOND_HUNT_ID = "43381cb6-b4de-4d17-b475-e29a398fe647";
export const SECOND_HUNT_TITLE = "The Getaway";

/** Refusal shown on the play screen and the hunt page before a first hunt is done. */
export const NEEDS_FIRST_HUNT_MESSAGE =
  "The Getaway is your second hunt. Finish one other hunt first. Then come back here to play it.";

/** Same text the database trigger raises (094), so the start route can tell it apart. */
export const NEEDS_FIRST_HUNT_DB_MESSAGE = "Finish one other hunt before you start The Getaway.";

export function isSecondHunt(huntId: string | null | undefined): boolean {
  return huntId === SECOND_HUNT_ID;
}

export interface SessionForGate {
  hunt_id: string;
  status: string;
}

/** True when the sessions include a finished hunt other than The Getaway. */
export function hasFinishedFirstHunt(sessions: readonly SessionForGate[]): boolean {
  return sessions.some((s) => s.status === "completed" && !isSecondHunt(s.hunt_id));
}

/** True when the sessions include a finished run of The Getaway. */
export function hasFinishedSecondHunt(sessions: readonly SessionForGate[]): boolean {
  return sessions.some((s) => s.status === "completed" && isSecondHunt(s.hunt_id));
}

/**
 * Whether this player must finish a first hunt before starting `huntId`.
 * False for every hunt but The Getaway, and for admins and researchers.
 */
export function blockedFromSecondHunt(
  huntId: string,
  role: string | null | undefined,
  sessions: readonly SessionForGate[]
): boolean {
  if (!isSecondHunt(huntId) || (!!role && BYPASS_ROLES.includes(role))) return false;
  return !hasFinishedFirstHunt(sessions);
}

/**
 * The hunt to suggest on the summary screen after finishing `finishedHuntId`:
 * The Getaway after a first hunt, unless the player has already finished it.
 * Null otherwise.
 */
export function nextHuntAfter(
  finishedHuntId: string,
  sessions: readonly SessionForGate[]
): { id: string; title: string } | null {
  if (isSecondHunt(finishedHuntId)) return null;
  if (!hasFinishedFirstHunt(sessions) || hasFinishedSecondHunt(sessions)) return null;
  return { id: SECOND_HUNT_ID, title: SECOND_HUNT_TITLE };
}
