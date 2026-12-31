import { containsPhrase, contentStems, fade, properNouns, stem, tokenize } from "./text";
import {
  CALLBACK_TERMS,
  CONCRETE_PER_CLUE,
  PERSONALITY_WEIGHTS,
  SAME_OPENING_SHARE,
  STOCK_PHRASE_PENALTY,
  STORY_STOP_SHARE,
} from "./thresholds";
import type { Finding, HuntDraft, ScoredRule, StopDraft } from "./types";
import { GENERIC_PLACE_WORDS, HUNT_WORDS, SENSORY_WORDS, STOCK_PHRASES } from "./word-lists";

/**
 * Text signs that go with personality. They can show that a hunt is generic;
 * they cannot show that it is good. judge.ts lists what still needs a reader.
 */

type RuleId = keyof typeof PERSONALITY_WEIGHTS;

function rule(id: RuleId, score: number | null, measured: ScoredRule["measured"], findings: Array<Omit<Finding, "rule" | "severity">> = []): ScoredRule {
  return {
    rule: id,
    score,
    weight: PERSONALITY_WEIGHTS[id],
    measured,
    findings: findings.map((f) => ({ rule: id, severity: "score", ...f })),
  };
}

function writtenText(stop: StopDraft): string {
  const { challenge, primer } = stop;
  return [stop.clue, ...stop.hints, primer?.title, primer?.text, ...(primer?.items ?? []), challenge.title, challenge.question, ...challenge.items]
    .filter(Boolean)
    .join("\n");
}

function stockPhrases(hunt: HuntDraft): ScoredRule {
  const places: Array<[number | null, string]> = [
    [null, [hunt.title, hunt.description, hunt.theme, hunt.narrative].join("\n")],
    ...hunt.stops.map((stop, i): [number, string] => [i, writtenText(stop)]),
  ];
  const hits = places.flatMap(([stopIndex, text]) =>
    STOCK_PHRASES.filter((phrase) => containsPhrase(text, phrase)).map((phrase) => ({ stopIndex, phrase }))
  );
  return rule(
    "stock-phrases",
    Math.max(0, 1 - hits.length * STOCK_PHRASE_PENALTY),
    hits.length,
    hits.map(({ stopIndex, phrase }) => ({
      stopIndex,
      measured: phrase,
      fix: `Replace the stock phrase "${phrase}" with something only true of this place or story.`,
    }))
  );
}

function clueOpenings(hunt: HuntDraft): ScoredRule {
  const openings = hunt.stops.map((s) => tokenize(s.clue)[0]?.norm).filter((w): w is string => !!w);
  if (openings.length < 3) return rule("clue-openings", null, null);
  const uses = (word: string) => openings.filter((w) => w === word).length;
  const top = openings.reduce((best, w) => (uses(w) > uses(best) ? w : best));
  const score = fade(uses(top) / openings.length, SAME_OPENING_SHARE.good, SAME_OPENING_SHARE.bad);
  const measured = `"${top}" opens ${uses(top)} of ${openings.length}`;
  return rule("clue-openings", score, measured, score < 1
    ? [{ stopIndex: null, measured, fix: `Start some clues differently; ${uses(top)} of ${openings.length} begin with "${top}".` }]
    : []);
}

function concreteWords(text: string): number {
  const names = new Set(properNouns(text).map((t) => t.start + t.raw));
  const others = tokenize(text).filter((t) => /^\d/.test(t.norm) || SENSORY_WORDS.has(t.norm));
  return names.size + others.length;
}

function concreteDetail(hunt: HuntDraft): ScoredRule {
  const clues = hunt.stops.map((s) => s.clue).filter(Boolean);
  if (clues.length === 0) return rule("concrete-detail", null, null);
  const thin = hunt.stops.flatMap((stop, stopIndex) => {
    const n = concreteWords(stop.clue);
    return stop.clue && n < CONCRETE_PER_CLUE ? [{ stopIndex, measured: n }] : [];
  });
  const passed = clues.length - thin.length;
  return rule("concrete-detail", passed / clues.length, `${passed} of ${clues.length} clues`, thin.map((t) => ({
    ...t,
    fix: "Add one odd detail a player could check at this place: a number, colour, material, sound or name.",
  })));
}

