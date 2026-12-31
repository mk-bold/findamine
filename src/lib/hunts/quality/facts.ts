import { containsPhrase, contentStems, overlap, sentences, tokenize } from "./text";
import { DATED_ITEM_MATCH, FACT_WORD_MATCH } from "./thresholds";
import type { PrimerDraft } from "./types";

/**
 * Can a graded answer be found in what the player has read? This compares
 * words and numbers, not meaning, so anything short of a clear match comes back
 * "unverified", never as a pass.
 */

export type FactCheck =
  | { kind: "stated"; how: string }
  | { kind: "computed"; how: string }
  | { kind: "unverified"; why: string }
  | { kind: "unsupported"; why: string };

export interface GradedFact {
  question: string;
  answer: string;
  options: readonly string[];
}

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
];

const SCALES: Record<string, number> = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 };

const DIGITS = /(\d[\d,]*(?:\.\d+)?)(?:\s+(hundred|thousand|million|billion)\b)?/gi;

function digitNumbers(text: string): number[] {
  return [...text.matchAll(DIGITS)].map((m) => Number(m[1].replace(/,/g, "")) * (SCALES[m[2]?.toLowerCase()] ?? 1));
}

export function numbersIn(text: string): number[] {
  const digits = digitNumbers(text);
  const spelled = tokenize(text).map((t) => NUMBER_WORDS.indexOf(t.norm)).filter((n) => n >= 0);
  return [...digits.filter(Number.isFinite), ...spelled];
}

function primerText(primer: PrimerDraft): string {
  return [primer.title, primer.text, ...primer.items].join("\n");
}

/** "13" or "About 17%" are number answers; "Built in 1902 by students" is not. */
function numericAnswer(answer: string): number | null {
  const numbers = digitNumbers(answer);
  return numbers.length === 1 && tokenize(answer).length <= 3 ? numbers[0] : null;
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
  // A question that supplies its own numbers may need a longer calculation.
  if (asked.length >= 2) return { kind: "unverified", why: "the calculation takes more than one step" };
  return { kind: "unsupported", why: `${target} is not in a primer and no single sum on the numbers given produces it` };
}

function bestWordMatch(answer: string, primers: readonly PrimerDraft[]): number {
  return Math.max(0, ...primers.map((p) => (containsPhrase(primerText(p), answer) ? 1 : overlap(answer, primerText(p)))));
}

function checkWords(fact: GradedFact, primers: readonly PrimerDraft[]): FactCheck {
  if (primers.length === 0) return { kind: "unsupported", why: "no primer has been shown by this stop" };
  if (contentStems(fact.answer).length === 0) return { kind: "unverified", why: "the answer has no words to look for" };
  const match = bestWordMatch(fact.answer, primers);
  if (match < FACT_WORD_MATCH) {
    return { kind: "unverified", why: `only ${Math.round(match * 100)}% of the answer's words are in one primer` };
  }
  const rival = fact.options.find((o) => o !== fact.answer && bestWordMatch(o, primers) >= match);
  if (rival) return { kind: "unverified", why: `the primer mentions "${rival}" just as clearly` };
  return { kind: "stated", how: "the answer's words are in a primer" };
}

/** `primers` are all the player has seen by now; `own` is this stop's. */
export function checkFact(fact: GradedFact, primers: readonly PrimerDraft[], own: PrimerDraft | null): FactCheck {
  const target = numericAnswer(fact.answer);
  return target === null ? checkWords(fact, primers) : checkNumber(target, fact, primers, own);
}

/** The year on the primer line that best matches an ordering item, or null. */
function yearFor(item: string, lines: readonly string[]): number | null {
  const dated = lines.flatMap((line) => {
    const years = line.match(/\b1\d{3}\b|\b20\d{2}\b/g);
    return years?.length === 1 ? [{ year: Number(years[0]), match: overlap(item, line) }] : [];
  });
  const best = Math.max(0, ...dated.map((d) => d.match));
  if (best < DATED_ITEM_MATCH) return null;
  const years = new Set(dated.filter((d) => d.match === best).map((d) => d.year));
  return years.size === 1 ? [...years][0] : null;
}

export function checkOrder(order: readonly string[], primers: readonly PrimerDraft[]): FactCheck {
  if (primers.length === 0) return { kind: "unsupported", why: "no primer has been shown by this stop" };
  const lines = primers.flatMap((p) => [...sentences(p.text), ...p.items]);
  const years = order.map((item) => yearFor(item, lines));
  const missing = years.indexOf(null);
  if (missing >= 0) return { kind: "unverified", why: `no single dated primer line matches "${order[missing]}"` };
  const ascending = years.every((y, i) => i === 0 || (years[i - 1] as number) < (y as number));
  return ascending
    ? { kind: "stated", how: `primer dates run ${years.join(", ")}` }
    : { kind: "unverified", why: `primer dates run ${years.join(", ")}, which is not earliest first` };
}
