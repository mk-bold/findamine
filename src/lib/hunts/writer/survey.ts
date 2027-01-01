import type { PlannedHunt } from "@/lib/hunts/planner";
import { hashSeed } from "@/lib/play/stop-order";
import { findLine } from "./checks";
import { JUDGE_ROUNDS, MAX_TRIES } from "./limits";
import type {
  Beats, ChallengeAnswer, ClaimResult, ClueAnswer, EditResult, FactsAnswer, Frame, JudgeAnswer, Outcome, Piece, Premise, Run, Solvable, SolveAnswer, SolveResult, Story,
  Submission, Survey, SurveyedPiece, Voice,
} from "./types";

/**
 * Works out where a run stands from its plan and the answers handed in so far.
 * Nothing else is stored, so a run can stop anywhere and carry on: the same
 * answers always lead to the same next pieces.
 */

export function outcomeOf(submissions: readonly Submission[], pieceId: string): Outcome {
  const mine = submissions.filter((s) => s.piece === pieceId).sort((a, b) => a.number - b.number);
  const last = mine.at(-1) ?? null;
  const byModel = mine.filter((s) => s.by === "model");
  const tries = byModel.length;
  const done = (s: Submission): Outcome => ({ state: "done", tries, answer: s.answer, by: s.by, flags: s.notes });
  const person = mine.findLast((s) => s.by === "person" && s.accepted);
  if (person) return done(person);
  const accepted = byModel.find((s) => s.accepted);
  if (accepted) return done(accepted);
  if (tries < MAX_TRIES || !last) return { state: "open", tries, last };
  // Out of tries. Use the best one if nothing in it is wrong, only weak.
  const weak = byModel.filter((s) => s.usable && s.notes.every((n) => n.level === "should"));
  const best = weak.reduce<Submission | null>((a, b) => (a && a.notes.length <= b.notes.length ? a : b), null);
  return best ? done(best) : { state: "stuck", tries, last };
}

/** Which of X and Y is the new version. It changes from piece to piece, so a reader can't learn it. */
export function newVersionIs(plan: PlannedHunt, pieceId: string): "X" | "Y" {
  return hashSeed(`${plan.key}:${pieceId}`) % 2 === 0 ? "X" : "Y";
}

const replaced = <T>(items: readonly T[], at: number, value: T): T[] => items.map((x, i) => (i === at ? value : x));

const withPiece = (story: Story, target: "clue" | "challenge", stop: number, words: ClueAnswer | ChallengeAnswer): Story =>
  target === "clue"
    ? { ...story, clues: replaced(story.clues, stop - 1, words as ClueAnswer) }
    : { ...story, challenges: replaced(story.challenges, stop - 1, words as ChallengeAnswer) };

export function surveyRun({ plan }: Run, submissions: readonly Submission[]): Survey {
  const pieces: SurveyedPiece[] = [];
  let story: Story = {
    premises: null, premise: null, voice: null, beats: null, frame: null,
    clues: plan.stops.map(() => null), challenges: plan.stops.map(() => null),
  };
  /** Records that a piece can be worked on now, and returns its outcome. */
  const ask = (piece: Piece): Outcome => {
    const outcome = outcomeOf(submissions, piece.id);
    pieces.push({ piece, outcome, story });
    return outcome;
  };
  const answerTo = <T>(piece: Piece): T | null => {
    const outcome = ask(piece);
    return outcome.state === "done" ? (outcome.answer as T) : null;
  };
  const result = (solves: SolveResult[], edits: EditResult[], claims: ClaimResult[] = []): Survey => ({
    pieces, story, solves, edits, claims, complete: writtenInFull(story) && pieces.every((p) => p.outcome.state !== "open"),
  });

  const offered = answerTo<{ premises: Premise[] }>({ id: "premises", kind: "premises" });
  if (!offered) return result([], []);
  story = { ...story, premises: offered.premises };
  const pick = ask({ id: "pick", kind: "pick" });
  if (pick.state === "open") return result([], []);
  // A choice nobody could make is no reason to stop.
  story = { ...story, premise: offered.premises[pick.state === "done" ? (pick.answer as { pick: number }).pick - 1 : 0] };

  const voice = answerTo<Voice>({ id: "voice", kind: "voice" });
  const beats = answerTo<Beats>({ id: "beats", kind: "beats" });
  if (!voice || !beats) return result([], []);
  story = { ...story, voice, beats };
  const frame = answerTo<Frame>({ id: "frame", kind: "frame" });
  if (!frame) return result([], []);
  story = { ...story, frame };

  for (const { number } of plan.stops) {
    const clue = answerTo<ClueAnswer>({ id: `clue-${number}`, kind: "clue", stop: number });
    if (!clue) break;
    story = withPiece(story, "clue", number, clue);
    const challenge = answerTo<ChallengeAnswer>({ id: `challenge-${number}`, kind: "challenge", stop: number });
    if (challenge) story = withPiece(story, "challenge", number, challenge);
  }
  if (!writtenInFull(story)) return result([], []);

  const claims = plan.stops.flatMap(({ number }) => readFacts(submissions, number, story, ask, (next) => (story = next)));
  if (pieces.some((p) => p.outcome.state === "open")) return result([], [], claims);
  const edited = judgeRounds(plan, submissions, story, ask, (next) => (story = next));
  if (!edited.finished) return result([], edited.edits, claims);
  const solves = plan.stops.map(({ number }) => solveStop(plan, submissions, number, story, ask, (next) => (story = next)));
  return result(solves, edited.edits, claims);
}