/** Words that belong to this hunt's story: not place words, not hunt boilerplate. */
function storyStems(text: string, exclude: ReadonlySet<string>): Set<string> {
  const generic = new Set([...HUNT_WORDS, ...GENERIC_PLACE_WORDS].map(stem));
  return new Set(contentStems(text).filter((s) => s.length >= 4 && !/\d/.test(s) && !generic.has(s) && !exclude.has(s)));
}

function placeStems(hunt: HuntDraft): Set<string> {
  return new Set(contentStems([hunt.region, ...hunt.stops.map((s) => s.place)].join(" ")));
}

function storyThread(hunt: HuntDraft): ScoredRule {
  const terms = storyStems([hunt.title, hunt.theme, hunt.narrative].join(" "), placeStems(hunt));
  if (hunt.stops.length < 2) return rule("story-thread", null, null);
  if (terms.size === 0) {
    return rule("story-thread", 0, "no story terms", [
      { stopIndex: null, measured: 0, fix: "Write a story with a named character or an object that is at stake, then mention it at the stops." },
    ]);
  }
  const absent = hunt.stops.flatMap((stop, i) => (contentStems(writtenText(stop)).some((s) => terms.has(s)) ? [] : [i]));
  const present = hunt.stops.length - absent.length;
  const score = Math.min(1, present / hunt.stops.length / STORY_STOP_SHARE);
  return rule("story-thread", score, `${present} of ${hunt.stops.length} stops`, score < 1
    ? absent.map((stopIndex) => ({ stopIndex, measured: 0, fix: "Bring the story into this stop: mention its character, object or problem in the clue or challenge." }))
    : []);
}

const CALLBACK_PHRASES =
  /\b(?:you (?:saw|met|found|read|learned|collected|counted|heard)|(?:first|earlier|last|previous) stops?|along the way|from the hunt|remember)\b/i;

function finalCallback(hunt: HuntDraft): ScoredRule {
  if (hunt.stops.length < 3 || hunt.shuffled) return rule("final-callback", null, null);
  const last = hunt.stops[hunt.stops.length - 1];
  const lastIndex = hunt.stops.length - 1;
  // Only what the player meets at every hunt's end: the clue and the challenge, not the primer.
  const ending = [last.clue, last.challenge.title, last.challenge.question, ...last.challenge.items, ...last.challenge.hints].join("\n");
  const earlier = storyStems(hunt.stops.slice(0, -1).map(writtenText).join("\n"), new Set(contentStems(last.place)));
  const shared = contentStems(ending).filter((s) => earlier.has(s));
  const terms = shared.length + (CALLBACK_PHRASES.test(ending) ? 1 : 0);
  const score = Math.min(1, terms / CALLBACK_TERMS);
  return rule("final-callback", score, terms, score < 1
    ? [{ stopIndex: lastIndex, measured: terms, fix: "Make the last stop use something from earlier stops: a name, an object or a number the player collected." }]
    : []);
}

const GENERIC_TITLE =
  /\bscavenger hunt\b|\b(?:adventure|quest|challenge|tour|walk|exploration)s?$|^(?:explore|exploring|discover|discovering|welcome to|a (?:walk|journey|tour|stroll))\b/i;

function genericTitle(hunt: HuntDraft): ScoredRule {
  if (!hunt.title) return rule("generic-title", null, null);
  const ownWords = storyStems(hunt.title, placeStems(hunt));
  const generic = GENERIC_TITLE.test(hunt.title) || ownWords.size === 0;
  return rule("generic-title", generic ? 0 : 1, hunt.title, generic
    ? [{ stopIndex: null, measured: hunt.title, fix: "Retitle the hunt after its character, object or mystery instead of the place or the activity." }]
    : []);
}

export function scorePersonality(hunt: HuntDraft): ScoredRule[] {
  return [stockPhrases(hunt), clueOpenings(hunt), concreteDetail(hunt), storyThread(hunt), finalCallback(hunt), genericTitle(hunt)];
}
