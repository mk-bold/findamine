import type { PlacePack } from "@/lib/hunts/places/place-pack";
import { hashSeed, seededRandom, seededShuffle } from "@/lib/play/stop-order";
import { normalizeHazardFlags } from "@/lib/safety/hazards";
import { HUNT_SLOTS, huntRules, safetyNote, stopSlots } from "./brief";
import { hoursUnknown, sightFits, usablePlaces, type PlaceKit } from "./candidates";
import { needsYouThere, pickChallenges, type Mix, type StopChallenge } from "./challenges";
import {
  CALLBACK_STOPS,
  CONFIRMED_SIGHT_WEIGHT,
  FITTING_SIGHT_WEIGHT,
  MAX_ATTEMPTS,
  MAX_PLANS,
  MIN_DIFFERENT_PLACES,
  MINUTES_TOLERANCE,
  PLAN_MINUTES,
  PLAN_STOPS,
  ROUTES_TO_COMPARE,
  SEEDS_PER_PLAN,
  WRONG_ANSWERS,
} from "./limits";
import { directionBetween, drawRoute, pickWeighted, type Random, type Route } from "./route";
import type { AnswerSource, OddDetail, PlannedHunt, PlannedStop, PlanRequest, PlanResult, Sight } from "./types";

/**
 * Plans hunts from a place pack: places, route, times, challenges and facts.
 * What is left is small pieces of story (docs/HUNT_PLANNER.md).
 *
 * Pure and seeded: the same pack and request always give the same plan. No I/O,
 * no clock, no Math.random.
 */

interface Draft extends Mix {
  route: Route;
}

// ── Choosing ─────────────────────────────────────────────────

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Good places first, then how close it comes to the time asked for. */
function worth({ route, minutes }: Draft, wanted: number): number {
  return mean(route.kits.map((k) => k.strength)) - Math.abs(minutes - wanted) / wanted;
}

type Search = { best: Draft } | { best: null; error: string };

function search(random: Random, kits: readonly PlaceKit[], request: PlanRequest): Search {
  const wanted = request.minutes;
  let good: Draft[] = [];
  let times: number[] = [];
  for (let i = 0; i < MAX_ATTEMPTS && good.length < ROUTES_TO_COMPARE; i++) {
    const route = drawRoute(random, kits, request);
    const mix = route && pickChallenges(random, route, wanted);
    if (!mix) continue;
    times = [...new Set([...times, mix.minutes])];
    if (Math.abs(mix.minutes - wanted) <= wanted * MINUTES_TOLERANCE) good = [...good, { route, ...mix }];
  }
  if (good.length > 0) return { best: good.reduce((a, b) => (worth(b, wanted) > worth(a, wanted) ? b : a)) };
  const advice =
    times.length > 0
      ? `The ${request.stops}-stop routes found here take ${Math.min(...times)} to ${Math.max(...times)} minutes, and you asked for ${wanted}. Change --minutes or --stops.`
      : `No ${request.stops} usable places make a walkable, varied route. Ask for fewer stops, or exclude fewer places.`;
  return { best: null, error: `No plan fits. ${advice}` };
}

// ── Writing it down ──────────────────────────────────────────

function answerFor(random: Random, challenge: StopChallenge): AnswerSource {
  switch (challenge.type) {
    case "numeric_entry":
      return { kind: "number", factId: challenge.factIds[0], value: challenge.value };
    case "multiple_choice":
      return { kind: "words", factId: challenge.factIds[0], position: Math.floor(random() * (WRONG_ANSWERS + 1)) };
    case "sorting_ordering": {
      const events = challenge.factIds.map((factId, i) => ({ factId, year: challenge.years[i] }));
      const inOrder = events.map((_, i) => i);
      const mixed = seededShuffle(inOrder, String(random()));
      // Never show the answer as the starting order.
      const shown = mixed.every((n, i) => n === i) ? [...inOrder.slice(1), 0] : mixed;
      return { kind: "order", events, shown };
    }
    default:
      return { kind: "open" };
  }
}

