import { distanceMeters } from "@/lib/play/geo-filter";
import type { TargetAudience } from "@/lib/types/enums";
import { hasValidPin, stopPlaceMatcher } from "./gates";
import { fade, properNouns, readingGrade, tokenize, wordCount } from "./text";
import {
  BACKTRACK_MAX_STOPS,
  BACKTRACK_RATIO,
  CHALLENGE_HINT_MIN,
  CHALLENGE_MINUTES,
  CLUE_WORDS,
  DETOUR_FACTOR,
  DURATION_ERROR,
  LEG_METERS,
  MINUTES_PER_STOP,
  ON_SITE_SHARE,
  PLAYABILITY_WEIGHTS,
  READING_GRADE_MAX,
  STOP_COUNT,
  VARIETY,
  WALK_METERS,
  WALK_METERS_PER_MINUTE,
} from "./thresholds";
import type { Finding, HuntDraft, ScoredRule, StopDraft } from "./types";
import { GENERIC_PLACE_WORDS } from "./word-lists";

/** Can a group actually play this and enjoy the walk? Everything here is measured, not judged. */

type RuleId = keyof typeof PLAYABILITY_WEIGHTS;

function rule(id: RuleId, score: number | null, measured: ScoredRule["measured"], fixes: Array<[number | null, string]> = []): ScoredRule {
  const findings: Finding[] = fixes.map(([stopIndex, fix]) => ({ rule: id, severity: "score", stopIndex, measured, fix }));
  return { rule: id, score, weight: PLAYABILITY_WEIGHTS[id], measured, findings };
}

/** Scores the share of stops that pass, with one fix per stop that doesn't. */
function perStop(
  id: RuleId,
  stops: readonly StopDraft[],
  check: (stop: StopDraft) => { measured: string | number; fix: string } | null
): ScoredRule {
  if (stops.length === 0) return rule(id, null, null);
  const problems = stops.flatMap((stop, stopIndex) => {
    const problem = check(stop);
    return problem ? [{ stopIndex, ...problem }] : [];
  });
  const passed = stops.length - problems.length;
  return {
    ...rule(id, passed / stops.length, `${passed} of ${stops.length} stops`),
    findings: problems.map(({ stopIndex, measured, fix }) => ({ rule: id, severity: "score", stopIndex, measured, fix })),
  };
}

const audienceOf = (hunt: HuntDraft): TargetAudience => hunt.audience ?? "all";

// ── Route ────────────────────────────────────────────────────

type Pin = { lat: number; lng: number };

/** Every stop's pin, or null while any is missing: a partial route would score too well. */
function pinsOf(hunt: HuntDraft): Pin[] | null {
  const pins = hunt.stops.filter(hasValidPin);
  return pins.length === hunt.stops.length && pins.length >= 2 ? pins : null;
}

