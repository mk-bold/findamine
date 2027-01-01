import type { PlannedHunt } from "@/lib/hunts/planner";
import { seededShuffle } from "@/lib/play/stop-order";
import { NAMES_OFFERED, PREMISES } from "./limits";

/**
 * Starting points for the premise writer. Left alone, a small model writes the
 * same retired professor every time, so the plan's seed deals out who might be
 * talking and what they might be called.
 */

const SPEAKERS = [
  "someone settling a bet with a relative that has gone on far too long",
  "someone returning a thing that was never theirs to keep",
  "a retired campus worker with a grudge against one of these places",
  "a parent trying to impress a grown-up child who is only here for the afternoon",
  "a former tour guide who told one wrong fact for years and wants to put it right",
  "someone who has left a wedding toast far too late",
  "someone training their own replacement, and not enjoying it",
  "someone covering for a friend's small lie, which keeps growing",
  "one of two siblings who disagree about where their parents met",
  "someone who dropped out decades ago and never told their mother",
  "a very organized person whose plan for today has already gone wrong",
  "someone who has to apologize to an old roommate by the end of the walk",
  "a grandparent writing directions for a grandchild who is about to start here",
  "someone who was given a job title by accident and has been faking it since",
] as const;

const NAMES = [
  "Dell", "Norma", "Kip", "Lorraine", "Tevita", "Curtis", "Ana", "Russ", "Priya", "Gwen", "Hal", "Denise", "Omar", "Verl", "Colleen", "Ramon",
  "Joy", "Wendell", "Tasha", "Gordy", "Luz", "Darlene", "Mitch", "Carol",
] as const;

export function ideasFor({ key, stops }: PlannedHunt): { speakers: string[]; names: string[] } {
  // A name that is also on a building or in a fact would confuse everybody.
  const real = JSON.stringify(stops);
  return {
    speakers: seededShuffle([...SPEAKERS], `${key}:speakers`).slice(0, PREMISES),
    names: seededShuffle([...NAMES], `${key}:names`).filter((n) => !new RegExp(`\\b${n}\\b`).test(real)).slice(0, NAMES_OFFERED),
  };
}
