/**
 * The play API's replies for a stop that closed under the player (plan 8.6,
 * decision D13): a safety hold, or a stop they skipped as unsafe. The server
 * sends them as 409s (app/api/v1/play/_lib/stop-access.ts); the play screen
 * (lib/play/use-stop-flow.ts) loads the hunt again when it sees either, so the
 * held stop drops out and the next one opens. Plain strings only, so both
 * sides can import this file.
 */

export const STOP_HELD_MESSAGE =
  "This stop is closed while our team checks it for safety. Reload the hunt to go on to the next stop.";

export const STOP_SKIPPED_MESSAGE = "You skipped this stop. Go on to the next one.";

/** True for the text the play API sends when a stop has closed under the player. */
export function isStopClosedMessage(message: string | null | undefined): boolean {
  return message === STOP_HELD_MESSAGE || message === STOP_SKIPPED_MESSAGE;
}
