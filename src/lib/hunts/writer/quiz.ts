import type { PlannedStop } from "@/lib/hunts/planner";
import { numericAnswer } from "@/lib/hunts/quality/numbers";
import type { ChallengeAnswer, QuizAnswer } from "./types";

/** What is wrong with a graded question, going by somebody who tried to answer it. Null when it is sound. */
export function quizProblem({ answer }: PlannedStop, { correct_answer: right = "" }: ChallengeAnswer, { pick, because, also_right: others }: QuizAnswer): string | null {
  const same = (a: string) => (answer.kind === "number" ? numericAnswer(a) === answer.value : a.trim().toLowerCase() === right.trim().toLowerCase());
  const key = answer.kind === "number" ? String(answer.value) : right;
  if (!same(pick)) return `The right answer is "${key}", but a careful reader chose "${pick}": ${because} Make the primer and the question lead to one answer only.`;
  const rivals = others.filter((o) => !same(o));
  return rivals.length > 0 ? `A careful reader said "${rivals.join('" and "')}" could be argued for too. Change those wrong answers so that the primer rules them out.` : null;
}
