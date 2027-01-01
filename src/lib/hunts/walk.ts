import { ACCURACY_ALLOWANCE_CAP_M, checkArrival, type ArrivalVerdict } from "@/lib/play/arrival-check";
import { distanceMeters } from "@/lib/play/geo-filter";

/**
 * Walking a hunt: standing at each pin before players are sent there. Hunts
 * made in the app need it before they can be published (hunts.needs_walk).
 * Pure, so the walk screen and the server follow one rule.
 */

/** How close to the pin counts, whatever arrival distance players get: this checks the pin itself. */
export const WALK_RADIUS_M = 25;
/** A pin nudged less than this after it was walked is still the same spot. */
export const SAME_SPOT_M = 10;
/** A fix vaguer than this is too poor to put a pin on. */
export const PIN_ACCURACY_M = ACCURACY_ALLOWANCE_CAP_M;
export const MAX_WALK_NOTES = 1000;

export type WalkMethod = "gps" | "self";

export interface Point {
  lat: number;
  lng: number;
}

/** What is known about one stop, as the walk route sends it. */
export interface StopWalk {
  findId: string;
  notes: string;
  /** Null until someone has stood there. */
  walked: { at: string; method: WalkMethod; pin: Point } | null;
}

export interface WalkState {
  needsWalk: boolean;
  stops: StopWalk[];
}

/** Whether a walk still counts for where the pin is now. */
export function isWalked(walk: StopWalk | undefined, pin: { lat: number | null; lng: number | null } | null): boolean {
  if (!walk?.walked || !pin || pin.lat === null || pin.lng === null) return false;
  return distanceMeters(walk.walked.pin, { lat: pin.lat, lng: pin.lng }) <= SAME_SPOT_M;
}

/** Whether a phone's position is at the pin. */
export function checkWalk(position: Point & { accuracy: number | null }, pin: Point): ArrivalVerdict {
  return checkArrival({ distance: distanceMeters(position, pin), accuracy: position.accuracy, radius: WALK_RADIUS_M });
}

/** "stop 2 hasn't" / "stops 2 and 4 haven't", from stop numbers. */
export function unwalkedPhrase(numbers: readonly number[]): string {
  if (numbers.length === 1) return `stop ${numbers[0]} hasn't`;
  return `stops ${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]} haven't`;
}
