import type { Finding, HuntDraft, JudgeQuestion } from "./types";

/**
 * What code cannot tell. The 1-5 anchors for each id are in
 * docs/HUNT_QUALITY_RUBRIC.md; keep the ids in step with it.
 */

const HUNT_QUESTIONS: ReadonlyArray<[id: string, question: string]> = [
  ["stakes", "Is there a character or mystery with something at stake, so that a player wants to know what happens?"],
  ["voice", "Does the writing sound like one particular person wrote it, and not like a brochure or an AI?"],
  ["payoff", "Does the last stop resolve the story in a way the earlier stops earned?"],
];

const STOP_QUESTIONS: ReadonlyArray<[id: string, question: string]> = [
  ["odd-detail", "Does this stop hang on one specific, odd detail that is true of this place and no other?"],
  ["challenge-fits", "Does the challenge belong to the story, so that solving it moves the story on?"],
];

export function questionsForJudge(hunt: HuntDraft, findings: readonly Finding[]): JudgeQuestion[] {
  const fromFindings = findings.flatMap(({ rule, severity, stopIndex, measured }): JudgeQuestion[] => {
    if (rule === "fact-unverified") {
      return [{ id: "fact-true", stopIndex, question: `Is the graded answer true and supported by what the player has read? Code could not confirm it: ${measured}.` }];
    }
    if (rule === "safety-text" && severity === "info") {
      return [{ id: "safe-to-do", stopIndex, question: `Does this ask players to do something unsafe? ${measured}` }];
    }
    return [];
  });
  return [
    ...HUNT_QUESTIONS.map(([id, question]) => ({ id, stopIndex: null, question })),
    ...hunt.stops.flatMap((stop, stopIndex) => [
      ...STOP_QUESTIONS.map(([id, question]) => ({ id, stopIndex, question })),
      ...(stop.challenge.type === "multiple_choice"
        ? [{ id: "single-answer", stopIndex, question: "Could a fair-minded player defend any of the wrong options as correct?" }]
        : []),
      ...(stop.factSources.length > 0
        ? [{ id: "source-backs-fact", stopIndex, question: "Does the listed source actually say what the graded answer claims? Code did not open it." }]
        : []),
    ]),
    ...fromFindings,
  ];
}
