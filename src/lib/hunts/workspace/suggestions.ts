import type { Finding, QualityReport, RuleScore, Score } from "@/lib/hunts/quality";
import { containsPhrase, tokenize } from "@/lib/hunts/quality/text";
import { UNTITLED } from "./defaults";
import type { Check, CheckField } from "./checks";
import { METERS_PER_MILE } from "./route-stats";
import type { Draft, Stop } from "./types";

/**
 * The checker's two scores in plain words, with the few changes that would
 * help most. Advice only: nothing here is counted in the to-fix list or looked
 * at when a hunt is submitted.
 */

export type QualityLevel = "waiting" | "good" | "fair" | "poor";
export type QualityKind = "playability" | "personality";

export interface Suggestion {
  key: string;
  kind: QualityKind;
  stopId: string | null;
  field: CheckField | null;
  text: string;
}

export interface Quality {
  playability: { level: QualityLevel };
  personality: { level: QualityLevel };
  suggestions: Suggestion[];
}

export const MAX_SUGGESTIONS = 3;
/** Below this many stops (or written clues) the scores say more about what is missing than about the hunt. */
const MIN_STOPS = 2;
const GOOD_FROM = 80;
const FAIR_FROM = 55;

type Aimed = Pick<Suggestion, "stopId" | "field" | "text">;

const miles = (meters: Finding["measured"]) => `${(Number(meters) / METERS_PER_MILE).toFixed(1)} miles`;
const at = (stop: Stop | undefined, field: CheckField | null, text: string): Aimed | null => (stop ? { stopId: stop.id, field, text } : null);
const hunt = (field: CheckField, text: string): Aimed => ({ stopId: null, field, text });

/** The box a stock phrase was typed into. */
function phraseField(stop: Stop, phrase: string): CheckField {
  const has = (text: string) => containsPhrase(text, phrase);
  if (has(stop.clue.clue)) return "clue";
  const hint = stop.clue.hints.findIndex(has);
  if (hint >= 0) return `hint-${Math.min(hint, 2) + 1}` as CheckField;
  return has(stop.primer.title) || has(stop.primer.text) ? "primer" : "question";
}

function stockPhrase({ measured }: Finding, draft: Draft, stop: Stop | undefined): Aimed | null {
  const phrase = String(measured);
  const text = `"${phrase}" is in a lot of hunts. Say something only true of this place.`;
  if (stop) return at(stop, phraseField(stop, phrase), text);
  return hunt(containsPhrase(draft.hunt.title, phrase) ? "title" : "description", text);
}

function sameOpening({ measured }: Finding, { stops }: Draft): Aimed | null {
  const word = /^"(.+?)" opens/.exec(String(measured))?.[1];
  const alike = stops.filter((s) => tokenize(s.clue.clue)[0]?.norm === word);
  return at(alike[1], "clue", `${alike.length} clues start with "${word}". Open this one another way.`);
}

/** The second stop with a kind of challenge already used. */
function repeatedKind({ stops }: Draft): Aimed | null {
  const again = stops.find((s, i) => stops.findIndex((other) => other.challenge.type === s.challenge.type) < i);
  return at(again, "kind", "Try another kind of challenge here. This one is used at an earlier stop.");
}

/** The checker lists the stops that could be answered from anywhere, counted from one. */
function couldBeAnywhere({ fix }: Finding, { stops }: Draft): Aimed | null {
  const first = /\((\d+)[\d, ]*\)/.exec(fix)?.[1];
  return at(stops[Number(first) - 1], "question", "This could be answered from home. Ask for something players can only see, count or read there.");
}

function clueLength({ measured, fix }: Finding, stop: Stop | undefined): Aimed | null {
  return at(stop, "clue", fix.startsWith("Cut") ? `This clue is ${measured} words. Cut it down; people read it outdoors.` : "This clue is very short. Add one detail from the spot.");
}

