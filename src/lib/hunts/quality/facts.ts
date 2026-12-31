import { containsPhrase, contentStems, overlap, sentences } from "./text";
import { clockTime, numbersIn, numericAnswer } from "./numbers";
import { DATED_ITEM_MATCH, FACT_WORD_MATCH } from "./thresholds";
import type { PrimerDraft } from "./types";

/**
 * Can a graded answer be found in what the player has read? This compares
 * words and numbers, not meaning, so anything short of a clear match comes back
 * "unverified", never as a pass. Two results fail the hunt, and are kept for what
 * code can be sure of: "unsupported", a question about the past with nothing given
 * to answer it from, and "contradicted", an order the primer's own dates rule out.
 */

export type FactCheck =
  | { kind: "stated"; how: string }
  | { kind: "computed"; how: string }
  | { kind: "unverified"; why: string }
  /** The answer may be there to see, so someone has to go and look. */
  | { kind: "on-site"; answer: string }
  | { kind: "unsupported"; why: string }
  | { kind: "contradicted"; why: string };

export interface GradedFact {
  question: string;
  answer: string;
  options: readonly string[];
}

function primerText(primer: PrimerDraft): string {
  return [primer.title, primer.text, ...primer.items].join("\n");
}

const OPERATIONS: ReadonlyArray<[sign: string, run: (a: number, b: number) => number]> = [
  ["-", (a, b) => a - b],
  ["+", (a, b) => a + b],
  ["×", (a, b) => a * b],
  ["÷", (a, b) => a / b],
];

/**
 * One sum on two known numbers that gives `target`. At least one of them must
 * come from this stop: any small number can be made from two unrelated ones.
 */
function oneStepSum(target: number, fromThisStop: readonly number[], fromEarlier: readonly number[]): string | null {
  const known = [...new Set([...fromThisStop, ...fromEarlier])];
  for (const [sign, run] of OPERATIONS) {
    for (const a of known) {
      for (const b of known) {
        if (!fromThisStop.includes(a) && !fromThisStop.includes(b)) continue;
        if (a !== b && Math.abs(run(a, b) - target) < 1e-9) return `${a} ${sign} ${b}`;
      }
    }
  }
  return null;
}

function checkNumber(target: number, fact: GradedFact, primers: readonly PrimerDraft[], own: PrimerDraft | null): FactCheck {
  const read = primers.flatMap((p) => numbersIn(primerText(p)));
  if (read.includes(target)) return { kind: "stated", how: `${target} appears in a primer` };
  const asked = numbersIn(fact.question);
  const sum = oneStepSum(target, [...asked, ...(own ? numbersIn(primerText(own)) : [])], read);
  if (sum) return { kind: "computed", how: `${sum} = ${target}` };
  return { kind: "unverified", why: `${target} is not in a primer and no single sum on the numbers given produces it` };
}

function bestWordMatch(answer: string, primers: readonly PrimerDraft[]): number {
  return Math.max(0, ...primers.map((p) => (containsPhrase(primerText(p), answer) ? 1 : overlap(answer, primerText(p)))));
}

function checkWords(fact: GradedFact, primers: readonly PrimerDraft[]): FactCheck {
  if (contentStems(fact.answer).length === 0) return { kind: "unverified", why: "the answer has no words to look for" };
  const match = bestWordMatch(fact.answer, primers);
  if (match < FACT_WORD_MATCH) {
    return { kind: "unverified", why: `only ${Math.round(match * 100)}% of the answer's words are in one primer` };
  }
  const rival = fact.options.find((o) => o !== fact.answer && bestWordMatch(o, primers) >= match);
  if (rival) return { kind: "unverified", why: `the primer mentions "${rival}" just as clearly` };
  return { kind: "stated", how: "the answer's words are in a primer" };
}

/** Wording that points at something in front of the player. Kept broad: one of these is enough to spare the gate. */
const VISIBLE =
  /\b(?:look|see|read|count|carved|written|painted|printed|engraved|inscribed|shown|sign|plaque|cornerstone|inscription|marker|label|statue|sculpture|mural|columns?|windows?|doors?|steps|front|facade|wall|roof|here|in front of|from where|above|nearby|visible|standing)\b/i;

/** Questions about the past, which looking around does not answer. Kept narrow: when unsure, a reader decides. */
const ABOUT_THE_PAST =
  /\b(?:(?:what|which) (?:year|decade|century)|when (?:was|were|did)|who (?:founded|built|designed|invented|discovered|started)|why did|originally|earliest|chronological|how (?:old|long ago))\b/i;

