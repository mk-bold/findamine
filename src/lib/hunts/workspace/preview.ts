import { gradeAnswer } from "@/app/api/v1/play/_lib/grading";
import { startedStopView, type StopSource } from "@/app/api/v1/play/_lib/stop-view";
import type { Find } from "@/lib/play/play-types";
import { challengeKind } from "./challenge-kinds";
import { cluePayload, partPayload } from "./parts";
import type { HuntFields, Stop } from "./types";

/**
 * A draft stop as a player would get it, without a play session.
 *
 * The draft is put in the shape it would be stored in and passed through the
 * play API's own view of a stop, so answers are stripped, and the place is
 * held back on Medium and Hard, by the same code as in a real hunt. Pure:
 * nothing here reads or writes anything.
 */

/** In the order the game shows them: the primer comes before the clue. */
export type PreviewStep = "primer" | "clue" | "walk" | "challenge";

/** What the challenge would store. A shared library challenge is shown like any other. */
const storedChallenge = (stop: Stop) => partPayload("challenge", { ...stop.challenge, libraryTaskId: null });

const NOT_A_TIME = "preview";

export function previewFind(stop: Stop, index: number, hunt: HuntFields): Find {
  const source = {
    id: stop.id,
    sort_order: index,
    clue_text: stop.clue.clue.trim(),
    locations: partPayload("place", stop.place),
    tasks: storedChallenge(stop),
    primers: partPayload("primer", stop.primer),
  } as unknown as StopSource;
  return startedStopView(source, NOT_A_TIME, { navigationHelp: hunt.navigationHelp, arrived: true, completed: false });
}

export function previewSteps(find: Find): PreviewStep[] {
  return [...(find.primers ? (["primer"] as const) : []), "clue", "walk", "challenge"];
}

/** Handed to a player one at a time. */
export function clueHintsOf(stop: Stop): string[] {
  return cluePayload(stop.clue).clue_hints as string[];
}

export type TryResult =
  | "right"
  | "partly"
  | "wrong"
  /** The challenge has no answer to compare with, by design. */
  | "any"
  /** The challenge needs an answer and the writer hasn't given one. */
  | "no-key";

/** Grades a tried answer with the function the play API uses. */
export function tryAnswer(stop: Stop, answer: string): TryResult {
  const { isCorrect, partialCredit, openEnded } = gradeAnswer(storedChallenge(stop), answer);
  if (openEnded) {
    const style = challengeKind(stop.challenge.type).answer;
    return style === "options" || style === "order" ? "no-key" : "any";
  }
  if (isCorrect) return "right";
  return partialCredit ? "partly" : "wrong";
}
