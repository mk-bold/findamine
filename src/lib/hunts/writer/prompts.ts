import type { PlannedHunt, PlannedStop } from "@/lib/hunts/planner";
import { placeMatcher } from "@/lib/hunts/quality/place-names";
import { answerShape } from "./answers";
import { ideasFor } from "./ideas";
import { ENDING_WORDS, HABIT_EVERY, MAX_TRIES } from "./limits";
import { beatText, fullPassage, passage, stopFacts, walkLine } from "./material";
import { newVersionIs } from "./survey";
import { TASKS } from "./tasks";
import type { Beats, ChallengeAnswer, ClueAnswer, Piece, PieceKind, Premise, Run, Story, Submission, Voice } from "./types";

/**
 * Fills in the prompt files in ./prompts. A prompt holds everything its reader
 * may know and nothing more, and names no other piece or file.
 */

export const PROMPT_FILES = [
  "house-rules", "premises", "pick", "voice", "beats", "frame", "clue", "challenge", "rewrite", "facts", "judge", "compare", "solve", "fix", "retry", "fresh", "answer",
] as const;
export type PromptFile = (typeof PROMPT_FILES)[number];
export type PromptTexts = Record<PromptFile, string>;

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in values)) throw new Error(`The prompt asks for {{${key}}}, which nothing fills in.`);
    return values[key];
  });
}

const bullets = (lines: readonly string[]) => lines.map((l) => `- ${l}`).join("\n");
const numbered = (lines: readonly string[]) => lines.map((l, i) => `${i + 1}. ${l}`).join("\n");

const premiseText = (p: Premise): string =>
  [`Narrator: ${p.narrator}`, `How they talk: ${p.voice}`, `Wants: ${p.wants}`, `At stake: ${p.stakes}`, `Keeps coming up: ${p.running_thing}`].join("\n");
const withEnding = (p: Premise): string => `${premiseText(p)}\nEnding: ${p.ending}`;

/** Told to do something "now and then", a writer who sees one piece does it every time. So code decides when. */
const usesHabit = ({ kind, stop, edit }: Piece): boolean =>
  stop === undefined || stop % HABIT_EVERY === ((kind === "challenge" || edit?.target === "challenge") ? 2 : 1);

/** Each stop is offered its own phrase. Offered all of them, every writer picks the same one. */
function phrasesFor({ stop, kind, edit }: Piece, { would_say: phrases }: Voice): string {
  if (stop === undefined) return `Would say: ${phrases.join("; ")}`;
  const turn = (stop - 1) * 2 + (kind === "challenge" || edit?.target === "challenge" ? 1 : 0);
  return turn < phrases.length ? `A phrase of theirs, if it fits: ${phrases[turn]}` : "Their pet phrases are used up. Don't repeat any.";
}

const voiceText = (v: Voice, piece: Piece): string =>
  [`Sounds like:\n${bullets(v.samples)}`, phrasesFor(piece, v), `Would never say: ${v.would_never_say.join("; ")}`, ...(usesHabit(piece) ? [`Habit: ${v.habit}`] : [])].join("\n");

function sightLine({ sight }: PlannedStop): string {
  return sight ? `A player can ${sight.action} this here: ${sight.text}.${sight.note ? ` (Careful: ${sight.note})` : ""}` : "Nothing in particular is known to be on show.";
}

function stopBrief(stop: PlannedStop): string {
  return [
    `The odd thing: ${stop.oddDetail}`,
    `Facts:\n${bullets(stopFacts(stop))}`,
    sightLine(stop),
    `Players stand: ${stop.standAt}`,
    walkLine(stop),
    ...(stop.avoid.length > 0 ? [`Keep away from: ${stop.avoid.join("; ")}`] : []),
    ...(stop.sensitivity === "respectful" ? ["Handle this one with respect. No jokes about the subject."] : []),
    ...(stop.sensitivity === "quiet_study" ? ["People are studying here. Don't ask for noise."] : []),
  ].join("\n");
}

const stopLines = ({ stops }: PlannedHunt) => stops.map((s) => `${s.number}. ${s.file.place}: ${s.oddDetail} (${s.facts.map((f) => f.text).join(" ")})`).join("\n");

function beatFor(beats: Beats, kind: PieceKind, stop: number, last: number): string {
  const { thing, stop: plantedAt, payoff } = beats.planted;
  const beat = beatText(beats.beats[stop - 1]);
  if (stop === last && (kind === "clue" || kind === "fix")) return `${beat}\nThis is the last stop, but don't tell the ending in the clue. Bring the player here just before it happens.`;
  if (stop === last) return `${beat}\nThis is the end of the story, and nothing comes after your question. So the question first tells the player how it turned out, in two or three short sentences: one thing that happened just now, from which the player can tell whether the narrator got what they wanted. Don't sum up or settle every point. Then it asks for one last thing, in the last sentence. ${ENDING_WORDS} words at most. Bring back "${thing}": ${payoff}`;
  return stop === plantedAt ? `${beat}\nMention "${thing}" here in passing, without pointing at it. The ending needs it.` : beat;
}