/** What to say when the player has been given no text or numbers to work from. */
function nothingToGoOn(question: string, answer: string): FactCheck {
  return ABOUT_THE_PAST.test(question) && !VISIBLE.test(question)
    ? { kind: "unsupported", why: "no primer has been shown by this stop" }
    : { kind: "on-site", answer };
}

/** `primers` are all the player has seen by now; `own` is this stop's. */
export function checkFact(fact: GradedFact, primers: readonly PrimerDraft[], own: PrimerDraft | null): FactCheck {
  const noNumbers = numbersIn(fact.question).length === 0;
  if (primers.length === 0 && noNumbers) return nothingToGoOn(fact.question, fact.answer);
  const target = numericAnswer(fact.answer);
  const check = target === null ? checkWords(fact, primers) : checkNumber(target, fact, primers, own);
  // Earlier primers are about other places; a question about this one still needs a look.
  const looksAround = own === null && noNumbers && VISIBLE.test(fact.question);
  return check.kind === "unverified" && looksAround ? { kind: "on-site", answer: fact.answer } : check;
}

/** What the primer line that best matches an ordering item says, read by `read`; null if unclear. */
function markFor(item: string, lines: readonly string[], read: (line: string) => number | null): number | null {
  const marked = lines.flatMap((line) => {
    const mark = read(line);
    return mark === null ? [] : [{ mark, match: overlap(item, line) }];
  });
  const best = Math.max(0, ...marked.map((m) => m.match));
  if (best < DATED_ITEM_MATCH) return null;
  const marks = new Set(marked.filter((m) => m.match === best).map((m) => m.mark));
  return marks.size === 1 ? [...marks][0] : null;
}

function onlyYear(line: string): number | null {
  const years = line.match(/\b1\d{3}\b|\b20\d{2}\b/g);
  return years?.length === 1 ? Number(years[0]) : null;
}

const formatClock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

const allKnown = (marks: Array<number | null>): marks is number[] => marks.every((m) => m !== null);
const ascends = (marks: readonly number[]) => marks.every((m, i) => i === 0 || marks[i - 1] < m);

/** Where each item sits in a list of lines, or null unless every item clearly matches a line of its own. */
function positions(order: readonly string[], lines: readonly string[]): number[] | null {
  const at = order.map((item) => {
    const matches = lines.map((line) => overlap(item, line));
    const best = Math.max(0, ...matches);
    const where = matches.indexOf(best);
    return best >= FACT_WORD_MATCH && matches.lastIndexOf(best) === where ? where : null;
  });
  return allKnown(at) && new Set(at).size === at.length ? at : null;
}

const clauses = (text: string) => text.split(/[.!?,;:]\s+|\s+(?:and )?then\s+/i).filter(Boolean);

const EARLIEST_FIRST = /\b(?:earliest|oldest) (?:one )?first\b|\b(?:earliest|oldest) to (?:latest|newest|most recent)\b|\bchronological\b/i;
const LATEST_FIRST = /\b(?:latest|newest|youngest|last|most recent) (?:one )?first\b|\breverse\b|\bbackwards?\b/i;

/** Only when the question plainly asks for earliest first: any other order may be the one it means. */
function wantsEarliestFirst(question: string): boolean {
  return EARLIEST_FIRST.test(question) && !LATEST_FIRST.test(question);
}

export function checkOrder(question: string, order: readonly string[], primers: readonly PrimerDraft[]): FactCheck {
  if (primers.length === 0) return nothingToGoOn(question, order.join(", "));
  const lines = primers.flatMap((p) => [...sentences(p.text), ...p.items]);
  const scales: ReadonlyArray<[name: string, read: (line: string) => number | null, show: (mark: number) => string]> = [
    ["dates", onlyYear, String],
    ["clock times", clockTime, formatClock],
  ];
  for (const [name, read, show] of scales) {
    const marks = order.map((item) => markFor(item, lines, read));
    if (!allKnown(marks)) continue;
    const shown = marks.map(show).join(", ");
    if (ascends(marks)) return { kind: "stated", how: `primer ${name} run ${shown}` };
    const goesBack = marks.some((m, i) => i > 0 && marks[i - 1] > m);
    const why = `primer ${name} for this order run ${shown}, which is not earliest first`;
    return { kind: goesBack && wantsEarliestFirst(question) ? "contradicted" : "unverified", why };
  }
  const listed = primers.map((p) => positions(order, p.items)).filter((p) => p !== null);
  const told = primers.flatMap((p) => [positions(order, sentences(p.text)), positions(order, clauses(p.text))]).filter((p) => p !== null);
  if ([...listed, ...told].some(ascends)) return { kind: "stated", how: "a primer gives the items in this order" };
  return {
    kind: "unverified",
    why: listed.length > 0 ? "a primer lists these items in a different order" : "no primer gives dates, times or a sequence for every item",
  };
}