function legsOf(pins: readonly Pin[]): number[] {
  return pins.slice(1).map((pin, i) => distanceMeters(pins[i], pin) * DETOUR_FACTOR);
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Shortest route that keeps the first and last stop. */
function shortestRoute(pins: readonly Pin[]): number {
  const last = pins[pins.length - 1];
  const visit = (from: Pin, left: readonly Pin[]): number =>
    left.length === 0
      ? distanceMeters(from, last)
      : Math.min(...left.map((next, i) => distanceMeters(from, next) + visit(next, [...left.slice(0, i), ...left.slice(i + 1)])));
  return visit(pins[0], pins.slice(1, -1)) * DETOUR_FACTOR;
}

function walkDistance(hunt: HuntDraft, legs: number[] | null): ScoredRule {
  if (!legs || hunt.shuffled) return rule("walk-distance", null, null);
  const total = Math.round(sum(legs));
  const { good, bad } = WALK_METERS[audienceOf(hunt)];
  const score = fade(total, good, bad);
  return rule("walk-distance", score, total, score < 1 ? [[null, `Shorten the walk from about ${total} m to ${good} m or less by choosing closer stops.`]] : []);
}

function longestLeg(hunt: HuntDraft, legs: number[] | null): ScoredRule {
  if (!legs || hunt.shuffled) return rule("longest-leg", null, null);
  const longest = Math.max(...legs);
  const at = legs.indexOf(longest) + 1;
  const score = fade(longest, LEG_METERS.good, LEG_METERS.bad);
  const metres = Math.round(longest);
  return rule("longest-leg", score, metres, score < 1 ? [[at, `Move this stop closer to the one before it, or add a stop between; the walk here is about ${metres} m.`]] : []);
}

function backtracking(hunt: HuntDraft, pins: Pin[] | null, legs: number[] | null): ScoredRule {
  if (!pins || !legs || hunt.shuffled || pins.length < 4 || pins.length > BACKTRACK_MAX_STOPS) return rule("backtracking", null, null);
  const best = shortestRoute(pins);
  if (best === 0) return rule("backtracking", null, null);
  const ratio = Math.round((sum(legs) / best) * 100) / 100;
  const score = fade(ratio, BACKTRACK_RATIO.good, BACKTRACK_RATIO.bad);
  return rule("backtracking", score, ratio, score < 1 ? [[null, `Reorder the middle stops; this route is ${ratio} times as long as the shortest one with the same start and finish.`]] : []);
}

/** Walking, plus finding each stop, plus doing each challenge. */
export function estimateMinutes(hunt: HuntDraft): number | null {
  const pins = pinsOf(hunt);
  if (!pins || hunt.stops.some((s) => s.challenge.type === null)) return null;
  const walking = sum(legsOf(pins)) / WALK_METERS_PER_MINUTE;
  const doing = sum(hunt.stops.map((s) => MINUTES_PER_STOP + (s.challenge.type ? CHALLENGE_MINUTES[s.challenge.type] : 0)));
  return Math.round(walking + doing);
}

function honestDuration(hunt: HuntDraft): ScoredRule {
  const estimate = estimateMinutes(hunt);
  if (estimate === null) return rule("duration-honest", null, null);
  if (!hunt.minutes) return rule("duration-honest", 0, `computed ${estimate} min`, [[null, `Set minutes to about ${estimate}.`]]);
  const score = fade(Math.abs(hunt.minutes - estimate) / estimate, DURATION_ERROR.good, DURATION_ERROR.bad);
  return rule(
    "duration-honest",
    score,
    `computed ${estimate} min, stated ${hunt.minutes}`,
    score < 1 ? [[null, `Change minutes from ${hunt.minutes} to about ${estimate}, which is what the walk and challenges add up to.`]] : []
  );
}

// ── Shape of the hunt ────────────────────────────────────────

function stopCount(hunt: HuntDraft): ScoredRule {
  const n = hunt.stops.length;
  const { idealMin, idealMax, hardMin, hardMax } = STOP_COUNT;
  const score = n < idealMin ? 1 - fade(n, hardMin, idealMin) : fade(n, idealMax, hardMax);
  return rule("stop-count", score, n, score < 1 ? [[null, `Use ${idealMin} to ${idealMax} stops; this hunt has ${n}.`]] : []);
}

function challengeVariety(hunt: HuntDraft): ScoredRule {
  const types = hunt.stops.flatMap((s) => (s.challenge.type ? [s.challenge.type] : []));
  if (types.length < 2) return rule("challenge-variety", null, null);
  const distinct = new Set(types).size;
  const needed = Math.min(VARIETY.maxNeeded, Math.ceil(types.length * VARIETY.shareOfStops));
  const score = Math.min(1, distinct / needed);
  return rule("challenge-variety", score, `${distinct} types`, score < 1 ? [[null, `Use at least ${needed} different challenge types; this hunt has ${distinct}.`]] : []);
}

const ON_SITE_TYPES: ReadonlySet<string> = new Set(["photo_observation", "data_collection"]);

/** Wording that only makes sense while standing there. */
const ON_SITE_CUES =
  /\b(?:look (?:around|up|at|closely|for|inside|under)|you can see|find (?:a|an|the|one|any)|count|pace|measure|standing|stand (?:by|at|in|inside|under|near)|in front of you|from here|right here|read the|plaque|within \d+|this (?:building|statue|sculpture|wall|door|plaza|square|room)|near this|inscription|carved)\b/i;

function onSite(hunt: HuntDraft): ScoredRule {
  if (hunt.stops.length === 0) return rule("on-site-share", null, null);
  const needsYou = ({ challenge }: StopDraft) =>
    (challenge.type !== null && ON_SITE_TYPES.has(challenge.type)) || ON_SITE_CUES.test(challenge.question);
  const remote = hunt.stops.flatMap((stop, i) => (needsYou(stop) ? [] : [i]));
  const share = (hunt.stops.length - remote.length) / hunt.stops.length;
  const score = Math.min(1, share / ON_SITE_SHARE);
  const toChange = Math.ceil(hunt.stops.length * ON_SITE_SHARE) - (hunt.stops.length - remote.length);
  const which = remote.map((i) => i + 1).join(", ");
  const fix = `Change at least ${toChange} of these stops' challenges (${which}) to need something the player can only see, count or read there.`;
  return rule("on-site-share", score, `${Math.round(share * 100)}% of stops`, score < 1 ? [[null, fix]] : []);
}

// ── Text of each stop ────────────────────────────────────────

/** How much a hint narrows the search: names, numbers, directions and kinds of place. */
function specificity(hint: string): number {
  return properNouns(hint).length + tokenize(hint).filter((t) => GENERIC_PLACE_WORDS.has(t.norm) || /^\d/.test(t.norm)).length;
}

function hintLadder(hunt: HuntDraft): ScoredRule {
  return perStop("hint-ladder", hunt.stops, (stop) => {
    if (stop.hints.length < 2) return { measured: `${stop.hints.length} hints`, fix: "Write clue hints that get more specific, ending with the place itself." };
    const last = stop.hints[stop.hints.length - 1];
    if (stopPlaceMatcher(hunt, stop).find(last)) return null;
    const levels = stop.hints.map(specificity);
    return levels[levels.length - 1] >= Math.max(...levels) && levels[levels.length - 1] > 0
      ? null
      : { measured: levels.join(" then "), fix: "Make the last clue hint the most specific one; name the place or say exactly where it is." };
  });
}

function challengeHintCount(hunt: HuntDraft): ScoredRule {
  return perStop("challenge-hints", hunt.stops, ({ challenge }) => {
    const n = challenge.hints.filter(Boolean).length;
    return n >= CHALLENGE_HINT_MIN ? null : { measured: n, fix: `Write at least ${CHALLENGE_HINT_MIN} challenge hints; this stop has ${n}.` };
  });
}

function readingLevel(hunt: HuntDraft): ScoredRule {
  const max = READING_GRADE_MAX[audienceOf(hunt)];
  return perStop("reading-level", hunt.stops, (stop) => {
    const grade = readingGrade([stop.clue, stop.primer?.text ?? "", stop.challenge.question].join(" "));
    return grade === null || grade <= max
      ? null
      : { measured: grade, fix: `Use shorter sentences and plainer words; this stop reads at grade ${grade} and the limit is ${max}.` };
  });
}

function clueLength(hunt: HuntDraft): ScoredRule {
  const { min, max } = CLUE_WORDS[audienceOf(hunt)];
  return perStop("clue-length", hunt.stops, (stop) => {
    const words = wordCount(stop.clue);
    if (words >= min && words <= max) return null;
    return words < min
      ? { measured: words, fix: `Add one specific detail to the clue; it has ${words} words and should have at least ${min}.` }
      : { measured: words, fix: `Cut the clue from ${words} words to ${max} or fewer.` };
  });
}

export function scorePlayability(hunt: HuntDraft): ScoredRule[] {
  const pins = pinsOf(hunt);
  const legs = pins && legsOf(pins);
  return [
    stopCount(hunt),
    walkDistance(hunt, legs),
    longestLeg(hunt, legs),
    honestDuration(hunt),
    backtracking(hunt, pins, legs),
    challengeVariety(hunt),
    onSite(hunt),
    hintLadder(hunt),
    challengeHintCount(hunt),
    readingLevel(hunt),
    clueLength(hunt),
  ];
}