/** Something already confirmed beats something a person still has to go and check. */
const sightWeight = (sight: Sight) => (sight.needsWalk ? 1 : CONFIRMED_SIGHT_WEIGHT);

function walkChecksFor({ place }: PlaceKit, sight: Sight | null): string[] {
  return [
    ...(place.pin.status === "walked" ? [] : [`The pin came from a map. Stand there with a phone: ${place.pin.standAt}.`]),
    ...(sight?.needsWalk ? [`Nobody has confirmed this can still be seen: ${sight.text}.`] : []),
    ...(hoursUnknown(place) ? ["Part of this place is indoors and its hours are not confirmed. Check that players can do the stop from outside, or when it is open."] : []),
  ];
}

function planStop(random: Random, { route, challenges }: Draft, i: number, callBackTo: readonly number[], request: PlanRequest): PlannedStop {
  const kit = route.kits[i];
  const { place } = kit;
  const challenge = challenges[i];
  const graded: readonly string[] = challenge.factIds;
  // The clue and the challenge are about one thing: a graded fact comes with its own odd detail, and a sight is one that belongs to it.
  const behindAnswer = kit.details.filter((d) => d.detail.basedOn.some((id) => graded.includes(id)));
  const hasSight = (d: OddDetail) => kit.sights.some((s) => sightFits(s, d, kit.facts));
  const { detail } = pickWeighted(random, behindAnswer.length > 0 ? behindAnswer : kit.details, (d) =>
    d.strength * (needsYouThere(challenge) && hasSight(d.detail) ? FITTING_SIGHT_WEIGHT : 1)
  )!;
  const sight = pickWeighted(random, kit.sights, (s) => sightWeight(s) * (sightFits(s, detail, kit.facts) ? FITTING_SIGHT_WEIGHT : 1));
  const answer = answerFor(random, challenge);
  const facts = kit.facts.filter((f) => graded.includes(f.id) || detail.basedOn.includes(f.id));
  const flags = normalizeHazardFlags(place.access.hazardFlags);
  const safety = safetyNote(flags, place.access.hours);
  return {
    number: i + 1,
    placeId: place.id,
    standAt: place.pin.standAt,
    walkFromPreviousM: i === 0 ? 0 : Math.round(route.legs[i - 1]),
    direction: i === 0 ? null : directionBetween(route.kits[i - 1], kit),
    onSite: needsYouThere(challenge),
    oddDetail: detail.text,
    facts: facts.map(({ id, text, confidence, note }) => ({ id, text, confidence, ...(note ? { note } : {}) })),
    sight: sight && { text: sight.text, action: sight.action, needsWalk: sight.needsWalk, ...(sight.note ? { note: sight.note } : {}) },
    answer,
    sensitivity: place.access.sensitivity,
    accessNotes: place.access.notes,
    avoid: [...place.access.avoid],
    walkChecks: walkChecksFor(kit, sight),
    write: stopSlots({ audience: request.audience, type: challenge.type, answer, callBackTo }),
    file: {
      place: place.name,
      aliases: [...place.aliases],
      lat: place.pin.lat,
      lng: place.pin.lng,
      radius: place.pin.radiusM,
      hazard_flags: flags,
      ...(safety ? { safety } : {}),
      type: challenge.type,
      fact_sources: facts.flatMap((f) => f.sources.map((url) => ({ url, fact: f.text }))),
    },
  };
}

/** Room for the seed and the hash within the file format's 80 characters. */
const MAX_PACK_ID_IN_KEY = 50;

function keyFor(pack: PlacePack, seed: number, content: unknown): string {
  const name = pack.id.slice(0, MAX_PACK_ID_IN_KEY).replace(/-+$/, "");
  return `${name}-${seed}-${hashSeed(JSON.stringify(content)).toString(36)}`;
}

