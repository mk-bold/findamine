import { containsPhrase, contentStems, sentences, tokenize } from "@/lib/hunts/quality/text";
import { STOCK_PHRASES } from "@/lib/hunts/quality/word-lists";
import { REPEATED_WORDS, SENTENCE_BUCKETS, SIMILES_PER_PIECE } from "./limits";
import type { Note } from "./types";

/**
 * Habits that make writing sound like an AI wrote it. Matching words can only
 * show that a line is worn out, never that it is good, so these are all
 * "should" notes.
 */

interface Habit {
  id: string;
  pattern: RegExp;
  fix: string;
}

const THING = String.raw`[\w'-]+(?: [\w'-]+){0,3}`;

const HABITS: readonly Habit[] = [
  {
    id: "not-x-but-y",
    pattern: /\b(?:not|isn't|wasn't|aren't|doesn't|more than) (?:just|only|merely|simply)\b|\b(?:it|this|that|he|she|they)(?:'s| is| was| are| were)(?: not|n't) (?:a|an|the|about)\b[^.!?;]{1,60}[.;,] ?(?:it|this|that|he|she|they)(?:'s|'re| is| was| are| were)\b/i,
    fix: "Say what it is and drop what it isn't.",
  },
  {
    id: "whispers",
    pattern: /\b(?:whisper|echo|ghost|secret|memor(?:y|ie)|shadow|stor(?:y|ie))e?s? (?:of|from) (?:the|a|its|long|days|years|time|yester)\w*|\b(?:walls|stones?|halls?|bricks?|building|statue|bronze|place)\b(?: \w+)? (?:whispers?|remembers?|knows?|holds? (?:(?:its|their|a) )?(?:breath|secrets?)|has (?:a )?(?:stor(?:y|ies)|secrets?)|keeps? (?:its|a) secrets?)/i,
    fix: "Buildings don't whisper or remember. Say what a person did here.",
  },
  {
    id: "standing-watch",
    pattern: /\b(?:stands?|standing|stood|sits?|sitting|waits?|waiting)(?: \w+)? (?:guard|watch|sentinel|proud(?:ly)?|tall|silent(?:ly)?|patient(?:ly)?|quietly|testament)\b|\bsilent (?:witness|sentinel|guardian)\b|\b(?:frozen|lost|suspended) in time\b|\btime (?:stands|stood) still\b/i,
    fix: "Cut the pose. Say what someone would notice.",
  },
  {
    id: "neat-ending",
    pattern: /\b(?:sometimes|maybe|perhaps),? (?:that's|the (?:best|real|greatest|truest|only|smallest|quietest)|it's (?:the|not|enough)|all (?:you|it)|what (?:you|we|matters))\b|\bthe real (?:treasure|prize|story|mystery|question|secret|point|answer|magic)\b|\b(?:all along|makes all the difference|says it all|that's the (?:whole )?point|worth remembering|some things (?:are|never|just|don't|can't|stay))\b|\bin the end,/i,
    fix: "Stop one sentence earlier. Don't tell the reader what it means.",
  },
  {
    id: "self-answered-question",
    pattern: /\b(?:the|and the|but the|my) (?:\w+ )?(?:part|thing|catch|twist|kicker|problem|result|truth|reason|point)\? /i,
    fix: "Don't ask a question and answer it. Just say it.",
  },
  {
    id: "quiz-host",
    pattern: /\b(?:ever wondered|can you (?:find|spot|guess|figure)|have you ever|did you know|picture this|imagine (?:a|the|this|that|if|standing)|your (?:mission|quest|journey|adventure|task) (?:is|begins|starts|awaits|continues)|the (?:journey|adventure) (?:begins|continues))\b/i,
    fix: "That is a tour guide talking. Let the narrator say it their own way.",
  },
  {
    id: "vague-drama",
    pattern: /\bsomething (?:\w+ )?(?:shifted|changed|stirred|clicked|deeper|bigger|profound|magical|unexpected|extraordinary)\b|\b(?:hangs?|hung|lingers?|thick) in the air\b|\ba (?:mix|blend|dance|tapestry|symphony) of\b|\bwhere \w+ meets? \w+\b|\bholds? the key\b|\bsend(?:s|ing)? shivers\b/i,
    fix: "Say exactly what happened, to whom.",
  },
  { id: "dash", pattern: /—|–| -{1,2} /, fix: "Take out the dash. Use a full stop or a comma." },
];

/** Names that turn up in machine-written stories far more than in life. */
const WORN_NAMES =
  /\b(?:Elara|Lyra|Aria|Thorne|Blackwood|Whitmore|Whitaker|Ashford|Ashworth|Hawthorne|Pemberton|Finch|Thistlewood|Barnaby|Thaddeus|Silas|Elias|Percival|Cornelius|Bartholomew|Beatrice|Penelope|Eleanor|Evelyn|Mabel|Agnes|Edith|Chen|Marcus|Vance|Voss)\b/;

/** "a scarf, a map and a grudge", and also "No bells. No crowds. No fuss." */
const LIST_OF_THREE = new RegExp(String.raw`\b(${THING}), (${THING}),? (?:and|or) (${THING})`, "gi");

/** Signs of a clause and not an item: "he says", "with my phone", "is proud of it". */
const CLAUSE =
  /\b(?:i|you|he|she|it|they|we|who|which|where|when|if|so|but|then|is|was|are|were|am|be|has|had|have|do|does|did|can|can't|cannot|could|should|would|will|not|says?|said|with|from|to|for|because|since)\b|'(?:s|m|re|ll|d|ve)\b(?= )/i;
const wordsOf = (text: string) => text.split(" ");

function isList(first: string, second: string, third: string): boolean {
  // Only the words next to the commas: an item at the start may have its whole sentence in front.
  return ![wordsOf(first).slice(-2).join(" "), second, wordsOf(third).slice(0, 2).join(" ")].some((item) => CLAUSE.test(item));
}

function listOfThree(text: string, supplied: string): string | null {
  const known = new Set(contentStems(supplied));
  // "In one or two sentences" has the shape of a list and isn't one.
  const list = [...text.replace(/\b(?:one|two|three) or (?=two|three|four)/gi, "").matchAll(LIST_OF_THREE)].find((m) => isList(m[1], m[2], m[3]) && !contentStems(m[0]).every((s) => known.has(s)));
  if (list) return list[0];
  const parts = sentences(text);
  const firsts = parts.map((s) => tokenize(s)[0]?.norm);
  const short = parts.map((s) => tokenize(s).length <= 4);
  const at = parts.findIndex((_, i) => i + 2 < parts.length && [0, 1, 2].every((k) => short[i + k] && firsts[i + k] === firsts[i]));
  return at < 0 ? null : parts.slice(at, at + 3).join(" ");
}

const SIMILE = /\b(?:as if|as though|like an? \w+)\b/gi;

const note = (rule: string, text: string): Note => ({ level: "should", rule, text });

/** `supplied` is what the writer was given: a list of three real things is a fact, not a habit. */
export function findHabits(text: string, supplied = ""): Note[] {
  const plain = text.replace(/[’‘]/g, "'");
  const three = listOfThree(plain, supplied);
  const similes = [...plain.matchAll(SIMILE)];
  const worn = plain.match(WORN_NAMES);
  return [
    ...HABITS.flatMap(({ id, pattern, fix }) => {
      const match = plain.match(pattern);
      return match ? [note(id, `"${match[0].trim()}": ${fix}`)] : [];
    }),
    ...STOCK_PHRASES.filter((p) => containsPhrase(plain, p)).map((p) => note("stock-phrase", `"${p}" is a stock phrase. Replace it with something only this narrator would say.`)),
    ...(three ? [note("three-things", `"${three}": a group of three. Keep the best one or two.`)] : []),
    ...(similes.length > SIMILES_PER_PIECE ? [note("similes", `${similes.length} comparisons ("${similes.map((m) => m[0]).join('", "')}"). Keep one at most.`)] : []),
    ...(worn && !supplied.includes(worn[0]) ? [note("worn-name", `"${worn[0]}" is a name AI stories overuse. Pick a more ordinary one.`)] : []),
  ];
}

// ── Across stops ─────────────────────────────────────────────

const runsOf = (text: string, length: number): string[] => {
  const words = tokenize(text).map((t) => t.norm);
  return words.slice(0, Math.max(0, words.length - length + 1)).map((_, i) => words.slice(i, i + length).join(" "));
};

/** The first run of `length` words that `text` shares with `other`, or null. */
export function sharedRun(text: string, other: string, length: number): string | null {
  const theirs = new Set(runsOf(other, length));
  return runsOf(text, length).find((r) => theirs.has(r)) ?? null;
}

function shapeOf(clue: string): string {
  return sentences(clue)
    .map((s) => {
      const words = tokenize(s).length;
      const size = words <= SENTENCE_BUCKETS.short ? "s" : words <= SENTENCE_BUCKETS.medium ? "m" : "l";
      return s.endsWith("?") ? `${size}?` : size;
    })
    .join(" ");
}

const opening = (text: string, words: number) => tokenize(text).slice(0, words).map((t) => t.norm).join(" ");

/** One word is enough here ("Sorry, ..." twice is a tic), unless it is one that starts half of all speech. */
const PLAIN_OPENINGS = new Set(["i", "im", "ive", "the", "a", "my", "so", "you", "look", "take", "find", "go", "write", "it", "its", "stand"]);

export function findSameOpening(question: string, earlier: readonly string[]): Note[] {
  const first = opening(question, 1);
  const twin = earlier.find((e) => opening(e, PLAIN_OPENINGS.has(first) ? 3 : 1) === opening(question, PLAIN_OPENINGS.has(first) ? 3 : 1));
  return twin ? [note("same-opening", `Open the question differently: "${first}" already starts another part of the hunt.`)] : [];
}

/** Compares a clue with the ones before it: openings and the rhythm of the sentences. */
export function findSameness(clue: string, earlier: readonly string[]): Note[] {
  const twin = earlier.find((e) => opening(e, 2) === opening(clue, 2));
  const sameFirst = earlier.filter((e) => opening(e, 1) === opening(clue, 1)).length;
  const shape = shapeOf(clue);
  const sameShape = shape.includes(" ") && earlier.length > 0 && shapeOf(earlier[earlier.length - 1]) === shape;
  return [
    ...(twin || sameFirst >= 2 ? [note("same-opening", `Open differently: an earlier clue already starts with "${opening(clue, twin ? 2 : 1)}".`)] : []),
    ...(sameShape ? [note("same-shape", "This has the same run of long and short sentences as the clue before. Join two, or split one.")] : []),
  ];
}

/** Whole phrases used at another stop. Names and facts are given to every piece, so they don't count. */
export function findRepeats(text: string, others: readonly string[], supplied: string): Note[] {
  const known = new Set(runsOf(supplied, REPEATED_WORDS));
  const mine = runsOf(text, REPEATED_WORDS).filter((r) => !known.has(r));
  const theirs = new Set(others.flatMap((o) => runsOf(o, REPEATED_WORDS)));
  const hit = mine.find((r) => theirs.has(r));
  return hit ? [note("repeated-phrase", `"${hit}" was already used at another stop. Say it another way.`)] : [];
}