/** Where each finding points and what it says. Rules this builder has no box for (challenge hints) are left out. */
function aim(finding: Finding, draft: Draft): Aimed | null {
  const { rule, stopIndex, measured } = finding;
  const stop = stopIndex === null ? undefined : draft.stops[stopIndex];
  switch (rule) {
    case "stop-count":
      return at(draft.stops.at(-1), null, Number(measured) < 4 ? "Most good hunts have 4 to 8 stops. Add a few more." : `${measured} stops is a long outing. Most good hunts have 4 to 8.`);
    case "walk-distance":
      return at(draft.stops.at(-1), "place", `The whole walk is about ${miles(measured)}. Bring some stops closer together.`);
    case "longest-leg":
      return at(stop, "place", `It's about ${miles(measured)} to get here from the stop before. Move it closer, or add a stop between.`);
    case "duration-honest": {
      const real = /^computed (\d+)/.exec(String(measured))?.[1];
      return hunt("minutes", `This looks like about ${real} minutes. ${draft.hunt.minutes ? `Settings says ${draft.hunt.minutes}.` : "Add that in Settings."}`);
    }
    case "backtracking":
      return at(draft.stops[1], null, "The route doubles back on itself. Reorder the middle stops.");
    case "challenge-variety":
      return repeatedKind(draft);
    case "on-site-share":
      return couldBeAnywhere(finding, draft);
    case "hint-ladder":
      return at(stop, "hint-3", "Make the last hint the clearest one. Name the place or say exactly where it is.");
    case "reading-level":
      return at(stop, "clue", "This stop is hard to read on the move. Use shorter sentences and plainer words.");
    case "clue-length":
      return clueLength(finding, stop);
    case "stock-phrases":
      return stockPhrase(finding, draft, stop);
    case "clue-openings":
      return sameOpening(finding, draft);
    case "story-thread":
      return stop
        ? at(stop, "clue", "The story goes missing here. Bring in its character, object or problem.")
        : hunt("title", "Put a character or an object in the title, then mention it at the stops.");
    case "final-callback":
      return at(stop, "clue", "End by using something from earlier stops: a name, an object or a number players collected.");
    case "generic-title":
      return hunt("title", "Name the hunt after its character, object or mystery, not the place.");
    default:
      return null;
  }
}

const loss = ({ score, weight }: RuleScore): number => (1 - (score ?? 1)) * weight;

function levelOf({ score }: Score, ready: boolean): QualityLevel {
  if (!ready || score === null) return "waiting";
  return score >= GOOD_FROM ? "good" : score >= FAIR_FROM ? "fair" : "poor";
}

/** One suggestion a rule, the rules that cost the most first. */
function suggestionsFor(kind: QualityKind, score: Score, findings: readonly Finding[], draft: Draft, taken: ReadonlySet<string>) {
  return score.rules.flatMap((rule) => {
    const aimed = findings.filter((f) => f.rule === rule.rule && f.severity === "score").map((f) => aim(f, draft));
    const first = aimed.find((a): a is Aimed => a !== null && !taken.has(`${a.stopId}:${a.field}`));
    return first ? [{ key: rule.rule, kind, ...first, loss: loss(rule) }] : [];
  });
}

const NAME_IT: Suggestion = {
  key: "untitled", kind: "personality", stopId: null, field: "title",
  text: "Name the hunt after its character, object or mystery. Then the stops can build on it.",
};

export function describeQuality(report: QualityReport, draft: Draft, checks: readonly Check[]): Quality {
  const { playability, personality, findings } = report;
  const canPlay = draft.stops.length >= MIN_STOPS;
  const canRead = draft.stops.filter((s) => s.clue.clue.trim()).length >= MIN_STOPS;
  const taken = new Set(checks.filter((c) => !c.note).map((c) => `${c.stopId}:${c.field}`));
  const untitled = draft.hunt.title.trim() === UNTITLED;
  // The story rules look for the title's words, and "untitled" isn't a story.
  const voice = suggestionsFor("personality", personality, findings, draft, taken).filter((s) => !untitled || s.key === "stock-phrases" || s.key === "clue-openings");
  const ranked = [
    ...(canPlay ? suggestionsFor("playability", playability, findings, draft, taken) : []),
    ...(canRead ? voice : []),
  ].sort((a, b) => b.loss - a.loss);
  const suggestions = ranked.map(({ key, kind, stopId, field, text }): Suggestion => ({ key, kind, stopId, field, text }));
  return {
    playability: { level: levelOf(playability, canPlay) },
    personality: { level: levelOf(personality, canRead) },
    suggestions: [...(untitled && canRead ? [NAME_IT] : []), ...suggestions].slice(0, MAX_SUGGESTIONS),
  };
}
