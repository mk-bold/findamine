import { distanceM, MIN_PIN_SPACING_M, type Place, type PlacePack } from "@/lib/hunts/places/place-pack";
import { containsPhrase, contentStems, stem } from "@/lib/hunts/quality/text";
import { CONFIDENCE_STRENGTH, NOTE_PENALTY, ORDER_ITEMS, SECOND_DETAIL_SHARE, UNKNOWN_HOURS_FACTOR } from "./limits";
import type { Fact, OddDetail, PlanRequest, Sight } from "./types";

/** What a pack offers each stop, with everything it warns against taken out. */

/** Facts that can hold a graded answer, and the kind of challenge each one suits. */
export type GradedOption =
  | { type: "multiple_choice"; factIds: string[] }
  | { type: "numeric_entry"; factIds: string[]; value: number }
  | { type: "sorting_ordering"; factIds: string[]; years: number[] };

export interface PlaceKit {
  place: Place;
  facts: Fact[];
  details: Array<{ detail: OddDetail; strength: number }>;
  sights: Sight[];
  graded: GradedOption[];
  /** 0 to 1: how good a stop this place makes. */
  strength: number;
}

// ── Graded answers ───────────────────────────────────────────

/** Whole numbers written in digits; not "9-by-12", "96th", "1980s", "4.5" or "11:30". */
const NUMBER = /(?<![\p{L}\d.,:/-])(\d{1,3}(?:,\d{3})+|\d+)(?![\d:/%-]|[.,]\d|\p{L})/gu;
/** Words that make a number a guess. A typed answer must match exactly, so these can't be keys. */
const INEXACT_BEFORE =
  /\b(?:about|around|almost|nearly|roughly|approximately|over|under|more than|less than|fewer than|at least|at most|up to|as (?:much|many) as|some)\s+\$?$/i;
/** The 16 in "June 16" is a date, not an amount. */
const MONTH_BEFORE = /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+$/i;
const SCALE_AFTER = /^\s+(?:hundred|thousand|million|billion|or so)\b/i;
const YEAR = /^(?:1[5-9]|20)\d\d$/;
/** "By 2006" and "the 1940s" don't say when it happened. */
const INEXACT_YEAR_BEFORE = /\b(?:about|around|circa|by|before|after|until|since)\s+$/i;
const INEXACT_YEAR_AFTER = /^(?:s\b|\s*b\.?c)/i;

/** The one exact number in a fact, or null when there is none, or a choice of several. Years don't count: "in what year" is a dull question. */
export function soleNumber(text: string): number | null {
  const values = [...text.matchAll(NUMBER)].flatMap((m) => {
    const before = text.slice(0, m.index);
    const inexact = INEXACT_BEFORE.test(before) || SCALE_AFTER.test(text.slice(m.index + m[0].length));
    return YEAR.test(m[1]) || MONTH_BEFORE.test(before) ? [] : [inexact ? null : Number(m[1].replaceAll(",", ""))];
  });
  return values.length === 1 ? values[0] : null;
}

/** The only year in a fact, or null. Any second year would make its place in an order arguable. */
export function soleYear(text: string): number | null {
  const years: string[] = text.match(/(?<!\d)(?:1[5-9]|20)\d\d(?!\d)/g) ?? [];
  if (years.length !== 1) return null;
  const year = years[0];
  const at = text.indexOf(year);
  return INEXACT_YEAR_BEFORE.test(text.slice(0, at)) || INEXACT_YEAR_AFTER.test(text.slice(at + year.length)) ? null : Number(year);
}

/** Pack rule: grade only on facts a strong source says plainly, with no warning attached. */
const gradeable = (fact: Fact) => fact.confidence === "high" && fact.note === undefined;

/**
 * Only a fact behind an odd detail can carry a graded answer on its own. "How
 * many sculptures are there?" is firm and dull, and it leaves the odd thing out.
 */
function gradedOptions(facts: readonly Fact[], details: readonly OddDetail[]): GradedOption[] {
  const odd = new Set(details.flatMap((d) => d.basedOn));
  const sure = facts.filter(gradeable);
  const dated = sure
    .flatMap(({ id, text }) => {
      const year = soleYear(text);
      return year === null ? [] : [{ id, year }];
    })
    .sort((a, b) => a.year - b.year)
    .filter(({ year }, i, all) => i === 0 || all[i - 1].year !== year)
    .slice(0, ORDER_ITEMS.max);
  const oddAndSure = sure.filter(({ id }) => odd.has(id));
  return [
    ...oddAndSure.map(({ id }): GradedOption => ({ type: "multiple_choice", factIds: [id] })),
    ...oddAndSure.flatMap(({ id, text }): GradedOption[] => {
      const value = soleNumber(text);
      return value === null ? [] : [{ type: "numeric_entry", factIds: [id], value }];
    }),
    ...(dated.length >= ORDER_ITEMS.min && dated.some(({ id }) => odd.has(id))
      ? [{ type: "sorting_ordering" as const, factIds: dated.map((d) => d.id), years: dated.map((d) => d.year) }]
      : []),
  ];
}

