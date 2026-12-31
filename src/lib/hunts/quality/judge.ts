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

/** Doubts a gate raised but could not settle: each becomes one yes-or-no question. */
const DOUBTS: Record<string, [id: string, ask: (measured: Finding["measured"]) => string]> = {
  "fact-unverified": [
    "fact-true",
    (why) => `Is the graded answer true and supported by what the player has read? Code could not confirm it: ${why}.`,
  ],
  "fact-on-site": [
    "answer-on-site",
    (answer) => `Go to the stop: is "${answer}" the right answer, and can a player see it from there? Nothing in the hunt backs it up.`,
  ],
  "safety-text": ["safe-to-do", (what) => `Is this safe and allowed for players? ${what}`],
  "hint-gives-answer": ["hint-leaks", (what) => `Does ${what} leave the player something to work out? It shares words or a number with the answer.`],
  "clue-names-place": ["names-place", (what) => `Is "${what}" used as an ordinary word in the clue, not as the name of the place?`],
  "hint-names-place": ["names-place", (what) => `Is this an ordinary word or the person the place is named for, not the name of the place? ${what}`],
  "typed-key-long": ["typed-answer", (key) => `Would every player who knows the answer type exactly "${key}"?`],
};

/** True for a finding that keeps a hunt from passing until someone has looked. */
export function needsReader({ rule, severity }: Finding): boolean {
  return severity === "info" && rule in DOUBTS;
}

export function questionsForJudge(hunt: HuntDraft, findings: readonly Finding[]): JudgeQuestion[] {
  const fromFindings = findings.filter(needsReader).map(({ rule, stopIndex, measured }): JudgeQuestion => {
    const [id, ask] = DOUBTS[rule];
    return { id, stopIndex, question: ask(measured) };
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
