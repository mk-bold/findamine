import { containsPhrase, isCapitalized, stem, tokenize, type Token } from "./text";
import { GENERIC_PLACE_WORDS, STOPWORDS, STREET_TYPES } from "./word-lists";

/**
 * Decides whether a piece of text names a place. "Maeser" and "HBLL" name one;
 * "the library" does not, and neither does a street that shares the name
 * ("on Hamblin Drive") or a word already in the hunt's own title.
 */

interface Variant {
  /** Normalized words, without a leading "the". */
  words: string[];
  /** Words that only this place would have. */
  distinctive: ReadonlySet<string>;
}

export interface PlaceMatcher {
  /** The words in `text` that name the place, or null. */
  find(text: string): string | null;
}

/** Longest run of words to treat as one street name ("Red Hills Parkway"). */
const MAX_STREET_WORDS = 3;

const ARTICLES = new Set(["the", "a", "an"]);

function withoutArticle(words: string[]): string[] {
  return ARTICLES.has(words[0]) ? words.slice(1) : words;
}

function toVariant(name: string, context: ReadonlySet<string>): Variant {
  const words = withoutArticle(tokenize(name).map((t) => t.norm));
  const distinctive = words.filter(
    (w) => w.length > 1 && !/^\d+$/.test(w) && !STOPWORDS.has(w) && !GENERIC_PLACE_WORDS.has(w) && !context.has(w)
  );
  return { words, distinctive: new Set(distinctive.map(stem)) };
}

/** "Santa Clara River at Gates Lane" -> "Santa Clara River": what follows only says where it is. */
function withoutQualifier(name: string): string {
  const core = name
    .replace(/^.*\bview of\s+/i, "")
    .split(/,|\s+(?:at|near|beside)\s+/i)[0]
    .replace(/\s+(?:entrance|grounds|lobby)$/i, "")
    .trim();
  return tokenize(core).length >= 2 ? core : name;
}

function placeVariants(place: string, aliases: readonly string[], context: ReadonlySet<string>): Variant[] {
  const bracketed = [...place.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]);
  const main = place.replace(/\([^)]*\)/g, " ").replace(/["“”]/g, "");
  const parts = main.split(/\s+and the\s+/i).map(withoutQualifier);
  return [...parts, ...bracketed, ...aliases].map((name) => toVariant(name, context)).filter((v) => v.words.length > 0);
}

/** Drops street names, so an address is not mistaken for the place. */
function withoutStreets(text: string, tokens: Token[]): Token[] {
  const dropped = new Set<number>();
  tokens.forEach((token, i) => {
    if (!STREET_TYPES.has(token.norm) || !isCapitalized(token.raw)) return;
    let first = i;
    while (first > 0 && i - first < MAX_STREET_WORDS) {
      const before = tokens[first - 1];
      const gap = text.slice(before.end, tokens[first].start);
      const joined = /^\s+$/.test(gap) || (/^\.\s*$/.test(gap) && before.raw.length <= 2);
      if (!joined || !(isCapitalized(before.raw) || /^\d/.test(before.raw))) break;
      first -= 1;
    }
    if (first === i) return;
    for (let k = first; k <= i; k++) dropped.add(k);
  });
  return tokens.filter((_, i) => !dropped.has(i));
}

function findRun(tokens: Token[], words: readonly string[], capitalsOnly: boolean): string | null {
  if (words.length < 2) return null;
  for (let i = 0; i + words.length <= tokens.length; i++) {
    const run = tokens.slice(i, i + words.length);
    const same = run.every((t, k) => t.norm === words[k]);
    if (same && (!capitalsOnly || run.every((t) => isCapitalized(t.raw) || STOPWORDS.has(t.norm)))) {
      return run.map((t) => t.raw).join(" ");
    }
  }
  return null;
}

/** "HBLL" for Harold B. Lee Library, "ASB" for Abraham O. Smoot Administration Building. */
function isInitialsOf(raw: string, words: readonly string[]): boolean {
  if (!/^[A-Z]{3,6}$/.test(raw) || GENERIC_PLACE_WORDS.has(raw.toLowerCase()) || words.length < 3) return false;
  const initials = words.map((w) => w[0]).join("");
  const letters = raw.toLowerCase();
  if (letters[0] !== initials[0] || letters[letters.length - 1] !== initials[initials.length - 1]) return false;
  let at = 0;
  for (const ch of initials) if (ch === letters[at]) at += 1;
  return at === letters.length;
}

function findDistinctive(tokens: Token[], distinctive: ReadonlySet<string>): string | null {
  const hits = tokens.filter((t) => distinctive.has(stem(t.norm)));
  const named = hits.find((t) => isCapitalized(t.raw));
  if (named) return named.raw;
  // Two lowercase words of a name ("the petrified dunes") give it away; one alone is ordinary English.
  const different = new Set(hits.map((t) => stem(t.norm)));
  return different.size >= 2 ? [...new Set(hits.map((t) => t.raw))].join(" ") : null;
}

/**
 * `huntTitle` and `region` are known to the player from the start, so their
 * words alone give nothing away.
 */
export function placeMatcher(
  place: string,
  aliases: readonly string[],
  known: { huntTitle: string; region: string }
): PlaceMatcher {
  const context = new Set(tokenize(`${known.huntTitle} ${known.region}`).map((t) => t.norm));
  const variants = placeVariants(place, aliases, context).filter(
    (v) => v.words.length < 2 || !containsPhrase(known.huntTitle, v.words.join(" "))
  );
  // A one-word alias was listed on purpose, so it always counts.
  const oneWordAliases = new Set(aliases.map((a) => tokenize(a)).filter((t) => t.length === 1).map((t) => t[0].norm));

  return {
    find(text) {
      const tokens = withoutStreets(text, tokenize(text));
      const alias = tokens.find((t) => oneWordAliases.has(t.norm));
      if (alias) return alias.raw;
      for (const { words, distinctive } of variants) {
        const local = words.filter((w) => !context.has(w));
        const hit =
          findRun(tokens, words, false) ??
          findRun(tokens, local, true) ??
          findDistinctive(tokens, distinctive) ??
          tokens.find((t) => isInitialsOf(t.raw, words))?.raw;
        if (hit) return hit;
      }
      return null;
    },
  };
}
