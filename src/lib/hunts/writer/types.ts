import type { PlannedHunt, StopWriting } from "@/lib/hunts/planner";

/**
 * Types for the hunt writer (docs/HUNT_WRITER.md). A small model writes the
 * pieces; everything else here is ordinary code. This folder does no I/O: the
 * script reads and writes the run folder.
 */

export type PieceKind =
  | "premises" | "pick" | "voice" | "beats" | "outline" | "frame" | "clue" | "challenge"
  | "facts" | "quiz" | "correct" | "judge" | "rewrite" | "compare" | "cold" | "recast" | "solve" | "fix" | "recheck";

/** What can be written again after a reader has seen it. */
export type Target = "frame" | "clue" | "challenge";

/** One small job for the model, with one answer. */
export interface Piece {
  /** Unique in the run, and its name on the command line: "clue-3". */
  id: string;
  kind: PieceKind;
  /** Counted from one. */
  stop?: number;
  /** Clue hints the solver has seen: 0, 1 or 2. */
  hintsShown?: number;
  /** What a reader found wrong, for a piece that is written again. */
  edit?: { target: Target; problem: string };
  /** What a reader couldn't follow in the outline, for beats that are written again. */
  lostAt?: string;
  /** The new version a comparison looks at. */
  rewritten?: ClueAnswer | ChallengeAnswer;
  /** What the solver named instead, for a fix. */
  wrongGuess?: string;
}

export interface Premise {
  /** The whole hunt in plain words: who wants what, what is in the way, what the player does. */
  line: string;
  narrator: string;
  voice: string;
  /** The one other person in the story. */
  other: string;
  object: string;
  /** What really happened, which the stops add up to. */
  truth: string;
  /** The player's last action, and what it settles. */
  last_act: string;
}
export interface Voice {
  samples: string[];
  habit: string;
}
export interface Beat {
  /** The real fact that decides this stop, chosen first so that the claim is made to fit it. */
  fact: string;
  /** What somebody in the story says they did here. */
  said: string;
  /** What the real place proves about that. */
  shows: string;
  /** Why that sends them to the next stop; at the last stop, what they do and what it settles. */
  so: string;
}
export interface Beats {
  beats: Beat[];
}
export interface OutlineAnswer {
  retell: string;
  /** A quibble is left alone: a strict reader always has one. */
  breaks: Array<{ stop: number; why: string; kind: "can't say what was learned" | "can't say why they go there" | "contradicts an earlier stop" | "quibble" }>;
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
  claims: Array<{ line: string; why: string; harm: "false fact" | "wrong thing to look for" | "feelings or words given to a real person" | "none" }>;
}
export interface QuizAnswer {
  pick: string;
  because: string;
  /** Other answers a fair person could argue for. */
  also_right: string[];
}
/** What somebody who has read only the player's side makes of it. */
export interface ColdAnswer {
  who_wants_what: string;
  my_job: string;
  stops: Array<{ learned: string; clear: "yes" | "no" }>;
  ending: string;
  settled_by_me: "yes" | "no";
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
  stop: number;
  target: "clue" | "challenge";
  line: string;
  result: "new version kept" | "old version kept" | "not rewritten" | "in progress";
}

/** Something a fact or quiz reader objected to. */
export interface DoubtResult {
  stop: number;
  problem: string;
  /** Written again, and the new version was read too. */
  settled: boolean;
}

export interface ColdResult {
  round: number;
  answer: ColdAnswer;
  /** The pieces that lost the reader. */
  lost: string[];
}

export interface Survey {
  pieces: SurveyedPiece[];
  story: Story;
  solves: SolveResult[];
  edits: EditResult[];
  doubts: DoubtResult[];
  cold: ColdResult[];
  /** Nothing is left to do or wait for. */
  complete: boolean;
}
