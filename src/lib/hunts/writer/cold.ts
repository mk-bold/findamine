import { contentStems } from "@/lib/hunts/quality/text";
import { MAX_RECASTS, SAME_IDEA_WORDS } from "./limits";
import type { ColdAnswer, Premise, Story, Target } from "./types";

/**
 * Compares what somebody who knew nothing of the story made of it with the
 * outline. Their own "no, that wasn't clear" counts most; shared words only
 * catch the reader who was sure of the wrong thing.
 */

export interface LostPiece {
  target: Target;
  /** 0 for the description. */
  stop: number;
  problem: string;
}

function isSameIdea(told: string, meant: string): boolean {
  const wanted = new Set(contentStems(meant));
  return contentStems(told).filter((s) => wanted.has(s)).length >= Math.min(SAME_IDEA_WORDS, wanted.size);
}

/** Whether a text brings out what really happened, in words that the first sentence of the hunt didn't already have. */
export function tellsTruth({ line, truth }: Premise, text: string): boolean {
  const known = new Set(contentStems(line));
  const news = new Set(contentStems(truth).filter((s) => !known.has(s)));
  return new Set(contentStems(text).filter((s) => news.has(s))).size >= Math.min(SAME_IDEA_WORDS, news.size);
}

export function lostPieces(story: Story, answer: ColdAnswer): LostPiece[] {
  const { premise, beats } = story;
  if (!premise || !beats) return [];
  const last = answer.stops.length;
  const plot = `${premise.line} ${premise.object} ${premise.last_act}`;
  const frame: LostPiece[] = isSameIdea(`${answer.who_wants_what} ${answer.my_job}`, plot)
    ? []
    : [{ target: "frame", stop: 0, problem: `Somebody who read the whole hunt said it is about this: "${answer.who_wants_what}" and that their job was: "${answer.my_job}" It should be: ${premise.line} Make the description say that plainly.` }];
  const stops = answer.stops.flatMap(({ learned, clear }, i): LostPiece[] => {
    const { said, shows } = beats.beats[i];
    if (clear === "yes" && isSameIdea(learned, `${said} ${shows}`)) return [];
    return [{ target: "challenge", stop: i + 1, problem: `Somebody who read the whole hunt said this about what they found out here: "${learned}" They should have found out: ${shows} Say that in plain words, without an aside in the way.` }];
  });
  const knowsTruth = tellsTruth(premise, `${answer.stops[last - 1].learned} ${answer.ending}`);
  const again = (problem: string): LostPiece => ({ target: "challenge", stop: last, problem: `Somebody who read the whole hunt said it ended like this: "${answer.ending}" ${problem}` });
  // Not knowing what happened matters more than whatever else was unclear at the last stop.
  const untold = knowsTruth ? [] : [again(`They never found out what really happened. The question has to say it: ${premise.truth}`)];
  const unsettled = answer.settled_by_me === "yes" ? [] : [again(`Nothing they did settled it. What the player writes here has to settle it: ${beats.beats[last - 1].so}`)];
  const ending = [...untold, ...stops.filter((s) => s.stop === last), ...unsettled].slice(0, 1);
  return [...frame, ...ending, ...stops.filter((s) => s.stop !== last)].slice(0, MAX_RECASTS);
}
