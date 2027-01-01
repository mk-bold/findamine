"use client";

import type { ReactNode } from "react";
import { Lightbulb, ThumbsDown, ThumbsUp } from "lucide-react";
import ChallengeInput from "@/components/play/challenge-input";
import { ChallengeHeading } from "@/components/play/challenge/challenge-heading";
import { PlaySheet } from "@/components/play/play-sheet";
import { Button } from "@/components/ui/button";
import { ReportProblem } from "@/components/play/report-problem";
import { questionOf } from "@/components/play/challenge/types";
import type { StopFlow } from "@/lib/play/use-stop-flow";
import { attemptStatus, maxAttemptsForMode } from "@/lib/hunts/attempt-limits";
import type { Find } from "@/lib/play/play-types";

const RATE_CLASS =
  "inline-flex h-12 w-12 items-center justify-center rounded-xl border border-themed-border bg-white text-ink transition-colors hover:bg-themed-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

interface ChallengeSheetProps {
  huntId: string | undefined;
  stopNumber: number;
  find: Find | undefined;
  flow: StopFlow;
  /** Error banner for this stop, shown inside the sheet, next to the step it is about. */
  errorSlot?: ReactNode;
}

/** The stop's challenge, in a bottom sheet over the map so the player keeps their place. */
export function ChallengeSheet({ huntId, stopNumber, find, flow, errorSlot }: ChallengeSheetProps) {
  const { hints, feedback, canRetry, answer, setAnswer, handleSubmitAnswer, submitting } = flow;
  // "Attempt 2 of 5", "1 try left", and a heads-up before the last try.
  const tries = attemptStatus(flow.attempt ?? 0, flow.maxAttempts ?? maxAttemptsForMode("standard"));
  const type = find?.tasks?.challenge_type || "short_text";
  const content = find?.tasks?.content || {};
  const question = questionOf(content);

  // Medium and Hard hunts: the challenge arrives only once the player has. An
  // empty answer box here would let them answer a question they can't see.
  if (find?.challenge_pending) {
    return (
      <PlaySheet label={`Stop ${stopNumber} challenge`} topDvh={24}>
        {errorSlot}
        <p role="status" className="text-base">Loading your challenge...</p>
        <Button variant="secondary" size="lg" block onClick={() => void flow.loadChallenge()}>
          Try again
        </Button>
      </PlaySheet>
    );
  }

  return (
    <PlaySheet label={`Stop ${stopNumber} challenge`} topDvh={24}>
      {errorSlot}
      <ChallengeHeading stopNumber={stopNumber} type={type} title={find?.tasks?.title || ""} content={content} />

      {hints.hintText && (
        <div className="rounded-2xl bg-sky-tint p-4">
          <p className="text-base">
            <strong>Hint (Level {hints.hintLevel}):</strong> {hints.hintText}
          </p>
          {!hints.hintRated ? (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-base" id="hint-helpful-label">Was this helpful?</span>
              <button aria-label="Hint was helpful" aria-describedby="hint-helpful-label" onClick={() => hints.rateHint(1)} className={RATE_CLASS}>
                <ThumbsUp className="h-5 w-5" aria-hidden="true" />
              </button>
              <button aria-label="Hint was not helpful" aria-describedby="hint-helpful-label" onClick={() => hints.rateHint(-1)} className={RATE_CLASS}>
                <ThumbsDown className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="mt-1 text-base">Thanks for the feedback!</p>
          )}
        </div>
      )}

      {/* Feedback from the previous attempt: every miss shows, retry or not. */}
      {feedback && (
        <div
          role="status"
          className={`rounded-2xl border-l-4 bg-white p-4 ${
            feedback.type === "correct" ? "border-juniper" : feedback.type === "partial" ? "border-link" : "border-[#9A3412]"
          }`}
        >
          <p className="text-base font-bold">{feedback.main}</p>
          <p className="mt-1 text-base">{feedback.explanation}</p>
          {canRetry && tries.triesLeftText && (
            <p className="mt-2 text-base font-semibold">{tries.triesLeftText}</p>
          )}
        </div>
      )}

      {(tries.label || tries.warning) && (
        <div className="flex flex-col gap-0.5">
          {tries.label && <p className="text-sm font-bold uppercase tracking-[0.04em] text-ink">{tries.label}</p>}
          {tries.warning && <p className="text-base font-semibold text-[#9A3412]">{tries.warning}</p>}
        </div>
      )}

      <ChallengeInput
        challengeType={type}
        content={content}
        answer={answer}
        onAnswerChange={setAnswer}
        onSubmit={handleSubmitAnswer}
        // Locked while this stop's answer waits for signal: it sends on its own.
        disabled={submitting || flow.answerQueued}
        huntId={huntId}
        findId={find?.id}
        showQuestion={!question}
      />
      {submitting && (
        <p role="status" className="-mt-2 text-center text-base">Checking your answer...</p>
      )}

      <Button variant="secondary" size="lg" block onClick={hints.requestHint} disabled={hints.hintLevel >= 4}>
        <Lightbulb className="h-5 w-5" aria-hidden="true" />
        {hints.hintLevel === 0 ? "Need a hint?" : hints.hintLevel < 4 ? `Get more help (Level ${hints.hintLevel + 1})` : "No more hints available"}
      </Button>

      <ReportProblem key={find?.id} targetId={find?.id || String(huntId)} />
    </PlaySheet>
  );
}
