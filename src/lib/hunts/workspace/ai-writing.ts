import { partPayload } from "./parts";
import type { ChallengePart, Draft, Stop } from "./types";

/**
 * Having AI write a hunt in the builder: what it hands back and how that goes
 * into the draft. The person brings the places and what is there; the AI
 * brings the words. It never touches pins, place names or safety notes. What
 * it is asked is in ai-writing-prompt.ts, which stays on the server.
 */

export const MIN_AI_STOPS = 3;
export const MAX_AI_STOPS = 10;
export const MAX_IDEA = 500;

export interface StopWriting {
  id: string;
  clue: Stop["clue"];
  primer: Stop["primer"];
  challenge: ChallengePart;
}
export interface HuntWriting {
  title: string;
  description: string;
  stops: StopWriting[];
}

const hasChallenge = (stop: Stop) => partPayload("challenge", stop.challenge) !== null && (stop.challenge.libraryTaskId !== null || stop.challenge.question.trim() !== "");
const hasPrimer = (stop: Stop) => partPayload("primer", stop.primer) !== null;

/** Whether the person has written anything the AI could be asked to work around. */
export const hasOwnWriting = (draft: Draft): boolean =>
  draft.hunt.description.trim() !== "" || draft.stops.some((s) => s.clue.clue.trim() !== "" || s.clue.hints.some((h) => h.trim()) || hasChallenge(s) || hasPrimer(s));

/**
 * Puts the writing into the draft. With `keep`, whatever the person wrote
 * stays and only empty boxes are filled. Stops added, removed or moved since
 * it was asked for are left as they are now.
 */
export function applyWriting(draft: Draft, writing: HuntWriting, keep: boolean, untitled: string): Draft {
  const byId = new Map(writing.stops.map((s) => [s.id, s]));
  const named = draft.hunt.title.trim() !== "" && draft.hunt.title.trim() !== untitled;
  return {
    hunt: {
      ...draft.hunt,
      title: keep && named ? draft.hunt.title : writing.title,
      description: keep && draft.hunt.description.trim() ? draft.hunt.description : writing.description,
    },
    stops: draft.stops.map((stop) => {
      const written = byId.get(stop.id);
      if (!written) return stop;
      if (!keep) return { ...stop, clue: written.clue, primer: written.primer, challenge: written.challenge };
      // A primer and the challenge that is answered from it go together: half of each would not fit.
      const ownFacts = hasChallenge(stop);
      return {
        ...stop,
        clue: {
          clue: stop.clue.clue.trim() ? stop.clue.clue : written.clue.clue,
          hints: stop.clue.hints.map((h, i) => (h.trim() ? h : (written.clue.hints[i] ?? ""))),
        },
        primer: hasPrimer(stop) || ownFacts ? stop.primer : written.primer,
        challenge: ownFacts ? stop.challenge : written.challenge,
      };
    }),
  };
}