// ── Things to see ────────────────────────────────────────────

/** Words that turn up at most places, so sharing one means nothing. */
const COMMON_SIGHT_WORDS = new Set(["building", "campus", "outside", "inside", "north", "south", "east", "west", "side", "wall"].map(stem));

/** Whether something to see belongs to an odd detail: the stone ball, not the mural round the corner. */
export function sightFits(sight: Pick<Sight, "text">, detail: OddDetail, facts: readonly Fact[]): boolean {
  const told = [detail.text, ...facts.filter((f) => detail.basedOn.includes(f.id)).map((f) => f.text)].join(" ");
  const known = new Set(contentStems(told));
  return contentStems(sight.text).some((s) => known.has(s) && !COMMON_SIGHT_WORDS.has(s));
}

// ── Kits ─────────────────────────────────────────────────────

/** Null when a fact behind the detail can't be used. */
function detailStrength({ basedOn }: OddDetail, usable: readonly Fact[]): number | null {
  const behind = basedOn.map((id) => usable.find((f) => f.id === id));
  const scores = behind.map((fact) =>
    fact && fact.confidence !== "low" ? CONFIDENCE_STRENGTH[fact.confidence] - (fact.note ? NOTE_PENALTY : 0) : null
  );
  return scores.every((s) => s !== null) ? Math.min(...scores) : null;
}

/** True when players could get to a locked door: nobody has confirmed the hours. */
export const hoursUnknown = ({ access }: Place) => access.setting !== "outdoors" && access.hours === null;

function kitFor(place: Place, isGone: (text: string) => boolean): PlaceKit | null {
  const facts = place.facts.filter((f) => f.confidence !== "low" && !isGone(f.text));
  const details = place.oddDetails
    .filter((d) => !isGone(d.text))
    .flatMap((detail) => {
      const strength = detailStrength(detail, facts);
      return strength === null ? [] : [{ detail, strength }];
    })
    .sort((a, b) => b.strength - a.strength);
  if (details.length === 0) return null;
  const [best, second] = details;
  const interest = best.strength * (1 - SECOND_DETAIL_SHARE) + (second?.strength ?? 0) * SECOND_DETAIL_SHARE;
  return {
    place,
    facts,
    details,
    // Sounds are left out: a player could wait an hour for the bells.
    sights: place.visibleThings.filter((v) => v.action !== "hear" && !isGone(v.text)),
    graded: gradedOptions(facts, details.map((d) => d.detail)),
    strength: interest * (hoursUnknown(place) ? UNKNOWN_HOURS_FACTOR : 1),
  };
}

export type KitsResult = { ok: true; kits: PlaceKit[] } | { ok: false; error: string };

function requestError({ places }: PlacePack, { start, exclude, include }: PlanRequest): string | null {
  const ids = new Set(places.map((p) => p.id));
  const unknown = [...new Set([...(start === null ? [] : [start]), ...exclude, ...include])].filter((id) => !ids.has(id));
  if (unknown.length > 0) return `The pack has no place called ${unknown.join(", ")}. It has: ${[...ids].join(", ")}.`;
  const both = include.filter((id) => exclude.includes(id));
  if (both.length > 0) return `${both.join(", ")} can't be both included and excluded.`;
  if (start === null) return null;
  if (exclude.includes(start)) return `The start, ${start}, is also excluded.`;
  const { hold } = places.find((p) => p.id === start)!;
  return hold && !include.includes(start) ? `The start, ${start}, is on hold: ${hold.reason} Include it to use it anyway.` : null;
}

/** The places this request may use. */
export function usablePlaces(pack: PlacePack, request: PlanRequest): KitsResult {
  const error = requestError(pack, request);
  if (error) return { ok: false, error };
  const isGone = (text: string) => pack.doNotUse.some(({ name }) => containsPhrase(text, name));
  const allowed = ({ id, name, aliases, access, hold }: Place) =>
    !request.exclude.includes(id) &&
    (!hold || request.include.includes(id)) &&
    access.sensitivity !== "worship" &&
    ![name, ...aliases].some(isGone);
  const kits = pack.places.filter(allowed).flatMap((place) => kitFor(place, isGone) ?? []);
  if (request.start !== null && !kits.some((k) => k.place.id === request.start)) {
    return { ok: false, error: `The pack's own warnings rule out starting at ${request.start}.` };
  }
  return { ok: true, kits };
}

/** Two stops whose circles touch could both unlock from one spot. The pack's own minimum gap applies too. */
export function tooClose(a: Place, b: Place): boolean {
  return distanceM(a.pin, b.pin) < Math.max(MIN_PIN_SPACING_M, a.pin.radiusM + b.pin.radiusM);
}
