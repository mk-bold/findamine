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
  /** Whether the name says what kind of place it is ("Tower"). */
  hasKind: boolean;
}

export interface PlaceMention {
  matched: string;
  /** False when a name word only opens a sentence, where its capital says nothing ("Sunset turns the wall pink"). */
  certain: boolean;
}

export interface FindOptions {
  /** Let the text say who the place is named for ("Jane Example"), but still not name the place ("the Example Tower"). */
  allowNamesake?: boolean;
}

export interface PlaceMatcher {
  /** The words in `text` that name the place, or null. */
  find(text: string, options?: FindOptions): PlaceMention | null;
}

/** Longest run of words to treat as one street name ("Red Hills Parkway"). */
const MAX_STREET_WORDS = 3;

/** Utah's grid: "on Ninth East", "at 900 North". */
const DIRECTIONS = new Set(["north", "south", "east", "west"]);
const GRID_NUMBER =
  /^(?:\d+(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)$/;

const ARTICLES = new Set(["the", "a", "an"]);

function withoutArticle(words: string[]): string[] {
  return ARTICLES.has(words[0]) ? words.slice(1) : words;
}

function toVariant(name: string, context: ReadonlySet<string>): Variant {
  const words = withoutArticle(tokenize(name).map((t) => t.norm));
  const distinctive = words.filter(
    (w) => w.length > 1 && !/^\d+$/.test(w) && !STOPWORDS.has(w) && !GENERIC_PLACE_WORDS.has(w) && !context.has(w)
  );
  return { words, distinctive: new Set(distinctive.map(stem)), hasKind: words.some(isKindOfPlace) };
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
    const previous = tokens[i - 1];
    if (previous && DIRECTIONS.has(token.norm) && GRID_NUMBER.test(previous.norm)) {
      dropped.add(i - 1).add(i);
      return;
    }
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

function opensSentence(text: string, token: Token): boolean {
  return /(?:^|[.!?:]["'’”)]*\s+)["'‘“(]*$/.test(text.slice(0, token.start));
}

function findDistinctive(text: string, tokens: Token[], distinctive: ReadonlySet<string>): PlaceMention | null {
  const hits = tokens.filter((t) => distinctive.has(stem(t.norm)));
  const isName = (t: Token) => isCapitalized(t.raw) && (!opensSentence(text, t) || /['’]s$/.test(t.raw));
  const named = hits.find(isName);
  if (named) return { matched: named.raw, certain: true };
  // Two lowercase words of a name ("the petrified dunes") give it away; one alone is ordinary English.
  const different = new Set(hits.map((t) => stem(t.norm)));
  if (different.size >= 2) return { matched: [...new Set(hits.map((t) => t.raw))].join(" "), certain: true };
  const opening = hits.find((t) => isCapitalized(t.raw));
  return opening ? { matched: opening.raw, certain: false } : null;
}

/** "Jane Example" is a person, "at Example" is a place: these come before places. */
const LOCATIVES = new Set([
  "at", "in", "inside", "into", "near", "outside", "behind", "beside", "around", "past", "toward", "towards", "to", "find", "visit", "enter",
]);
const FAMILY = new Set(["family", "families", "brothers", "sisters", "siblings"]);
const HONORIFICS = new Set([
  "dr", "doctor", "prof", "professor", "president", "mr", "mrs", "ms", "miss", "sir", "governor", "mayor", "elder", "sister", "brother",
  "captain", "general", "colonel", "judge", "senator", "bishop",
]);
const NAMING = /\b(?:named (?:for|after|in hono(?:u)?r of)|namesake|in memory of|honou?r(?:s|ed|ing)?|bears the name)\b/i;

const isKindOfPlace = (word: string) => GENERIC_PLACE_WORDS.has(word) || GENERIC_PLACE_WORDS.has(stem(word));

/** Neighbouring words with nothing but spaces, or the dot of an initial, between them. */
function touches(text: string, a: Token | undefined, b: Token | undefined): boolean {
  if (!a || !b) return false;
  const gap = text.slice(a.end, b.start);
  return /^\s+$/.test(gap) || (/^\.\s*$/.test(gap) && a.raw.length <= 3);
}

/** Groups the place's name words into runs: "Jane Q. Example" is one mention. */
function nameRuns(text: string, tokens: Token[], { words, distinctive }: Variant): Array<[first: number, last: number]> {
  const initials = new Set(words.filter((w) => w.length === 1));
  const inName = (t: Token) => distinctive.has(stem(t.norm)) || (initials.has(t.norm) && isCapitalized(t.raw));
  const runs: Array<[number, number]> = [];
  tokens.forEach((token, i) => {
    if (!inName(token)) return;
    const run = runs[runs.length - 1];
    if (run && run[1] === i - 1 && touches(text, tokens[i - 1], token)) run[1] = i;
    else runs.push([i, i]);
  });
  return runs.filter(([a, b]) => tokens.slice(a, b + 1).some((t) => distinctive.has(stem(t.norm))));
}

/**
 * Tells the person from the place by what stands around the name. A kind of
 * place after it, or a bare "the" before it, makes it the place. Otherwise it is
 * a person if the text gives a sign of one, and a reader's call if it doesn't.
 */
function findUnlessNamesake(text: string, tokens: Token[], variant: Variant): PlaceMention | null {
  let doubtful: PlaceMention | null = null;
  for (const [first, last] of nameRuns(text, tokens, variant)) {
    const before = touches(text, tokens[first - 1], tokens[first]) ? tokens[first - 1].norm : "";
    const after = touches(text, tokens[last], tokens[last + 1]) ? tokens[last + 1] : null;
    const matched = tokens.slice(first, last + 1).map((t) => t.raw).join(" ");
    if (after && FAMILY.has(after.norm)) continue;
    const kindFollows = after && isKindOfPlace(after.norm) && (isCapitalized(after.raw) || variant.words.includes(after.norm));
    if (kindFollows) return { matched: `${matched} ${after.raw}`, certain: true };
    const isPlural = last === first && !variant.words.includes(tokens[last].norm);
    if (before === "the" && !isPlural) return { matched: `the ${matched}`, certain: true };

    const hasInitial = tokens.slice(first, last + 1).some((t) => t.norm.length === 1);
    const looksLikePerson = hasInitial || HONORIFICS.has(before) || NAMING.test(text);
    if (LOCATIVES.has(before) || !looksLikePerson) doubtful ??= { matched, certain: false };
  }
  return doubtful;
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
  const longAliases = aliases.filter((a) => tokenize(a).length > 1);
  const variants = placeVariants(place, longAliases, context).filter(
    (v) => v.words.length < 2 || !containsPhrase(known.huntTitle, v.words.join(" "))
  );
  // A one-word alias was listed on purpose, so it always counts.
  const oneWordAliases = new Set(aliases.map((a) => tokenize(a)).filter((t) => t.length === 1).map((t) => t[0].norm));

  return {
    find(text, { allowNamesake = false } = {}) {
      const all = tokenize(text);
      const tokens = withoutStreets(text, all);
      // A surname listed as an alias is still the person's name, so the namesake check below decides.
      const isPersonName = (t: Token) => allowNamesake && variants.some((v) => v.hasKind && v.distinctive.has(stem(t.norm)));
      const alias = tokens.find((t) => oneWordAliases.has(t.norm) && !isPersonName(t));
      if (alias) return { matched: alias.raw, certain: true };
      let doubtful: PlaceMention | null = null;
      for (const variant of variants) {
        const { words, distinctive } = variant;
        // Only "<name> <kind of place>" separates a namesake from the place; "Sugarloaf" is all name.
        const mayBePerson = allowNamesake && variant.hasKind;
        const stripped = words.filter((w) => !context.has(w));
        const local = mayBePerson && !stripped.some(isKindOfPlace) ? [] : stripped;
        const whole =
          findRun(all, words, false) ?? findRun(tokens, local, true) ?? tokens.find((t) => isInitialsOf(t.raw, words))?.raw;
        if (whole) return { matched: whole, certain: true };
        const part = mayBePerson ? findUnlessNamesake(text, tokens, variant) : findDistinctive(text, tokens, distinctive);
        if (part?.certain) return part;
        doubtful ??= part;
      }
      return doubtful;
    },
  };
}
