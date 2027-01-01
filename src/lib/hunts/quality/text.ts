import { STOPWORDS } from "./word-lists";

/** Small, dependency-free text helpers shared by the rules. */

export interface Token {
  /** As written. */
  raw: string;
  /** Lowercase, accents and possessive removed, "Saint" folded to "st". */
  norm: string;
  start: number;
  end: number;
}

const TOKEN = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;

/** Most words: nothing to fold but the case. The checker runs while someone types, so this is worth the shortcut. */
const PLAIN_WORD = /^[A-Za-z]+$/;

export function normalizeWord(raw: string): string {
  const word = PLAIN_WORD.test(raw) ? raw.toLowerCase() : foldWord(raw);
  return word === "saint" ? "st" : word;
}

function foldWord(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/’/g, "'")
    .toLowerCase()
    .replace(/'s$/, "")
    .replace(/'/g, "");
}

export function tokenize(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((m) => ({
    raw: m[0],
    norm: normalizeWord(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
}

export function wordCount(text: string): number {
  return tokenize(text).length;
}

/** Crude stem: enough to match "piled" with "piling" and "pioneers" with "pioneer". */
export function stem(norm: string): string {
  if (norm.length <= 3 || /\d/.test(norm)) return norm;
  const base = norm
    .replace(/ies$/, "y")
    .replace(/(ss|sh|ch|x)es$/, "$1")
    .replace(/([^s])s$/, "$1");
  if (base.length <= 4) return base;
  const cut = base.replace(/(ing|ed)$/, "");
  const root = cut.length >= 3 ? cut : base;
  return root.length > 3 ? root.replace(/e$/, "") : root;
}

/** Distinct stems of the words that carry meaning. */
export function contentStems(text: string): string[] {
  return [...new Set(tokenize(text).filter((t) => !STOPWORDS.has(t.norm)).map((t) => stem(t.norm)))];
}

/** Share of `needle`'s meaningful words found in `haystack`, 0 to 1. */
export function overlap(needle: string, haystack: string): number {
  const wanted = contentStems(needle);
  if (wanted.length === 0) return 0;
  const have = new Set(contentStems(haystack));
  return wanted.filter((w) => have.has(w)).length / wanted.length;
}

const FLAT_KEPT = 500;
const flatCache = new Map<string, string>();

/** The text's words in one line. Remembered, because each stop's text is searched for dozens of phrases. */
function flat(text: string): string {
  const known = flatCache.get(text);
  if (known !== undefined) return known;
  const words = ` ${tokenize(text).map((t) => t.norm).join(" ")} `;
  if (flatCache.size >= FLAT_KEPT) flatCache.clear();
  flatCache.set(text, words);
  return words;
}

/** Whether `phrase` appears in `text` as whole words, ignoring case and punctuation. */
export function containsPhrase(text: string, phrase: string): boolean {
  const wanted = flat(phrase);
  return wanted.trim() !== "" && flat(text).includes(wanted);
}

export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?]["'’”)]*)\s+(?=["'‘“(]*[\p{Lu}\p{N}])/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isCapitalized(raw: string): boolean {
  return /^\p{Lu}/u.test(raw);
}

/** Capitalized words that are not the first of a sentence: names, mostly. */
export function properNouns(text: string): Token[] {
  return sentences(text).flatMap((s) =>
    tokenize(s)
      .slice(1)
      .filter((t) => isCapitalized(t.raw) && !STOPWORDS.has(t.norm))
  );
}

function syllables(word: string): number {
  if (/\d/.test(word)) return 1;
  // A final "e" ("stone") or "ed" ("carved") is silent, except after l, t or d ("table", "planted").
  const spoken = word.length > 3 ? word.replace(/([^aeiouyl])e$/, "$1").replace(/([^aeiouytd])ed$/, "$1") : word;
  return Math.max(1, (spoken.match(/[aeiouy]+/g) ?? []).length);
}

/** Flesch-Kincaid US grade level, or null when there is too little text to mean anything. */
export function readingGrade(text: string): number | null {
  const words = tokenize(text);
  if (words.length < 20) return null;
  const count = Math.max(1, sentences(text).length);
  const syllableTotal = words.reduce((n, t) => n + syllables(t.norm), 0);
  const grade = 0.39 * (words.length / count) + 11.8 * (syllableTotal / words.length) - 15.59;
  return Math.max(0, Math.round(grade * 10) / 10);
}

/** 1 at or below `good`, 0 at or above `bad`, a straight line between. */
export function fade(value: number, good: number, bad: number): number {
  if (value <= good) return 1;
  if (value >= bad) return 0;
  return (bad - value) / (bad - good);
}