/** The slots a challenge needs, in the planner's own words. */
const slots = (stop: PlannedStop) => bullets(stop.write.filter((w) => w.field !== "clue" && w.field !== "hints").map((w) => `${w.field}: ${w.ask}`));
const clueAsk = (stop: PlannedStop) => stop.write.find((w) => w.field === "clue")!.ask;

function answerLine({ answer, facts }: PlannedStop): string {
  const fact = (id: string) => facts.find((f) => f.id === id)?.text ?? "";
  switch (answer.kind) {
    case "open":
      return "Nothing here is marked right or wrong. The player's own answer finishes the stop.";
    case "number":
      return `The right answer is ${answer.value}. It comes from: ${fact(answer.factId)}`;
    case "words":
      return `The right answer comes from: ${fact(answer.factId)}`;
    case "order":
      return `The right order:\n${numbered(answer.events.map((e) => `${e.factId} (${e.year}): ${fact(e.factId)}`))}`;
  }
}

/** The words the quality checker takes for the place's name. A list beats a rule: writers can't guess which part gives it away. */
function givenAway({ file }: PlannedStop, huntTitle: string, region: string): string[] {
  const names = [file.place, ...file.aliases];
  const matcher = placeMatcher(file.place, file.aliases, { huntTitle, region });
  const words = [...new Set(names.flatMap((n) => n.split(/[^\p{L}\p{N}'.]+/u)).filter((w) => w.length > 1))];
  const named = words.filter((w) => matcher.find(`We saw ${w} there.`) !== null || matcher.find(`We saw the ${w.toLowerCase()} there.`, { allowNamesake: true }) !== null);
  return [...names, ...named.filter((w) => !names.includes(w))];
}

/** The clue comes first, and a clue that tells everything leaves nothing to ask. */
function holdBack({ answer, facts }: PlannedStop): string {
  if (answer.kind !== "number" && answer.kind !== "words") return "";
  const fact = facts.find((f) => f.id === answer.factId)?.text ?? "";
  return `At the stop, players will be asked about this: "${fact}" Use it if you like, but keep back its oddest part, so there is something left to ask.`;
}

function clueBlock({ clue, hints }: ClueAnswer): string {
  return `Clue: ${clue}\nHint 1: ${hints[0]}\nHint 2: ${hints[1]}`;
}

function endOfStopBefore(story: Story, stop: number): string {
  const before = story.clues[stop - 2];
  return before ? `The clue before this one, which the player has just finished:\n${before.clue}` : `The player has just read this opening:\n${story.frame?.narrative ?? ""}`;
}

function stopValues(plan: PlannedHunt, story: Story, piece: Piece): Record<string, string> {
  const { stop = 1 } = piece;
  const planned = plan.stops[stop - 1];
  return {
    stop: String(stop),
    hold_back: holdBack(planned),
    stops: String(plan.stops.length),
    place: planned.file.place,
    names: givenAway(planned, story.frame?.title ?? "", plan.region).join(", "),
    brief: stopBrief(planned),
    beat: story.beats ? beatFor(story.beats, piece.edit?.target ?? piece.kind, stop, plan.stops.length) : "",
    before: endOfStopBefore(story, stop),
    clue_ask: clueAsk(planned),
    slots: slots(planned),
    kind: TASKS[planned.file.type].is,
    answer_line: answerLine(planned),
    clue: story.clues[stop - 1] ? clueBlock(story.clues[stop - 1]!) : "",
  };
}

const lineOf = (target: "clue" | "challenge", words: ClueAnswer | ChallengeAnswer): string =>
  target === "clue" ? (words as ClueAnswer).clue : [(words as ChallengeAnswer).primer?.text, (words as ChallengeAnswer).question].filter(Boolean).join("\n");

const currentWords = (story: Story, target: "clue" | "challenge", stop: number) => (target === "clue" ? story.clues : story.challenges)[stop - 1]!;

function solveValues(run: Run, story: Story, { stop = 1, hintsShown = 0 }: Piece): Record<string, string> {
  const clue = story.clues[stop - 1]!;
  const from = stop === 1 ? "You are at the edge of campus." : `You are standing at: ${run.plan.stops[stop - 2].file.place}.`;
  return { from, clue_shown: [`Clue: ${clue.clue}`, ...clue.hints.slice(0, hintsShown).map((h, i) => `Hint ${i + 1}: ${h}`)].join("\n"), choices: bullets(run.placeNames) };
}

function valuesFor(run: Run, piece: Piece, story: Story): Record<string, string> {
  const { plan } = run;
  const { edit, stop = 0 } = piece;
  const ideas = ideasFor(plan);
  const shared: Record<string, string> = {
    region: plan.region,
    audience: plan.request.audience,
    story: story.premise ? premiseText(story.premise) : "",
    voice: story.voice ? voiceText(story.voice, piece) : "",
  };
  switch (piece.kind) {
    case "premises":
      return { ...shared, stop_lines: stopLines(plan), speakers: numbered(ideas.speakers), names: ideas.names.join(", ") };
    case "pick":
      return { ...shared, stop_lines: stopLines(plan), premises: (story.premises ?? []).map((p, i) => `PREMISE ${i + 1}\n${withEnding(p)}`).join("\n\n") };
    case "voice":
      return shared;
    case "beats":
      // Only here: from now on the beats say how it ends.
      return { ...shared, story: story.premise ? withEnding(story.premise) : "", stop_lines: stopLines(plan), stops: String(plan.stops.length), call_back: plan.callBackTo.join(" and ") };
    case "frame":
      return { ...shared, beats: numbered((story.beats?.beats ?? []).map(beatText)) };
    case "clue":
    case "challenge":
      return { ...shared, ...stopValues(plan, story, piece) };
    case "facts":
      return { ...stopValues(plan, story, piece), passage: fullPassage(story, stop) };
    case "correct":
    case "rewrite": {
      const { target, line, why, suggestion } = edit!;
      const current = currentWords(story, target, stop);
      return { ...shared, ...stopValues(plan, story, piece), line, why, suggestion, current: JSON.stringify(current, null, 2) };
    }
    case "judge": {
      const shown = plan.stops.map((s) => s.number).filter((n) => !piece.skipStops?.includes(n));
      return { opening: story.frame?.narrative ?? "", passages: shown.map((n) => `STOP ${n}\n${passage(story, n)}`).join("\n\n") };
    }
    case "compare": {
      const { target } = edit!;
      const versions = { new: lineOf(target, piece.rewritten!), old: lineOf(target, currentWords(story, target, stop)) };
      const newIsX = newVersionIs(plan, piece.id) === "X";
      const opening = story.frame?.narrative ?? "";
      const just_read = target === "challenge" ? story.clues[stop - 1]!.clue : [opening, ...(stop > 1 ? [passage(story, stop - 1)] : [])].join("\n\n");
      return { just_read, x: newIsX ? versions.new : versions.old, y: newIsX ? versions.old : versions.new };
    }
    case "fix":
      return { ...shared, ...stopValues(plan, story, piece), guess: piece.wrongGuess ?? "" };
    case "solve":
    case "recheck":
      return solveValues(run, story, piece);
  }
}

const isRewrite = ({ kind }: Piece) => kind === "rewrite" || kind === "correct";

const FILE_FOR: Record<PieceKind, PromptFile> = {
  premises: "premises", pick: "pick", voice: "voice", beats: "beats", frame: "frame", clue: "clue", challenge: "challenge",
  facts: "facts", correct: "rewrite", rewrite: "rewrite", judge: "judge", compare: "compare", solve: "solve", recheck: "solve", fix: "fix",
};
/** Readers and judges aren't told the house rules: they would only look for those. */
const WRITERS: ReadonlySet<PieceKind> = new Set(["premises", "voice", "beats", "frame", "clue", "challenge", "correct", "rewrite", "fix"]);

/** The parts of a prompt that are the same for every hunt: what the writer must not copy. */
export function instructionsFor(piece: Piece, prompts: PromptTexts): string {
  const own = prompts[FILE_FOR[piece.kind]];
  const task = isRewrite(piece) ? prompts[piece.edit!.target] : "";
  // {{...}} becomes a full stop, so that no run of words can reach across it.
  return [prompts["house-rules"], own, task].join("\n").replace(/\{\{\w+\}\}/g, " | ");
}

export function buildPrompt(run: Run, piece: Piece, story: Story, last: Submission | null, prompts: PromptTexts): string {
  const values = valuesFor(run, piece, story);
  const task = isRewrite(piece) ? `${fill(prompts[piece.edit!.target], values)}\n\n${fill(prompts.rewrite, values)}` : fill(prompts[FILE_FOR[piece.kind]], values);
  // Shown its own answer twice, a small model keeps patching it. The last try starts over.
  const retry = last
    ? fill(last.number >= MAX_TRIES - 1 ? prompts.fresh : prompts.retry, {
        previous: typeof last.answer === "string" ? last.answer : JSON.stringify(last.answer, null, 2),
        notes: bullets(last.notes.map((n) => n.text)),
      })
    : null;
  return [
    ...(WRITERS.has(piece.kind) ? [prompts["house-rules"]] : []),
    task,
    ...(retry ? [retry] : []),
    fill(prompts.answer, { shape: answerShape(piece, run.plan) }),
  ]
    .map((part) => part.trim())
    .join("\n\n");
}
