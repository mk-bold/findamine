import type { ChallengeType } from "@/lib/types/enums";

/** Every kind of challenge the play screen can run, and how its answer is written. */

export type AnswerStyle =
  | "options" // pick one
  | "order" // put items in order
  | "number"
  | "text" // typed; blank means any answer counts
  | "none"; // a photo, drawing or recording: nothing to compare with

export interface ChallengeKind {
  value: ChallengeType;
  label: string;
  answer: AnswerStyle;
}

export const CHALLENGE_KINDS: readonly ChallengeKind[] = [
  { value: "multiple_choice", label: "Multiple choice", answer: "options" },
  { value: "numeric_entry", label: "Number", answer: "number" },
  { value: "sorting_ordering", label: "Put in order", answer: "order" },
  { value: "photo_observation", label: "Photo", answer: "none" },
  { value: "short_text", label: "Short answer", answer: "text" },
  { value: "creative_writing", label: "Creative writing", answer: "text" },
  { value: "data_collection", label: "Collect data", answer: "text" },
  { value: "team_debate", label: "Team debate", answer: "text" },
  { value: "sketch_draw", label: "Sketch", answer: "none" },
  { value: "audio_response", label: "Voice recording", answer: "none" },
];

export function challengeKind(type: ChallengeType): ChallengeKind {
  return CHALLENGE_KINDS.find((k) => k.value === type) ?? { value: type, label: "Challenge", answer: "text" };
}
