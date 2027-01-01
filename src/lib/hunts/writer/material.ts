import type { PlannedHunt, PlannedStop } from "@/lib/hunts/planner";
import { WALK_METERS_PER_MINUTE } from "@/lib/hunts/quality/thresholds";
import type { Beat, ChallengeAnswer, ClueAnswer, Story } from "./types";

/** Gathers what a piece may use as true, for the prompt and for the checks, so the two can't disagree. */

export function walkLine({ walkFromPreviousM, direction }: PlannedStop): string {
  if (direction === null) return "This is where the walk starts.";
  return `About ${Math.max(1, Math.round(walkFromPreviousM / WALK_METERS_PER_MINUTE))} minutes' walk ${direction} of the stop before.`;
}

export function stopFacts(stop: PlannedStop): string[] {
  return stop.facts.map((f) => `${f.text}${f.note ? ` (Careful: ${f.note})` : ""}`);
}

/** Everything that may be stated about the place at this stop. */
export function placeText(stop: PlannedStop): string {
  return [
    stop.file.place, ...stop.file.aliases, stop.oddDetail, ...stop.facts.map((f) => f.text), stop.sight?.text ?? "", stop.standAt, walkLine(stop),
  ].join("\n");
}

export const beatText = ({ means, now }: Beat): string => `${means} ${now}`;

export function storyText({ premise, voice, beats, frame }: Story): string {
  return [
    ...(premise ? Object.values(premise) : []),
    ...(voice ? [...voice.samples, ...voice.would_say, voice.habit] : []),
    ...(beats ? [...beats.beats.map(beatText), beats.planted.thing, beats.planted.payoff] : []),
    ...(frame ? Object.values(frame) : []),
  ].join("\n");
}

export const clueText = ({ clue, hints }: ClueAnswer): string => [clue, ...hints].join("\n");

export function challengeText({ primer, question, challenge_hints }: ChallengeAnswer): string {
  return [primer?.text ?? "", question, ...challenge_hints].filter(Boolean).join("\n");
}
export const challengeTitles = ({ primer, task_title }: ChallengeAnswer): string => [primer?.title ?? "", task_title].filter(Boolean).join("\n");

/** What earlier stops have told the player: fair to bring up again later. */
export function toldBefore(plan: PlannedHunt, story: Story, stop: number): string {
  return plan.stops
    .slice(0, stop - 1)
    .flatMap((s, i) => {
      const clue = story.clues[i];
      const challenge = story.challenges[i];
      return [placeText(s), clue ? clueText(clue) : "", challenge ? challengeText(challenge) : ""];
    })
    .join("\n");
}

/** Everything a player can open at a stop, for the reader who checks it against the facts. */
export function fullPassage(story: Story, stop: number): string {
  const clue = story.clues[stop - 1];
  const challenge = story.challenges[stop - 1];
  return [clue ? clueText(clue) : "", challenge ? challengeText(challenge) : ""].join("\n");
}

/** What a player reads at a stop, as the judge sees it. Hints are left out: most players never open them. */
export function passage(story: Story, stop: number): string {
  const clue = story.clues[stop - 1];
  const challenge = story.challenges[stop - 1];
  return [clue?.clue, challenge?.primer?.text, challenge?.question].filter(Boolean).join("\n");
}
