import type { PlannedHunt, PlannedStop } from "@/lib/hunts/planner";
import { placeMatcher } from "@/lib/hunts/quality/place-names";
import { sentences } from "@/lib/hunts/quality/text";
import { answerShape } from "./answers";
import { ideasFor } from "./ideas";
import { hashSeed } from "@/lib/play/stop-order";
import { CLUE_SENTENCES, ENDING_WORDS, HABIT_EVERY, MAX_TRIES, QUESTION_WORDS } from "./limits";
import { fullPassage, optionsOf, passage, playerView, stopFacts, walkLine } from "./material";
import { newVersionIs } from "./survey";
import { TASKS } from "./tasks";
import type { ChallengeAnswer, ClueAnswer, Piece, PieceKind, Premise, Run, Story, Submission, Target, Voice } from "./types";

/**
 * Fills in the prompt files in ./prompts. A prompt holds everything its reader
 * may know and nothing more, and names no other piece or file.
 */

export const PROMPT_FILES = [
  "house-rules", "premises", "pick", "voice", "beats", "mend", "outline", "frame", "clue", "challenge", "challenge-task", "challenge-choice", "challenge-ending", "rewrite", "facts", "quiz", "judge", "compare", "cold", "solve", "fix",
  "retry", "fresh", "answer",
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
  [`The hunt in one sentence: ${p.line}`, `Narrator: ${p.narrator}`, `How they talk: ${p.voice}`, `The other person: ${p.other}`, `The object: ${p.object}`].join("\n");
const withLastAct = (p: Premise): string => `${premiseText(p)}\nWhat really happened: ${p.truth}\nThe player's last act: ${p.last_act}`;

/** Told to do something "now and then", a writer who sees one piece does it every time. So code decides when. */
const usesHabit = ({ kind, stop, edit }: Piece): boolean =>
  stop === undefined || stop % HABIT_EVERY === ((edit?.target ?? kind) === "challenge" ? 2 : 1);

const voiceText = (v: Voice, piece: Piece): string =>
  [`You are the narrator, so say "I" and "me". You sound like this. Copy the sound, and nothing that is in the lines:\n${bullets(v.samples)}`, ...(usesHabit(piece) ? [`Habit: ${v.habit}`] : [])].join("\n");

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

/** Why the player is on their way to a stop: what the one before it told them. */
function reasonToGo({ premise, beats }: Story, stop: number): string {
  const before = beats?.beats[stop - 2];
  const found = before ? `They have just found out: ${before.shows}\nSo they are going on: ${before.so}` : `Nothing has happened yet. ${premise?.line ?? ""}`;
  return `${found}\nWhat somebody says they did at the next place: ${beats?.beats[stop - 1].said ?? ""}`;
}

/** What a stop's challenge has to tell, and at the last stop how the player settles it. */
function findsOut({ beats, premise }: Story, stop: number, last: number): string {
  const beat = beats?.beats[stop - 1];
  if (!beat) return "";
  return stop < last
    ? `${beat.said} ${beat.shows}`
    : `${beat.said} ${beat.shows}\nWhat really happened: ${premise?.truth ?? ""}\nWhat the player writes, and what it settles: ${beat.so}`;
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
  return before ? `The clue before this one began: ${sentences(before.clue)[0]}` : `The player has just read this:\n${story.frame?.description ?? ""}\n${story.frame?.narrative ?? ""}`;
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
    reason: reasonToGo(story, stop),
    finds_out: findsOut(story, stop, plan.stops.length),
    max_sentences: String(CLUE_SENTENCES),
    max_words: String(stop === plan.stops.length ? ENDING_WORDS : QUESTION_WORDS),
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

const currentWords = (story: Story, target: Target, stop: number) => (target === "frame" ? story.frame! : (target === "clue" ? story.clues : story.challenges)[stop - 1]!);

function solveValues(run: Run, story: Story, { stop = 1, hintsShown = 0 }: Piece): Record<string, string> {
  const clue = story.clues[stop - 1]!;
  const from = stop === 1 ? "You are at the edge of campus." : `You are standing at: ${run.plan.stops[stop - 2].file.place}.`;
  return { from, clue_shown: [`Clue: ${clue.clue}`, ...clue.hints.slice(0, hintsShown).map((h, i) => `Hint ${i + 1}: ${h}`)].join("\n"), choices: bullets(run.placeNames) };
}

/**
 * Which claims fall apart. Left to itself a small model writes claims that no
 * fact can touch. One in the middle holds up, so the player can't just doubt everything.
 */
function markedLines(plan: PlannedHunt): string {
  const middle = plan.stops.length - 2;
  const holds = middle > 0 ? 1 + (hashSeed(`${plan.key}:holds`) % middle) : -1;
  return stopLines(plan).split("\n").map((line, i) => `${line}\n   ${i === holds ? "TRUE" : "CAUGHT"}`).join("\n");
}

function outlineLine({ beats }: Story, stop: PlannedStop, i: number): string {
  const { said, shows, so } = beats!.beats[i];
  return `Stop ${stop.number}, ${stop.file.place} (${stop.oddDetail})\n  Somebody says: ${said}\n  The player learns: ${shows}\n  So: ${so}`;
}

function quizValues(plan: PlannedHunt, story: Story, stop: number): Record<string, string> {
  const challenge = story.challenges[stop - 1]!;
  const options = optionsOf(plan.stops[stop - 1], challenge);
  const earlier = story.challenges.slice(0, stop - 1).flatMap((c) => (c?.primer ? [c.primer.text] : []));
  return {
    earlier: earlier.length > 0 ? `You read this at earlier stops:\n${bullets(earlier)}` : "",
    clue: story.clues[stop - 1]!.clue,
    primer: challenge.primer?.text ?? "",
    question: challenge.question,
    options: options.length > 0 ? `Choose one:\n${bullets(options)}` : "Answer with a number, in digits.",
  };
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
      return { ...shared, stop_lines: stopLines(plan), starts: numbered(ideas.starts), names: ideas.names.join(", ") };
    case "pick":
      return { ...shared, stop_lines: stopLines(plan), premises: (story.premises ?? []).map((p, i) => `PREMISE ${i + 1}\n${withLastAct(p)}`).join("\n\n") };
    case "voice":
      return shared;
    case "beats":
      return {
        ...shared, story: story.premise ? withLastAct(story.premise) : "", stop_lines: markedLines(plan), stops: String(plan.stops.length),
        lost_at: piece.lostAt ?? "", current: JSON.stringify(story.beats, null, 2),
      };
    case "outline":
      return { line: story.premise?.line ?? "", outline: plan.stops.map((s, i) => outlineLine(story, s, i)).join("\n") };
    case "frame":
      return shared;
    case "clue":
    case "challenge":
      return { ...shared, ...stopValues(plan, story, piece) };
    case "facts":
      return { ...stopValues(plan, story, piece), passage: fullPassage(story, stop) };
    case "quiz":
      return quizValues(plan, story, stop);
    case "cold":
      return { description: story.frame?.description ?? "", stops: plan.stops.map((s) => `STOP ${s.number}\n${playerView(plan, story, s.number)}`).join("\n\n") };
    case "correct":
    case "recast":
    case "rewrite": {
      const { target, problem } = edit!;
      return { ...shared, ...(target === "frame" ? {} : stopValues(plan, story, piece)), problem, current: JSON.stringify(currentWords(story, target, stop), null, 2) };
    }
    case "judge":
      return { opening: story.frame?.narrative ?? "", passages: plan.stops.map(({ number: n }) => `STOP ${n}\n${passage(story, n)}`).join("\n\n") };
    case "compare": {
      const target = edit!.target as "clue" | "challenge";
      const versions = { new: lineOf(target, piece.rewritten!), old: lineOf(target, currentWords(story, target, stop) as ClueAnswer | ChallengeAnswer) };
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

const isRewrite = ({ kind }: Piece) => kind === "rewrite" || kind === "correct" || kind === "recast";

const FILE_FOR: Record<PieceKind, PromptFile> = {
  premises: "premises", pick: "pick", voice: "voice", beats: "beats", frame: "frame", clue: "clue", challenge: "challenge",
  outline: "outline", facts: "facts", quiz: "quiz", cold: "cold", correct: "rewrite", recast: "rewrite", rewrite: "rewrite", judge: "judge", compare: "compare", solve: "solve", recheck: "solve", fix: "fix",
};
/** Readers and judges aren't told the house rules: they would only look for those. */
const WRITERS: ReadonlySet<PieceKind> = new Set(["premises", "voice", "beats", "frame", "clue", "challenge", "correct", "recast", "rewrite", "fix"]);

/** The parts of a prompt that are the same for every hunt: what the writer must not copy. */
export function instructionsFor(piece: Piece, prompts: PromptTexts): string {
  const own = prompts[FILE_FOR[piece.kind]];
  const task = isRewrite(piece) ? prompts[piece.edit!.target] : "";
  // {{...}} becomes a full stop, so that no run of words can reach across it.
  return [prompts["house-rules"], own, task].join("\n").replace(/\{\{\w+\}\}/g, " | ");
}

const howFile = ({ stops }: PlannedHunt, stop: number) =>
  stop === stops.length ? "challenge-ending" : stops[stop - 1].answer.kind === "words" ? "challenge-choice" : "challenge-task";

export function buildPrompt(run: Run, piece: Piece, story: Story, last: Submission | null, prompts: PromptTexts): string {
  const values = valuesFor(run, piece, story);
  const extra = isRewrite(piece) ? prompts.rewrite : piece.lostAt ? prompts.mend : null;
  const own = prompts[isRewrite(piece) ? piece.edit!.target : FILE_FOR[piece.kind]];
  const isChallenge = piece.kind === "challenge" || (isRewrite(piece) && piece.edit!.target === "challenge");
  const how = isChallenge ? [prompts[howFile(run.plan, piece.stop!)]] : [];
  const task = [own, ...how, ...(extra ? [extra] : [])].map((t) => fill(t, values).trim()).join("\n\n");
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
