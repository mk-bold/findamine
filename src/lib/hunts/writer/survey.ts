import type { PlannedHunt } from "@/lib/hunts/planner";
import { hashSeed } from "@/lib/play/stop-order";
import { lostPieces } from "./cold";
import { COLD_ROUNDS, MAX_CORRECTIONS, MAX_TRIES, OUTLINE_ROUNDS } from "./limits";
import { findLine, fullPassage } from "./material";
import { quizProblem } from "./quiz";
import type {
  Beats, ChallengeAnswer, ClueAnswer, ColdAnswer, ColdResult, DoubtResult, EditResult, FactsAnswer, Frame, JudgeAnswer, Outcome, OutlineAnswer, Piece, Premise,
  QuizAnswer, Run, Solvable, SolveAnswer, SolveResult, Story, Submission, Survey, SurveyedPiece, Target, Voice,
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

type Words = ClueAnswer | ChallengeAnswer | Frame;

function withPiece(story: Story, target: Target, stop: number, words: Words): Story {
  switch (target) {
    case "frame":
      return { ...story, frame: words as Frame };
    case "clue":
      return { ...story, clues: replaced(story.clues, stop - 1, words as ClueAnswer) };
    case "challenge":
      return { ...story, challenges: replaced(story.challenges, stop - 1, words as ChallengeAnswer) };
  }
}

const nameOf = (target: Target, stop: number): string => (target === "frame" ? "frame" : `${target}-${stop}`);
const again = (id: string, count: number): string => (count === 1 ? id : `${id}-${count}`);
const writtenInFull = ({ clues, challenges }: Story): boolean => [...clues, ...challenges].every((p) => p !== null);

/** Walks through the pieces in order, putting each finished answer into the story before the next one is asked for. */
class Walk {
  readonly pieces: SurveyedPiece[] = [];
  readonly doubts: DoubtResult[] = [];
  readonly cold: ColdResult[] = [];
  edits: EditResult[] = [];
  solves: SolveResult[] = [];
  story: Story;
  /** The words of each stop as its fact reader last saw them, and how often it was read. */
  private readonly read = new Map<number, { text: string; times: number }>();
  /** The same for a graded question and its choices. */
  private readonly quizzed = new Map<number, { text: string; times: number }>();

  constructor(private readonly plan: PlannedHunt, private readonly submissions: readonly Submission[]) {
    const none = plan.stops.map(() => null);
    this.story = { premises: null, premise: null, voice: null, beats: null, frame: null, clues: none, challenges: none };
  }

  /** Records that a piece can be worked on now, and returns its outcome. */
  private ask(piece: Piece): Outcome {
    const outcome = outcomeOf(this.submissions, piece.id);
    this.pieces.push({ piece, outcome, story: this.story });
    return outcome;
  }

  private answerTo<T>(piece: Piece): T | null {
    const outcome = this.ask(piece);
    return outcome.state === "done" ? (outcome.answer as T) : null;
  }

  /** Whether something asked for so far is still to come. */
  private get waiting(): boolean {
    return this.pieces.some((p) => p.outcome.state === "open");
  }

  /** A person's words are not a model's to change. */
  private isPersons(target: Target, stop: number): boolean {
    const outcome = outcomeOf(this.submissions, nameOf(target, stop));
    return outcome.state === "done" && outcome.by === "person";
  }

  run(): void {
    if (!this.plot() || !this.write()) return;
    // Whatever changes a stop is followed by reading it again, so the last words are always read.
    const steps = [() => this.settle(), () => this.judge(), () => this.settle(), () => this.readCold(), () => this.solve(), () => this.settle()];
    for (const step of steps) {
      step();
      if (this.waiting) return;
    }
  }

  private plot(): boolean {
    const offered = this.answerTo<{ premises: Premise[] }>({ id: "premises", kind: "premises" });
    if (!offered) return false;
    this.story = { ...this.story, premises: offered.premises };
    const pick = this.ask({ id: "pick", kind: "pick" });
    if (pick.state === "open") return false;
    // A choice nobody could make is no reason to stop.
    this.story = { ...this.story, premise: offered.premises[pick.state === "done" ? (pick.answer as { pick: number }).pick - 1 : 0] };
    const voice = this.answerTo<Voice>({ id: "voice", kind: "voice" });
    if (voice) this.story = { ...this.story, voice };
    if (!this.outline() || !voice) return false;
    const frame = this.answerTo<Frame>({ id: "frame", kind: "frame" });
    if (!frame) return false;
    this.story = { ...this.story, frame };
    return true;
  }

  /** The plain story is read, and mended, before any of it is styled. That is when it is cheap. */
  private outline(): boolean {
    let lostAt: string | undefined;
    for (let round = 1; round <= OUTLINE_ROUNDS + 1; round++) {
      const beats = this.answerTo<Beats>({ id: again("beats", round), kind: "beats", lostAt });
      // Beats that couldn't be mended leave the version before them.
      if (!beats) return round > 1 && !this.waiting;
      this.story = { ...this.story, beats };
      const byPerson = outcomeOf(this.submissions, again("beats", round));
      if (round > OUTLINE_ROUNDS || (byPerson.state === "done" && byPerson.by === "person")) return true;
      const read = this.ask({ id: again("outline", round), kind: "outline" });
      if (read.state === "open") return false;
      const breaks = read.state === "done" ? (read.answer as OutlineAnswer).breaks.filter((b) => b.kind !== "quibble") : [];
      if (breaks.length === 0) return true;
      lostAt = breaks.map((b) => `- Stop ${b.stop}: they ${b.kind === "contradicts an earlier stop" ? "said it contradicts an earlier stop" : b.kind}. ${b.why}`).join("\n");
    }
    return true;
  }

  private write(): boolean {
    for (const { number: stop } of this.plan.stops) {
      const clue = this.answerTo<ClueAnswer>({ id: `clue-${stop}`, kind: "clue", stop });
      if (!clue) break;
      this.story = withPiece(this.story, "clue", stop, clue);
      const challenge = this.answerTo<ChallengeAnswer>({ id: `challenge-${stop}`, kind: "challenge", stop });
      if (challenge) this.story = withPiece(this.story, "challenge", stop, challenge);
    }
    return writtenInFull(this.story);
  }

  // ── Facts and answers ──────────────────────────────────────

  private settle(): void {
    for (const { number } of this.plan.stops) this.settleStop(number);
  }

  /** Reads a stop, has what is wrong written again, and reads it again, until it is clean or has had its turns. */
  private settleStop(stop: number): void {
    for (let turn = 0; turn <= MAX_CORRECTIONS; turn++) {
      const text = this.textOf(stop);
      const before = this.read.get(stop);
      if (before?.text === text) return;
      const times = (before?.times ?? 0) + 1;
      const found = this.readStop(stop, times);
      if (!found) return;
      this.read.set(stop, { text, times });
      let changed = false;
      for (const target of ["clue", "challenge"] as const) {
        const problems = found.filter((f) => f.target === target).map((f) => f.problem);
        if (problems.length === 0) continue;
        const mended = turn < MAX_CORRECTIONS && !this.isPersons(target, stop) ? this.writeAgain("correct", target, stop, problems.join(" "), times) : "left";
        if (mended === "waiting") return;
        this.doubts.push(...problems.map((problem) => ({ stop, problem, settled: mended === "changed" })));
        changed ||= mended === "changed";
      }
      if (!changed) return;
    }
  }

  private textOf(stop: number): string {
    return [fullPassage(this.story, stop), JSON.stringify(this.story.challenges[stop - 1])].join("\n");
  }

  /** Somebody tries a graded question, again whenever it has changed. Undefined means there is nothing to try. */
  private quiz(stop: number): Outcome | undefined {
    const { kind } = this.plan.stops[stop - 1].answer;
    const text = JSON.stringify(this.story.challenges[stop - 1]);
    const before = this.quizzed.get(stop);
    if ((kind !== "words" && kind !== "number") || before?.text === text) return undefined;
    const times = (before?.times ?? 0) + 1;
    this.quizzed.set(stop, { text, times });
    return this.ask({ id: again(`quiz-${stop}`, times), kind: "quiz", stop });
  }

  /** What the readers of one stop object to, or null while they are still reading. */
  private readStop(stop: number, times: number): Array<{ target: "clue" | "challenge"; problem: string }> | null {
    const facts = this.ask({ id: again(`facts-${stop}`, times), kind: "facts", stop });
    const quiz = this.quiz(stop);
    if (facts.state === "open" || quiz?.state === "open") return null;
    const claims = facts.state === "done" ? (facts.answer as FactsAnswer).claims.filter((c) => c.harm !== "none") : [];
    const asked = quiz?.state === "done" ? quizProblem(this.plan.stops[stop - 1], this.story.challenges[stop - 1]!, quiz.answer as QuizAnswer) : null;
    return [
      ...claims.map(({ line, why }) => ({ target: findLine(this.story, stop, line) ?? ("clue" as const), problem: `"${line}" isn't in the facts. ${why} Change as little as you can, and keep the jokes.` })),
      ...(asked ? [{ target: "challenge" as const, problem: asked }] : []),
    ];
  }

  private writeAgain(kind: "correct" | "recast", target: Target, stop: number, problem: string, times: number): "changed" | "left" | "waiting" {
    const outcome = this.ask({ id: again(`${kind}-${nameOf(target, stop)}`, times), kind, ...(stop > 0 ? { stop } : {}), edit: { target, problem } });
    if (outcome.state === "open") return "waiting";
    if (outcome.state === "stuck") return "left";
    this.story = withPiece(this.story, target, stop, outcome.answer as Words);
    return "changed";
  }

  // ── Style ──────────────────────────────────────────────────

  /** One reader finds the flattest line; another says whether the new version is better. */
  private judge(): void {
    const judged = this.ask({ id: "judge", kind: "judge" });
    if (judged.state !== "done") return;
    const { flattest: stop, line, why, suggestion } = judged.answer as JudgeAnswer;
    const target = findLine(this.story, stop, line);
    if (!target) return;
    const edited = (result: EditResult["result"]) => (this.edits = [{ stop, target, line, result }]);
    if (this.isPersons(target, stop)) return void edited("not rewritten");
    const edit = { target, problem: `An editor stopped at this line: "${line}" ${why} An idea, if you have no better one: ${suggestion}` };
    const rewrite = this.ask({ id: "rewrite", kind: "rewrite", stop, edit });
    if (rewrite.state === "open") return void edited("in progress");
    // A rewrite that still has faults is no improvement to offer.
    if (rewrite.state === "stuck" || rewrite.flags.length > 0) return void edited("not rewritten");
    const rewritten = rewrite.answer as ClueAnswer | ChallengeAnswer;
    const compared = this.ask({ id: "compare", kind: "compare", stop, edit, rewritten });
    if (compared.state === "open") return void edited("in progress");
    const isBetter = compared.state === "done" && (compared.answer as { pick: string }).pick === newVersionIs(this.plan, "compare");
    if (isBetter) this.story = withPiece(this.story, target, stop, rewritten);
    edited(isBetter ? "new version kept" : "old version kept");
  }

  // ── Somebody who knows nothing ─────────────────────────────

  private readCold(): void {
    for (let round = 1; round <= COLD_ROUNDS; round++) {
      const answer = this.answerTo<ColdAnswer>({ id: `cold-${round}`, kind: "cold" });
      if (!answer) return;
      const lost = lostPieces(this.story, answer);
      this.cold.push({ round, answer, lost: lost.map((l) => nameOf(l.target, l.stop)) });
      if (lost.length === 0 || round === COLD_ROUNDS) return;
      const results = lost.filter((l) => !this.isPersons(l.target, l.stop)).map((l) => this.writeAgain("recast", l.target, l.stop, l.problem, round));
      if (results.includes("waiting")) return;
      this.settle();
      if (this.waiting || !results.includes("changed")) return;
    }
  }

  private solve(): void {
    this.solves = this.plan.stops.map(({ number }) => this.solveStop(number));
  }

  private solveStop(stop: number): SolveResult {
    const answer = this.plan.stops[stop - 1].file.place;
    let guesses: string[] = [];
    for (const [hintsShown, solved] of RUNGS.entries()) {
      const id = hintsShown === 0 ? `solve-${stop}` : `solve-${stop}-hint-${hintsShown}`;
      const tried = this.answerTo<SolveAnswer>({ id, kind: "solve", stop, hintsShown });
      if (!tried) return { stop, solved: "unknown", giveaway: false, guesses };
      guesses = [...guesses, tried.place];
      if (tried.place === answer) return { stop, solved, giveaway: hintsShown === 0 && tried.sure === "certain", guesses };
    }
    const lost: SolveResult = { stop, solved: "only when named", giveaway: false, guesses };
    if (this.isPersons("clue", stop)) return lost;
    const fix = this.answerTo<{ hints: string[] }>({ id: `fix-${stop}`, kind: "fix", stop, wrongGuess: guesses[guesses.length - 1] });
    if (!fix) return lost;
    // Kept even if the new hints don't help either.
    this.story = withPiece(this.story, "clue", stop, { ...this.story.clues[stop - 1]!, hints: fix.hints });
    const retried = this.answerTo<SolveAnswer>({ id: `recheck-${stop}`, kind: "recheck", stop, hintsShown: 2 });
    if (!retried) return lost;
    return { ...lost, solved: retried.place === answer ? "after new hints" : lost.solved, guesses: [...guesses, retried.place] };
  }
}

const RUNGS: readonly Solvable[] = ["from the clue", "after hint 1", "after hint 2"];

export function surveyRun({ plan }: Run, submissions: readonly Submission[]): Survey {
  const walk = new Walk(plan, submissions);
  walk.run();
  const { pieces, story, solves, edits, doubts, cold } = walk;
  return { pieces, story, solves, edits, doubts, cold, complete: writtenInFull(story) && pieces.every((p) => p.outcome.state !== "open") };
}
