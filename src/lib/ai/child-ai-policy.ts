/**
 * Child accounts (under 13) never have their own words sent to an AI model.
 * Routes that would put learner-written text into a prompt check this first
 * and answer from a fixed template instead. Teacher-written content (clues,
 * task text) can still go to the model, because it carries nothing the child
 * wrote.
 */

export function sendsLearnerTextToAi(role: string | null | undefined): boolean {
  return role !== "child";
}

export type Feedback = { main: string; explanation: string; nextSteps: string };

/** The fixed feedback used when no AI call is made. */
export function templateFeedback(isCorrect: boolean): Feedback {
  return {
    main: isCorrect ? "Great work!" : "Good effort! Keep trying.",
    explanation: isCorrect ? "Your approach worked well." : "Every attempt helps you learn.",
    nextSteps: isCorrect ? "On to the next stop!" : "Try a different approach.",
  };
}
