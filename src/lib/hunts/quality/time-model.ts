import { distanceMeters } from "@/lib/play/geo-filter";
import type { ChallengeType } from "@/lib/types/enums";
import { CHALLENGE_MINUTES, DETOUR_FACTOR, MINUTES_PER_STOP, WALK_METERS_PER_MINUTE } from "./thresholds";

/** How far and how long a hunt is. The checker and the planner share this, so they can't disagree. */

type Pin = { lat: number; lng: number };

/** Metres on foot: the straight line plus a detour. */
export function legMeters(from: Pin, to: Pin): number {
  return distanceMeters(from, to) * DETOUR_FACTOR;
}

/** Finding a stop, plus its challenge. */
export function taskMinutes(challengeMinutes: number): number {
  return MINUTES_PER_STOP + challengeMinutes;
}

/** Walking, plus finding each stop, plus doing each challenge. */
export function huntMinutes(walkM: number, types: readonly ChallengeType[]): number {
  const doing = types.reduce((total, type) => total + taskMinutes(CHALLENGE_MINUTES[type]), 0);
  return Math.round(walkM / WALK_METERS_PER_MINUTE + doing);
}