const writtenInFull = ({ clues, challenges }: Story): boolean => [...clues, ...challenges].every((p) => p !== null);

/** A person's words are not a model's to change. */
function isPersons(submissions: readonly Submission[], pieceId: string): boolean {
  const outcome = outcomeOf(submissions, pieceId);
  return outcome.state === "done" && outcome.by === "person";
}

type Ask = (piece: Piece) => Outcome;
type Update = (story: Story) => void;

/** A reader compares the stop with its facts; each piece they object to is written again. */
function readFacts(submissions: readonly Submission[], stop: number, start: Story, ask: Ask, update: Update): ClaimResult[] {
  const read = ask({ id: `facts-${stop}`, kind: "facts", stop });
  if (read.state !== "done") return [];
  const found = (read.answer as FactsAnswer).claims.filter((c) => c.harm !== "none").map((c) => ({ ...c, target: findLine(start, stop, c.line) }));
  let story = start;
  return (["clue", "challenge"] as const).flatMap((target) => {
    const mine = found.filter((c) => c.target === target);
    if (mine.length === 0) return [];
    const listed = (corrected: boolean) => mine.map(({ line, why }) => ({ stop, line, why, corrected }));
    if (isPersons(submissions, `${target}-${stop}`)) return listed(false);
    const edit = { target, line: mine.map((c) => c.line).join('" and "'), why: mine.map((c) => c.why).join(" "), suggestion: "Change as little as you can, and keep the jokes." };
    const corrected = ask({ id: `correct-${target}-${stop}`, kind: "correct", stop, edit });
    if (corrected.state !== "done") return listed(false);
    story = withPiece(story, target, stop, corrected.answer as ClueAnswer | ChallengeAnswer);
    update(story);
    return listed(true);
  });
}

function judgeRounds(plan: PlannedHunt, submissions: readonly Submission[], start: Story, ask: Ask, update: Update): { finished: boolean; edits: EditResult[] } {
  let story = start;
  let edits: EditResult[] = [];
  for (let round = 1; round <= JUDGE_ROUNDS; round++) {
    const judged = ask({ id: `judge-${round}`, kind: "judge", skipStops: edits.map((e) => e.stop) });
    if (judged.state === "open") return { finished: false, edits };
    if (judged.state === "stuck") continue;
    const { flattest: stop, line, why, suggestion } = judged.answer as JudgeAnswer;
    const target = findLine(story, stop, line);
    if (!target) continue;
    const edit = (result: EditResult["result"]): EditResult[] => [...edits, { round, stop, target, line, result }];
    if (isPersons(submissions, `${target}-${stop}`)) {
      edits = edit("not rewritten");
      continue;
    }
    const rewrite = ask({ id: `rewrite-${round}`, kind: "rewrite", stop, edit: { target, line, why, suggestion } });
    if (rewrite.state === "open") return { finished: false, edits: edit("in progress") };
    // A rewrite that still has faults is no improvement to offer.
    if (rewrite.state === "stuck" || rewrite.flags.length > 0) {
      edits = edit("not rewritten");
      continue;
    }
    const id = `compare-${round}`;
    const rewritten = rewrite.answer as ClueAnswer | ChallengeAnswer;
    const compared = ask({ id, kind: "compare", stop, edit: { target, line, why, suggestion }, rewritten });
    if (compared.state === "open") return { finished: false, edits: edit("in progress") };
    const isBetter = compared.state === "done" && (compared.answer as { pick: string }).pick === newVersionIs(plan, id);
    if (isBetter) {
      story = withPiece(story, target, stop, rewritten);
      update(story);
    }
    edits = edit(isBetter ? "new version kept" : "old version kept");
  }
  return { finished: true, edits };
}

const RUNGS: readonly Solvable[] = ["from the clue", "after hint 1", "after hint 2"];

function solveStop(plan: PlannedHunt, submissions: readonly Submission[], stop: number, story: Story, ask: Ask, update: Update): SolveResult {
  const answer = plan.stops[stop - 1].file.place;
  let guesses: string[] = [];
  for (const [hintsShown, solved] of RUNGS.entries()) {
    const id = hintsShown === 0 ? `solve-${stop}` : `solve-${stop}-hint-${hintsShown}`;
    const tried = ask({ id, kind: "solve", stop, hintsShown });
    if (tried.state !== "done") return { stop, solved: "unknown", giveaway: false, guesses };
    const { place, sure } = tried.answer as SolveAnswer;
    guesses = [...guesses, place];
    if (place === answer) return { stop, solved, giveaway: hintsShown === 0 && sure === "certain", guesses };
  }
  const lost: SolveResult = { stop, solved: "only when named", giveaway: false, guesses };
  if (isPersons(submissions, `clue-${stop}`)) return lost;
  const fix = ask({ id: `fix-${stop}`, kind: "fix", stop, wrongGuess: guesses[guesses.length - 1] });
  if (fix.state !== "done") return lost;
  const clue = story.clues[stop - 1]!;
  // Read by the next piece, and by the finished hunt even if the new hints don't help either.
  update({ ...story, clues: replaced(story.clues, stop - 1, { ...clue, hints: (fix.answer as { hints: string[] }).hints }) });
  const again = ask({ id: `recheck-${stop}`, kind: "recheck", stop, hintsShown: 2 });
  if (again.state !== "done") return lost;
  const { place } = again.answer as SolveAnswer;
  return { ...lost, solved: place === answer ? "after new hints" : lost.solved, guesses: [...guesses, place] };
}
