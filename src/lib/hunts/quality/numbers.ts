import { tokenize } from "./text";

/** Reads the numbers in a text. Clock times are kept apart: the 45 in "10:45" is not a 45. */

const CLOCK = /(?<![\d:])(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])\.?m\b\.?|(?<![\d:])(\d{1,2}):(\d{2})(?!\d)/gi;

const SCALES: Record<string, number> = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 };

/** "1,450", "3.25", "3 million"; not the 36 in "B36". */
const DIGITS =
  /(?<![\p{L}\d])(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?(?:\s+(hundred|thousand|million|billion)\b)?/giu;

const UNITS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function digitNumbers(text: string): number[] {
  return [...text.replace(CLOCK, " ").matchAll(DIGITS)].map(
    (m) => Number(m[1].replace(/,/g, "") + (m[2] ?? "")) * (SCALES[m[3]?.toLowerCase()] ?? 1)
  );
}

/** "thirty-six", "one hundred", "a thousand". A lone "one" is left out: it is usually a pronoun. */
function spelledNumbers(text: string): number[] {
  const found: number[] = [];
  let value: number | null = null;
  let words = 0;
  let afterTens = false;
  const flush = () => {
    if (value !== null && !(value === 1 && words === 1)) found.push(value);
    value = null;
    words = 0;
    afterTens = false;
  };
  let previous = "";
  for (const { norm } of tokenize(text)) {
    const unit = UNITS.indexOf(norm);
    const ten = TENS.indexOf(norm);
    const scale = SCALES[norm];
    if (scale) {
      // "3 million" was already read with the digits.
      if (value !== null || !/^\d+$/.test(previous)) value = (value ?? 1) * scale;
      if (value !== null) words += 1;
      afterTens = false;
    } else if (unit >= 0 || ten >= 0) {
      const added = unit >= 0 ? unit : (ten + 2) * 10;
      const joins = value !== null && ((afterTens && unit > 0 && unit < 10) || (!afterTens && value >= 100 && value % 100 === 0));
      if (!joins) flush();
      value = (value ?? 0) + added;
      words += 1;
      afterTens = ten >= 0;
    } else if (!(norm === "and" && value !== null && value >= 100)) flush();
    previous = norm;
  }
  flush();
  return found;
}

export function numbersIn(text: string): number[] {
  return [...digitNumbers(text), ...spelledNumbers(text)];
}

/** "13" or "About 17%" are number answers; "Built in 1902 by students" is not. */
export function numericAnswer(answer: string): number | null {
  const numbers = digitNumbers(answer);
  return numbers.length === 1 && tokenize(answer).length <= 3 ? numbers[0] : null;
}

/** Hours that mean the afternoon when no a.m. or p.m. is given: hunts and events happen by day. */
const AFTERNOON_HOURS = 7;

/** Minutes after midnight of the first clock time in a line ("10:45 to 11:30 a.m." starts at 645), or null. */
export function clockTime(line: string): number | null {
  const times = [...line.matchAll(CLOCK)].map((m) => ({
    hour: Number(m[1] ?? m[4]) % 12,
    raw: Number(m[1] ?? m[4]),
    minute: Number(m[2] ?? m[5] ?? 0),
    half: m[3]?.toLowerCase() ?? null,
  }));
  const [first, second] = times;
  if (!first) return null;
  if (first.raw > 12) return first.raw * 60 + first.minute;
  let half = first.half;
  if (!half && second?.half) {
    const crossesNoon = first.hour > second.hour;
    half = crossesNoon ? (second.half === "p" ? "a" : "p") : second.half;
  }
  const afternoon = half ? half === "p" : first.raw === 12 || first.raw < AFTERNOON_HOURS;
  return (first.hour + (afternoon ? 12 : 0)) * 60 + first.minute;
}
