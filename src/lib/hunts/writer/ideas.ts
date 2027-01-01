import type { PlannedHunt } from "@/lib/hunts/planner";
import { seededShuffle } from "@/lib/play/stop-order";
import { NAMES_OFFERED, PREMISES } from "./limits";

/**
 * Starting points for the premise writer. Left alone, a small model writes the
 * same retired professor with the same vague wish, so the plan's seed deals out
 * the shape of each story and who might be telling it. Every shape gives the
 * player a job, and ends with something they write.
 */

const SHAPES = [
  "Check a story. Somebody swears they spent a certain day on this exact route. At each stop the odd thing there shows that what they say they did could or couldn't have happened. At the last stop the player writes the true version.",
  "Follow somebody. They left, and sent the narrator one line from each place on this route about what they did there. The odd thing at each place shows which lines are made up, and so what they are really up to. At the last stop the player writes the message that answers them.",
  "Settle a claim. Two people both say one object is theirs, and each says what they did with it along this route. At each stop the odd thing there backs up one of them or trips them up. At the last stop the player rules who gets it.",
  "Test a letter. Somebody claims an object on the strength of an old letter, which says what the writer did with it at each place on this route. At each stop the odd thing there shows whether the writer was ever there. At the last stop the player rules real or fake, and so who keeps the object.",
] as const;

const SPEAKERS = [
  "an older sister", "a landlord", "a wedding DJ", "a youth soccer coach", "a retired mail carrier", "somebody's old roommate", "a grandmother with a new phone", "a piano teacher",
  "the treasurer of a very small club", "a bride's younger brother", "a pharmacist", "a bus driver", "a neighbor who keeps records", "the owner of a slow bakery",
] as const;

export const NAMES = [
  "Dell", "Norma", "Kip", "Lorraine", "Tevita", "Curtis", "Ana", "Russ", "Priya", "Gwen", "Hal", "Denise", "Omar", "Verl", "Colleen", "Ramon",
  "Joy", "Wendell", "Tasha", "Gordy", "Luz", "Darlene", "Mitch", "Carol",
] as const;

export function ideasFor({ key, stops }: PlannedHunt): { starts: string[]; names: string[] } {
  // A name that is also on a building or in a fact would confuse everybody.
  const real = JSON.stringify(stops);
  const shapes = seededShuffle([...SHAPES], `${key}:shapes`);
  const speakers = seededShuffle([...SPEAKERS], `${key}:speakers`);
  return {
    starts: shapes.slice(0, PREMISES).map((shape, i) => `Told by ${speakers[i]}. ${shape}`),
    names: seededShuffle([...NAMES], `${key}:names`).filter((n) => !new RegExp(`\\b${n}\\b`).test(real)).slice(0, NAMES_OFFERED),
  };
}

/** Made-up people named in a text. Writers may only use the names they are offered, so the list is enough to count them. In the order they come up. */
export const peopleIn = (text: string): string[] => [...new Set(text.match(new RegExp(`\\b(?:${NAMES.join("|")})\\b`, "g")) ?? [])];
