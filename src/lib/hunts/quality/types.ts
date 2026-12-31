import type { HazardFlag } from "@/lib/safety/hazards";
import type { ChallengeType, TargetAudience } from "@/lib/types/enums";

/**
 * Types for the hunt quality checker. Everything in this folder is pure: no
 * I/O, model calls, clock or randomness, so the hunt builder can run it live in
 * the browser and get the same answer as the CLI.
 *
 * A draft may be half-written. Missing values are null or "" here, and the
 * gates report them; only wrongly typed input is refused (normalize.ts).
 */

export interface PrimerDraft {
  title: string;
  text: string;
  items: string[];
}

/** A multiple-choice question asked about the primer before the challenge. */
export interface ReadingQuestionDraft {
  question: string;
  options: string[];
  correctAnswer: string;
}

export interface ChallengeDraft {
  title: string;
  /** Null until chosen. */
  type: ChallengeType | null;
  question: string;
  options: string[];
  items: string[];
  correctOrder: string[];
  /** Null means open-ended: any real submission completes the stop. */
  correctAnswer: string | null;
  hints: string[];
  /** The content exactly as the app stores it, for the app's own grader. */
  raw: Record<string, unknown>;
}

export interface StopDraft {
  place: string;
  /** Other names players may know the place by, e.g. "ASB". */
  aliases: string[];
  lat: number | null;
  lng: number | null;
  radius: number | null;
  locType: string | null;
  safety: string;
  hazardFlags: HazardFlag[];
  clue: string;
  hints: string[];
  primer: PrimerDraft | null;
  readingQuestions: ReadingQuestionDraft[];
  challenge: ChallengeDraft;
  /** Where the graded fact comes from: a URL or a citation. */
  factSources: string[];
}

export interface HuntDraft {
  title: string;
  description: string;
  audience: TargetAudience | null;
  /** The duration players are told, in minutes. */
  minutes: number | null;
  region: string;
  theme: string;
  narrative: string;
  /** True when each player gets the stops in a different order. */
  shuffled: boolean;
  stops: StopDraft[];
}

export type Severity = "gate" | "score" | "info";

export interface Finding {
  /** Stable id, listed in docs/HUNT_QUALITY_RUBRIC.md. */
  rule: string;
  severity: Severity;
  /** Zero-based stop, or null for the whole hunt. */
  stopIndex: number | null;
  measured: string | number | null;
  /** One sentence telling the writer what to change. */
  fix: string;
}

export interface RuleScore {
  rule: string;
  /** 0 to 1, or null when the rule could not be measured (left out of the total). */
  score: number | null;
  weight: number;
  measured: string | number | null;
}

export interface ScoredRule extends RuleScore {
  findings: Finding[];
}

export interface Score {
  /** 0 to 100, or null when nothing could be measured. */
  score: number | null;
  rules: RuleScore[];
}

/** Something code cannot decide. A person or a model must answer it. */
export interface JudgeQuestion {
  id: string;
  stopIndex: number | null;
  question: string;
}

/**
 * fail: at least one gate failed.
 * needs_review: no gate failed, but code has a doubt it cannot settle (a graded
 *   fact, a safety reading), so this is not a pass.
 * pass: every gate passed. Personality still needs its judge questions.
 */
export type QualityStatus = "fail" | "needs_review" | "pass";

export interface QualityReport {
  title: string;
  status: QualityStatus;
  playability: Score;
  personality: Score;
  findings: Finding[];
  needsJudge: JudgeQuestion[];
}
