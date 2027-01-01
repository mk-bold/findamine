import { digitNumbers, numbersIn } from "@/lib/hunts/quality/numbers";
import { containsPhrase, contentStems, isCapitalized, properNouns, sentences, stem, tokenize } from "@/lib/hunts/quality/text";
import type { Note } from "./types";

/**
 * Finds numbers, names and physical details that nobody gave the writer. It
 * compares words, so a false claim made of supplied words gets past it; the
 * report asks a person to read for those.
 */

/** Always fine to mention at a hunt in a named region. */
const COMMON_NAMES = new Set(
  "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december christmas thanksgiving english america american ok okay mr mrs ms dr mom dad grandma grandpa aunt uncle".split(" ")
);

/** Things a player would look for. Inventing one sends somebody after a red door that isn't there. */
const PHYSICAL = new Set(
  `red orange yellow green blue purple pink white black brown gray grey golden silver copper bronze brass gold brick sandstone marble granite
  concrete glass steel iron metal wooden tile terrazzo plaster rusty painted carved engraved polished chipped cracked faded columns pillar arch arches dome steeple
  staircase stairs steps railing window windows door doors doorway archway roof chimney clock fountain pond bench benches plaque
  inscription tree trees hedge flowerbed ivy bell bells flag flagpole gate fence sidewalk courtyard lobby balcony basement statue sculpture
  mural pedestal cornerstone lamp lamppost`.split(/\s+/).map(stem)
);

/** Different words for one thing: a staircase has stairs. */
const SAME_THING = [["stairs", "staircase", "steps"], ["door", "doorway"], ["gray", "grey"], ["gold", "golden"], ["statue", "sculpture"], ["lamp", "lamppost"], ["arch", "archway"], ["flag", "flagpole"], ["metal", "bronze", "iron", "steel", "weld"]].map((group) =>
  group.map(stem)
);

const DIRECTIONS = /\b(?:north|south|east|west|northeast|northwest|southeast|southwest)(?:ern|ward)?\b/gi;
const SIDES = /\b(?:on|to) (?:the|your) (?:left|right)\b(?! (?:time|place|person|track|moment|answer|thing|one)\b)/i;

/** "Write one or two sentences" is an instruction, not a claim. */
const INSTRUCTION_NUMBERS = /\b(?:\d|one|two|three|four|five)(?:(?: or | to |-)(?:\d|two|three|four|five|six))? (?:short |quick |full |good )?(?:sentences?|lines?|words?)\b|\b(?:sentence|line|word) or (?:two|three)\b/gi;

/** Smaller ones are often idiom ("the two of us"), so they don't block. */
const SMALL_NUMBER = 3;

function newNumbers(text: string, supplied: string): Note[] {
  const plain = text.replace(INSTRUCTION_NUMBERS, " ");
  const known = new Set(numbersIn(supplied));
  const digits = new Set(digitNumbers(plain));
  const found = [...new Set(numbersIn(plain))].filter((n) => !known.has(n));
  return found.map((n) => ({
    level: digits.has(n) || (n > SMALL_NUMBER && n < 100) ? "must" : "should",
    rule: "new-number",
    text: `The number ${n} is not in what you were given. Take it out or use a number from the facts.`,
  }));
}

/** A capital after a quote mark or colon opens a sentence, so it says nothing. */
const opensQuote = (sentence: string, at: number) => /["“:(]\s*['‘]?$/.test(sentence.slice(0, at));

function newNames(text: string, supplied: string): Note[] {
  const known = new Set(tokenize(supplied).map((t) => stem(t.norm)));
  const names = sentences(text).flatMap((s) =>
    properNouns(s)
      .filter((t) => !/^I(?:['’]|$)/.test(t.raw) && !opensQuote(s, t.start) && !COMMON_NAMES.has(t.norm) && !known.has(stem(t.norm)))
      .map((t) => t.raw)
  );
  return [...new Set(names)].map((name) => ({
    level: "must",
    rule: "new-name",
    text: `"${name}" is not in the story or the facts. Use only names you were given.`,
  }));
}

function newDirections(text: string, supplied: string): Note[] {
  const known = supplied.toLowerCase();
  const made = [...text.matchAll(DIRECTIONS)].map((m) => m[0]).find((d) => !known.includes(d.toLowerCase().replace(/(?:ern|ward)$/, "")));
  const wrong = made ?? text.match(SIDES)?.[0];
  return wrong ? [{ level: "must", rule: "new-direction", text: `Nobody told you "${wrong}". Take the direction out or use the one you were given.` }] : [];
}

function newDetails(text: string, supplied: string): Note[] {
  const stems = contentStems(supplied);
  const known = new Set([...stems, ...SAME_THING.filter((group) => group.some((w) => stems.includes(w))).flat()]);
  const made = [...new Set(tokenize(text).filter((t) => PHYSICAL.has(stem(t.norm)) && !known.has(stem(t.norm))).map((t) => t.raw.toLowerCase()))];
  return made.length === 0
    ? []
    : [{ level: "should", rule: "new-detail", text: `Not in the facts: ${made.join(", ")}. A player would go looking for it. Take it out.` }];
}

const FEELING =
  "proud|ashamed|embarrassed|happy|unhappy|glad|sad|angry|furious|jealous|nervous|afraid|scared|thrilled|delighted|sorry|worried|lonely|bitter|pleased|relieved|smug|humble|stubborn";
/** "He was proud of it", "she hated the thing". Nobody knows that of a real person unless a source does. */
const FEELS = String.raw`(?: (?:always|never|probably|secretly|really|must have))*(?: (?:was|were|is|been|felt|looked)(?: so| very| rather| quite)? (?:${FEELING})| (?:loved|hated|enjoyed|regretted|resented|dreaded|bragged|boasted|adored))\b`;
const SPEAKS = String.raw` (?:said|says|told|swore|admitted|joked|insisted)\b`;
const PRONOUN_FEELS = new RegExp(String.raw`\b(?:[Hh]e|[Ss]he|[Tt]hey|who)${FEELS}`);

/**
 * Feelings and words put on the real people in the facts. "He" is taken for
 * one of them when the sentence shares words with the facts and names nobody
 * from the story. What the facts themselves say is fine.
 */
export function findInnerLife(text: string, facts: string, people: readonly string[]): Note[] {
  const known = new Set(contentStems(facts));
  const named = [...new Set(tokenize(facts).map((t) => t.raw.replace(/['’]s$/, "")))].filter((n) => n.length > 2 && isCapitalized(n) && !people.includes(n));
  const real = named.length > 0 ? new RegExp(String.raw`\b(?:${named.join("|")})(?:${FEELS}|${SPEAKS})`) : null;
  return sentences(text.replace(/[’‘]/g, "'")).flatMap((s) => {
    const isAboutFacts = contentStems(s).filter((w) => known.has(w)).length >= 2 && !people.some((p) => s.includes(p));
    const made = s.match(real ?? /$^/)?.[0] ?? (isAboutFacts ? s.match(PRONOUN_FEELS)?.[0] : undefined);
    if (!made || containsPhrase(facts, made)) return [];
    return [{ level: "must" as const, rule: "real-person", text: `"${made}" gives a feeling or words to a real person, and nobody told you that. Take it out. If you mean somebody in the story, use their name.` }];
  });
}

/** `titles` are written in capitals, so their words are not checked as names. */
export function findNewClaims(text: string, supplied: string, titles = ""): Note[] {
  return [
    ...newNumbers(`${titles}\n${text}`, supplied),
    ...newNames(text, supplied),
    ...newDirections(text, supplied),
    ...newDetails(`${titles}\n${text}`, supplied),
  ];
}
