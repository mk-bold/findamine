import type { PlannedHunt, StopWriting } from "@/lib/hunts/planner";

/**
 * Types for the hunt writer (docs/HUNT_WRITER.md). A small model writes the
 * pieces; everything else here is ordinary code. This folder does no I/O: the
 * script reads and writes the run folder.
 */

export type PieceKind =
  | "premises" | "pick" | "voice" | "beats" | "frame" | "clue" | "challenge"
  | "facts" | "correct" | "judge" | "rewrite" | "compare" | "solve" | "fix" | "recheck";

/** One small job for the model, with one answer. */
export interface Piece {
  /** Unique in the run, and its name on the command line: "clue-3". */
  id: string;
  kind: PieceKind;
  /** Counted from one. */
  stop?: number;
  /** Clue hints the solver has seen: 0, 1 or 2. */
  hintsShown?: number;
  /** The reader's note behind a rewrite, and what it is about. */
  edit?: { target: "clue" | "challenge"; line: string; why: string; suggestion: string };
  /** The new version a comparison looks at. */
  rewritten?: ClueAnswer | ChallengeAnswer;
  /** What the solver named instead, for a fix. */
  wrongGuess?: string;
  /** Stops the judge must leave alone, because they were just edited. */
  skipStops?: number[];
}

export interface Premise {
  narrator: string;
  voice: string;
  wants: string;
  stakes: string;
  running_thing: string;
  ending: string;
}
export interface Voice {
  samples: string[];
  would_say: string[];
  would_never_say: string[];
  habit: string;
}
export interface Beat {
  /** Why this stop's odd thing matters to the narrator's problem. */
  means: string;
  /** What the narrator does, admits or loses because of it. */
  now: string;
}
export interface Beats {
  beats: Beat[];
  planted: { thing: string; stop: number; payoff: string };
}
export interface Frame {
  title: string;
  description: string;
  theme: string;
  narrative: string;
}
export type ClueAnswer = Pick<StopWriting, "clue" | "hints">;
export type ChallengeAnswer = Omit<StopWriting, "clue" | "hints">;
export interface JudgeAnswer {
  liveliest: number;
  flattest: number;
  line: string;
  why: string;
  suggestion: string;
}
export interface FactsAnswer {
  /** A claim with no harm in it is left alone: a strict reader objects to the jokes first. */
  claims: Array<{ line: string; why: string; harm: "false fact" | "wrong thing to look for" | "none" }>;
}
export interface SolveAnswer {
  place: string;
  sure: "guess" | "likely" | "certain";
  because: string;
}

/** Everything written so far. */
export interface Story {
  premises: Premise[] | null;
  premise: Premise | null;
  voice: Voice | null;
  beats: Beats | null;
  frame: Frame | null;
  clues: Array<ClueAnswer | null>;
  challenges: Array<ChallengeAnswer | null>;
}

/** "must" is never let through. "should" is, once the tries run out, and is then listed for a person. */
export interface Note {
  level: "must" | "should";
  rule: string;
  text: string;
}

/** One answer handed in. Each is a file of its own, so parallel answers can't overwrite each other. */
export interface Submission {
  piece: string;
  /** Counted from one for each piece. */
  number: number;
  by: "model" | "person";
  /** As parsed, or the raw text when it wasn't JSON of the right shape. */
  answer: unknown;
  /** Whether it has the right shape, so that it could be used at all. */
  usable: boolean;
  accepted: boolean;
  notes: Note[];
}

export interface Run {
  runVersion: 1;
  plan: PlannedHunt;
  /** Every place in the pack, for the solver to choose from. */
  placeNames: string[];
}

export type Outcome =
  | { state: "open"; tries: number; last: Submission | null }
  /** `flags` are the notes still standing on an answer that was let through. */
  | { state: "done"; tries: number; answer: unknown; by: Submission["by"]; flags: Note[] }
  | { state: "stuck"; tries: number; last: Submission };

export interface SurveyedPiece {
  piece: Piece;
  outcome: Outcome;
  /** The story as it stood when this piece was asked for. */
  story: Story;
}

export type Solvable =
  | "from the clue" | "after hint 1" | "after hint 2" | "after new hints" | "only when named" | "unknown";

export interface SolveResult {
  stop: number;
  solved: Solvable;
  /** The solver was certain from the clue alone. */
  giveaway: boolean;
  guesses: string[];
}

export interface EditResult {
  round: number;
  stop: number;
  target: "clue" | "challenge";
  line: string;
  result: "new version kept" | "old version kept" | "not rewritten" | "in progress";
}

/** A line a reader said the facts don't support. */
export interface ClaimResult {
  stop: number;
  line: string;
  why: string;
  corrected: boolean;
}

export interface Survey {
  pieces: SurveyedPiece[];
  story: Story;
  solves: SolveResult[];
  edits: EditResult[];
  claims: ClaimResult[];
  /** Nothing is left to do or wait for. */
  complete: boolean;
}