function writeUp(random: Random, pack: PlacePack, request: PlanRequest, draft: Draft): PlannedHunt {
  const { route, minutes } = draft;
  const earlier = route.kits.slice(0, -1).map((_, i) => i + 1);
  const callBackTo = seededShuffle(earlier, String(random())).slice(0, CALLBACK_STOPS).sort((a, b) => a - b);
  const stops = route.kits.map((_, i) => planStop(random, draft, i, i === route.kits.length - 1 ? callBackTo : [], request));
  return {
    planVersion: 1,
    key: keyFor(pack, request.seed, { minutes, audience: request.audience, callBackTo, stops }),
    packId: pack.id,
    request: { ...request, exclude: [...request.exclude], include: [...request.include] },
    region: pack.name,
    minutes,
    walkM: Math.round(route.walkM),
    onSiteStops: stops.filter((s) => s.onSite).map((s) => s.number),
    callBackTo,
    stops,
    write: HUNT_SLOTS,
    rules: huntRules(request.audience),
    doNotMention: pack.doNotUse.map(({ name, reason }) => ({ name, reason })),
    attribution: pack.attribution.map((a) => ({ ...a })),
  };
}

// ── The way in ───────────────────────────────────────────────

const within = (value: number, { min, max }: { min: number; max: number }) => Number.isInteger(value) && value >= min && value <= max;

function rangeError({ seed, stops, minutes }: PlanRequest, count: number): string | null {
  if (!within(stops, PLAN_STOPS)) return `stops must be a whole number from ${PLAN_STOPS.min} to ${PLAN_STOPS.max}.`;
  if (!within(minutes, PLAN_MINUTES)) return `minutes must be a whole number from ${PLAN_MINUTES.min} to ${PLAN_MINUTES.max}.`;
  if (!within(count, { min: 1, max: MAX_PLANS })) return `count must be a whole number from 1 to ${MAX_PLANS}.`;
  if (!within(seed, { min: 0, max: 0xffffffff })) return "seed must be a whole number from 0 to 4294967295.";
  return null;
}

function isNew(plan: PlannedHunt, plans: readonly PlannedHunt[]): boolean {
  const ids = plan.stops.map((s) => s.placeId);
  return plans.every((other) => ids.filter((id) => !other.stops.some((s) => s.placeId === id)).length >= MIN_DIFFERENT_PLACES);
}

/**
 * `count` plans that differ by at least two places. The first uses the seed
 * given and the rest use the seeds after it; each records its own, so any one
 * of them can be made again alone.
 */
export function planHunts(pack: PlacePack, request: PlanRequest, count = 1): PlanResult {
  const error = rangeError(request, count);
  if (error) return { ok: false, error };
  const usable = usablePlaces(pack, request);
  if (!usable.ok) return usable;
  if (usable.kits.length < request.stops) {
    return { ok: false, error: `No plan fits. Only ${usable.kits.length} places can be used, and you asked for ${request.stops} stops.` };
  }
  let plans: PlannedHunt[] = [];
  for (let i = 0; i < count * SEEDS_PER_PLAN && plans.length < count; i++) {
    const own = { ...request, seed: request.seed + i };
    const random = seededRandom(`${pack.id}:${own.seed}`);
    const found = search(random, usable.kits, own);
    if (!found.best) {
      // Another seed would search the same places and very likely fail the same way.
      if (plans.length === 0) return { ok: false, error: found.error };
      continue;
    }
    const plan = writeUp(random, pack, own, found.best);
    if (isNew(plan, plans)) plans = [...plans, plan];
  }
  return plans.length === count
    ? { ok: true, plans }
    : { ok: false, error: `Only ${plans.length} plans here differ by ${MIN_DIFFERENT_PLACES} places or more, and you asked for ${count}. Ask for fewer, or loosen the other options.` };
}
