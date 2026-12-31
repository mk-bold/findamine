import { legMeters, taskMinutes } from "@/lib/hunts/quality/time-model";
import { CHALLENGE_MINUTES, LEG_METERS, WALK_METERS, WALK_METERS_PER_MINUTE } from "@/lib/hunts/quality/thresholds";
import { tooClose, type PlaceKit } from "./candidates";
import { MAX_RESPECTFUL_STOPS } from "./limits";
import type { PlanRequest, PlannedChallengeType } from "./types";

/** Picks places that make one walk, and puts them in the shortest order. */

export type Random = () => number;

/** One of `items`, more often the higher its weight. Null when nothing has any weight. */
export function pickWeighted<T>(random: Random, items: readonly T[], weightOf: (item: T) => number): T | null {
  const weights = items.map(weightOf);
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let left = random() * total;
  const at = weights.findIndex((w) => w > 0 && (left -= w) < 0);
  // Rounding can leave a sliver over: then it is the last item with any weight.
  return items[at >= 0 ? at : weights.findLastIndex((w) => w > 0)];
}

const legBetween = (a: PlaceKit, b: PlaceKit) => legMeters(a.place.pin, b.place.pin);

const TYPICAL_TYPES: PlannedChallengeType[] = ["photo_observation", "short_text", "multiple_choice"];

/** The leg that would use up the time asked for, so that long hunts spread out and short ones stay close. */
function wantedLeg({ minutes, stops }: PlanRequest): number {
  const doing = stops * taskMinutes(TYPICAL_TYPES.map((t) => CHALLENGE_MINUTES[t]).reduce((a, b) => a + b, 0) / TYPICAL_TYPES.length);
  const leg = ((minutes - doing) * WALK_METERS_PER_MINUTE) / (stops - 1);
  return Math.min(LEG_METERS.good, Math.max(LEG_METERS.good / 5, leg));
}

function pickPlaces(random: Random, kits: readonly PlaceKit[], request: PlanRequest): PlaceKit[] | null {
  const strong = (kit: PlaceKit) => kit.strength ** 2;
  const wanted = wantedLeg(request);
  const first = request.start === null ? pickWeighted(random, kits, strong) : kits.find((k) => k.place.id === request.start);
  if (!first) return null;
  let chosen = [first];
  while (chosen.length < request.stops) {
    const last = chosen[chosen.length - 1];
    const respectful = chosen.filter((k) => k.place.access.sensitivity === "respectful").length;
    const fits = (kit: PlaceKit) =>
      !chosen.includes(kit) &&
      !chosen.some((c) => tooClose(c.place, kit.place)) &&
      (kit.place.access.sensitivity !== "respectful" || respectful < MAX_RESPECTFUL_STOPS) &&
      legBetween(last, kit) <= LEG_METERS.good;
    const next = pickWeighted(random, kits.filter(fits), (k) => strong(k) * Math.exp(-Math.abs(legBetween(last, k) - wanted) / wanted));
    if (!next) return null;
    chosen = [...chosen, next];
  }
  return chosen;
}

/** The shortest walk through every place, from the first one to wherever it ends. */
export function shortestOrder(kits: readonly PlaceKit[]): PlaceKit[] {
  const legs = kits.map((a) => kits.map((b) => legBetween(a, b)));
  let best = { length: Infinity, order: kits.map((_, i) => i) };
  const visit = (order: number[], length: number) => {
    if (length >= best.length) return;
    if (order.length === kits.length) {
      best = { length, order };
      return;
    }
    kits.forEach((_, i) => {
      if (!order.includes(i)) visit([...order, i], length + legs[order[order.length - 1]][i]);
    });
  };
  visit([0], 0);
  return best.order.map((i) => kits[i]);
}

export interface Route {
  kits: PlaceKit[];
  /** One fewer than the stops. */
  legs: number[];
  walkM: number;
}

export function drawRoute(random: Random, kits: readonly PlaceKit[], request: PlanRequest): Route | null {
  const picked = pickPlaces(random, kits, request);
  if (!picked) return null;
  const order = shortestOrder(picked);
  const legs = order.slice(1).map((kit, i) => legBetween(order[i], kit));
  const walkM = legs.reduce((a, b) => a + b, 0);
  const walkable = legs.every((leg) => leg <= LEG_METERS.good) && walkM <= WALK_METERS[request.audience].good;
  return walkable ? { kits: order, legs, walkM } : null;
}

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

export function directionBetween(from: PlaceKit, to: PlaceKit): string {
  const a = from.place.pin;
  const b = to.place.pin;
  const east = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
  const degrees = (Math.atan2(east, b.lat - a.lat) * 180) / Math.PI;
  return COMPASS[Math.round((degrees + 360) / 45) % COMPASS.length];
}
