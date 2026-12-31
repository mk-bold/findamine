import { ON_SITE_SHARE, varietyNeeded } from "@/lib/hunts/quality/thresholds";
import { huntMinutes } from "@/lib/hunts/quality/time-model";
import type { GradedOption, PlaceKit } from "./candidates";
import { CHALLENGE_TRIES, MAX_CREATIVE_STOPS, ODD_FACT_WEIGHT } from "./limits";
import { pickWeighted, type Random, type Route } from "./route";

/** Gives each stop a kind of challenge, so the hunt is varied and at least half of it needs you there. */

export type StopChallenge = GradedOption | { type: "photo_observation" | "short_text" | "creative_writing"; factIds: [] };

const open = (type: "photo_observation" | "short_text" | "creative_writing"): StopChallenge => ({ type, factIds: [] });

/** A photo or a short answer is planned around something to see, so it can't be done from home. */
export const needsYouThere = ({ type }: StopChallenge) => type === "photo_observation" || type === "short_text";

function choicesFor({ place, sights, graded }: PlaceKit, isLast: boolean): StopChallenge[] {
  const creative = place.access.sensitivity === "respectful" ? [] : [open("creative_writing")];
  const writing = [...(sights.length > 0 ? [open("short_text")] : []), ...creative];
  // The story ends in the player's own words, not on a quiz question.
  return isLast ? writing : [...writing, ...(sights.length > 0 ? [open("photo_observation")] : []), ...graded];
}

/** Any kind equally often. Within a kind, facts behind an odd detail come up more, so the clue and the challenge are about one thing. */
function pickOne(random: Random, { details }: PlaceKit, choices: readonly StopChallenge[]): StopChallenge | null {
  const kinds = [...new Set(choices.map((c) => c.type))];
  const kind = pickWeighted(random, kinds, () => 1);
  const odd = new Set(details.flatMap((d) => d.detail.basedOn));
  return pickWeighted(random, choices.filter((c) => c.type === kind), (c) => (c.factIds.some((id) => odd.has(id)) ? ODD_FACT_WEIGHT : 1));
}

function isGoodMix(mix: readonly StopChallenge[]): boolean {
  const count = (test: (c: StopChallenge) => boolean) => mix.filter(test).length;
  return (
    new Set(mix.map((c) => c.type)).size >= varietyNeeded(mix.length) &&
    count(needsYouThere) >= mix.length * ON_SITE_SHARE &&
    count((c) => c.factIds.length > 0) > 0 &&
    count((c) => c.type === "creative_writing") <= MAX_CREATIVE_STOPS &&
    mix.every((c, i) => i === 0 || c.type !== mix[i - 1].type)
  );
}

export interface Mix {
  challenges: StopChallenge[];
  minutes: number;
}

/** The good mix that comes closest to the time asked for, or null when no try was good. */
export function pickChallenges(random: Random, route: Route, wantedMinutes: number): Mix | null {
  const choices = route.kits.map((kit, i) => choicesFor(kit, i === route.kits.length - 1));
  const mixes = Array.from({ length: CHALLENGE_TRIES }, () => choices.map((c, i) => pickOne(random, route.kits[i], c)))
    .filter((mix): mix is StopChallenge[] => mix.every((c) => c !== null))
    .filter(isGoodMix)
    .map((challenges) => ({ challenges, minutes: huntMinutes(route.walkM, challenges.map((c) => c.type)) }));
  const miss = ({ minutes }: Mix) => Math.abs(minutes - wantedMinutes);
  return mixes.reduce<Mix | null>((best, mix) => (best && miss(best) <= miss(mix) ? best : mix), null);
}
