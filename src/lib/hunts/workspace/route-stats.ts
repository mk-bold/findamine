import { CHALLENGE_MINUTES, DETOUR_FACTOR, MINUTES_PER_STOP, WALK_METERS_PER_MINUTE } from "@/lib/hunts/quality/thresholds";
import { distanceMeters } from "@/lib/play/geo-filter";
import type { Stop } from "./types";

export const METERS_PER_MILE = 1609.344;

export interface RouteStats {
  minutes: number;
  miles: number;
}

/** A rough walk time and distance in the order shown, using the quality checker's own numbers. */
export function routeStats(stops: readonly Stop[]): RouteStats {
  const pins = stops.flatMap(({ place: { lat, lng } }) => (lat === null || lng === null ? [] : [{ lat, lng }]));
  const straight = pins.slice(1).reduce((sum, pin, i) => sum + distanceMeters(pins[i], pin), 0);
  const meters = straight * DETOUR_FACTOR;
  const atStops = stops.reduce((sum, s) => sum + MINUTES_PER_STOP + (CHALLENGE_MINUTES[s.challenge.type] ?? 0), 0);
  return { minutes: Math.round(meters / WALK_METERS_PER_MINUTE + atStops), miles: meters / METERS_PER_MILE };
}
