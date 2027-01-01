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

export const beatText = ({ said, shows, so }: Beat): string => `${said} ${shows} ${so}`;

/** The voice samples are left out: they show a sound, and what is in them must not turn up in the hunt. */
export function storyText({ premise, beats, frame }: Story): string {
  return [
    ...(premise ? Object.values(premise) : []),
    ...(beats ? beats.beats.map(beatText) : []),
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

/** The answers a player chooses from, in the order the play screen shows them. */
export function optionsOf({ answer }: PlannedStop, { correct_answer: right, wrong_answers: wrong, labels }: ChallengeAnswer): string[] {
  if (answer.kind === "words" && right && wrong) return [...wrong.slice(0, answer.position), right, ...wrong.slice(answer.position)];
  return answer.kind === "order" ? answer.shown.map((i) => labels?.[answer.events[i].factId] ?? "") : [];
}

/** One stop with nothing the player doesn't get without asking: no hints, no answers. */
export function playerView(plan: PlannedHunt, story: Story, stop: number): string {
  const challenge = story.challenges[stop - 1]!;
  const options = optionsOf(plan.stops[stop - 1], challenge);
  return [
    `Clue: ${story.clues[stop - 1]!.clue}`,
    ...(challenge.primer ? [`To read there: ${challenge.primer.text}`] : []),
    `To do there: ${challenge.question}${options.length > 0 ? ` (${options.join(" / ")})` : ""}`,
  ].join("\n");
}

/** For finding a quoted line whatever its quote marks and spaces. */
export const flat = (text: string) => text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
export const has = (text: string | undefined, line: string) => !!text && flat(text).includes(flat(line));

/** Which piece a quoted line belongs to, or null when the stop doesn't hold it. */
export function findLine(story: Story, stop: number, line: string): "clue" | "challenge" | null {
  const clue = story.clues[stop - 1];
  if (clue && [clue.clue, ...clue.hints].some((t) => has(t, line))) return "clue";
  const challenge = story.challenges[stop - 1];
  return challenge && [challenge.primer?.text, challenge.question, ...challenge.challenge_hints].some((t) => has(t, line)) ? "challenge" : null;
}
