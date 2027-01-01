"use client";

import { useState, type ReactNode } from "react";
import { Lightbulb, MapPin, Navigation } from "lucide-react";
import ChallengeInput from "@/components/play/challenge-input";
import { ChallengeHeading } from "@/components/play/challenge/challenge-heading";
import { ClueCard } from "@/components/play/clue-card";
import { StopSafetyNote } from "@/components/play/safety-tips";
import { PrimerContent } from "@/components/play/steps/primer-content";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { clueHintsOf, tryAnswer, type TryResult } from "@/lib/hunts/workspace/preview";
import type { HuntFields, Stop } from "@/lib/hunts/workspace/types";
import { MAX_HINT_LEVEL } from "@/lib/play/challenge-hints";
import { NAVIGATION_HELP_PLAY_NOTES, navigationAids } from "@/lib/play/navigation-help";
import type { Find } from "@/lib/play/play-types";
import type { StopHints } from "@/lib/play/use-stop-hints";

/**
 * The screens inside the preview's phone.
 *
 * The clue card, safety note, primer text, challenge heading and every
 * challenge input are the play screen's own. The sheets and buttons around
 * them are drawn here, because the originals carry a play session: location,
 * sending answers, paying for hints, reporting a problem.
 */

const nothing = async () => {};

/** A play step's sheet, without taking keyboard focus from the builder. */
function Sheet({ label, top, children }: { label: string; top: string; children: ReactNode }) {
  return (
    <BottomSheet modal={false} label={label} top={top} className="z-[5] overflow-y-auto text-ink">
      {children}
    </BottomSheet>
  );
}

export function PrimerScreen({ find, stopNumber, onNext }: { find: Find; stopNumber: number; onNext: () => void }) {
  if (!find.primers) return null;
  return (
    <Sheet label={`Stop ${stopNumber}: before you start`} top="max(88px, 18%)">
      <span className="text-sm font-bold uppercase tracking-[0.04em] text-juniper-deep">Stop {stopNumber} · Before you start</span>
      <h2 className="m-0 font-[family-name:var(--font-display)] text-[26px] font-semibold leading-[1.2]">{find.primers.title}</h2>
      <div className="text-lg [&_li]:text-lg [&_p]:text-lg [&_p]:text-ink [&_ul]:text-ink">
        <PrimerContent content={find.primers.content} />
      </div>
      <div className="min-h-2 flex-1" />
      <Button size="xl" block onClick={onNext}>I&apos;m ready</Button>
    </Sheet>
  );
}

/** The clue hints as the clue card expects them, from the draft instead of the server. */
function shownHints(stop: Stop, level: number, unavailable: boolean): StopHints {
  const hints = clueHintsOf(stop);
  const shown = Math.min(level, hints.length);
  return {
    clueHintText: hints[shown - 1] ?? "", clueHintLevel: shown, clueHintTotal: hints.length, clueHintsUnavailable: unavailable,
    canRequestClueHint: !unavailable && shown < hints.length, requestClueHint: nothing,
    hintText: "", hintLevel: 0, hintRated: false, requestHint: nothing, rateHint: nothing, resetHints: () => {},
  };
}

interface ClueScreenProps {
  stop: Stop;
  find: Find;
  hunt: HuntFields;
  /** On the way there: the safety note shows, and the button checks in. */
  walking: boolean;
  hintLevel: number;
  /** A hint was asked for and there are none. */
  hintsUnavailable: boolean;
  onNext: () => void;
}

export function ClueScreen({ stop, find, hunt, walking, hintLevel, hintsUnavailable, onNext }: ClueScreenProps) {
  const aids = navigationAids(hunt.navigationHelp);
  return (
    <>
      <p className="absolute inset-x-8 top-[92px] m-0 text-center text-sm font-medium text-ink">
        {aids.map ? "Players see a map here with this stop on it, and a hot/cold meter." : NAVIGATION_HELP_PLAY_NOTES[hunt.navigationHelp]}
      </p>
      <div className="absolute inset-x-4 bottom-4 z-10 flex max-h-[calc(100%-150px)] flex-col gap-3">
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain rounded-[20px]">
          {walking && find.locations?.safety_notes?.trim() && (
            <div className="rounded-2xl bg-white [&>div]:mb-0">
              <StopSafetyNote notes={find.locations.safety_notes} />
            </div>
          )}
          <ClueCard clue={find.clue_text} placeName={find.locations?.name ?? null} hints={shownHints(stop, hintLevel, hintsUnavailable)} showSafetyReminder={walking} />
        </div>
        <Button size="xl" block elevated onClick={onNext} className="shrink-0">
          {walking ? (
            <><MapPin className="h-[22px] w-[22px]" strokeWidth={2.4} aria-hidden="true" />I&apos;m here</>
          ) : (
            <><Navigation className="h-[22px] w-[22px]" strokeWidth={2.4} aria-hidden="true" />Start navigating</>
          )}
        </Button>
      </div>
    </>
  );
}

const RESULT_TEXT: Record<TryResult, [title: string, detail: string]> = {
  right: ["That's right.", "A player would finish this stop here."],
  partly: ["Partly right.", "It earns some of the points, but it isn't the full answer."],
  wrong: ["That isn't the answer.", "A player would be told to try again, if they have tries left."],
  any: ["Any answer finishes this stop.", "This challenge has no right or wrong answer."],
  "no-key": ["Anything counts right now.", "Mark the right answer in the editor first."],
};

function Result({ result }: { result: TryResult }) {
  const [title, detail] = RESULT_TEXT[result];
  const edge = result === "right" ? "border-juniper" : result === "wrong" ? "border-[#9A3412]" : "border-link";
  return (
    // Below a long challenge it would land out of sight, so it scrolls itself into view.
    <div ref={(el) => el?.scrollIntoView({ block: "nearest" })} className={`scroll-mb-5 rounded-2xl border-l-4 bg-white p-4 ${edge}`}>
      <p className="m-0 text-base font-bold">{title}</p>
      <p className="m-0 mt-1 text-base">{detail}</p>
    </div>
  );
}

/** The challenge's own hints, where an imported hunt has them. Without one, the game gives a general nudge. */
function ChallengeHints({ hints }: { hints: readonly string[] }) {
  const [level, setLevel] = useState(0);
  return (
    <>
      {level > 0 && (
        <p role="status" className="m-0 rounded-2xl bg-sky-tint p-4 text-base">
          <strong>Hint (Level {level}):</strong> {hints[level - 1] || "Players get a general nudge here, because this challenge has no hint of its own."}
        </p>
      )}
      <Button variant="secondary" size="lg" block onClick={() => setLevel(level + 1)} disabled={level >= MAX_HINT_LEVEL} className="shrink-0">
        <Lightbulb className="h-5 w-5" aria-hidden="true" />
        {level === 0 ? "Need a hint?" : level < MAX_HINT_LEVEL ? `Get more help (Level ${level + 1})` : "No more hints available"}
      </Button>
    </>
  );
}

export function ChallengeScreen({ stop, find, stopNumber }: { stop: Stop; find: Find; stopNumber: number }) {
  const { tasks } = find;
  return (
    <Sheet label={`Stop ${stopNumber} challenge`} top="max(88px, 18%)">
      {tasks ? (
        // A changed challenge (an undo) starts over, so an old answer is never graded against it.
        <TryChallenge key={JSON.stringify(tasks)} stop={stop} task={tasks} stopNumber={stopNumber} />
      ) : (
        <p className="m-0 text-lg">This stop has no challenge yet.</p>
      )}
    </Sheet>
  );
}

function TryChallenge({ stop, task, stopNumber }: { stop: Stop; task: NonNullable<Find["tasks"]>; stopNumber: number }) {
  const { challenge_type: type, title, content } = task;
  const [answer, setAnswer] = useState("");
  const [tried, setTried] = useState<{ answer: string; result: TryResult } | null>(null);
  const spoken = type === "audio_response";
  const hints = Array.isArray(content.hints) ? content.hints.map(String) : [];
  return (
    <>
      <ChallengeHeading stopNumber={stopNumber} type={type} title={title} content={content} />
      <ChallengeInput
        challengeType={type}
        content={content}
        answer={answer}
        onAnswerChange={setAnswer}
        onSubmit={() => answer.trim() && setTried({ answer, result: tryAnswer(stop, answer) })}
        // Recording would ask for the microphone and then upload, so it is shown switched off.
        disabled={spoken}
        showQuestion={!content.question && !content.text}
      />
      <div role="status" className="empty:hidden">
        {spoken && <p className="m-0 text-base">Recording is off in the preview. Any recording finishes this stop.</p>}
        {tried && tried.answer === answer && <Result key={tried.answer} result={tried.result} />}
      </div>
      <ChallengeHints hints={hints} />
    </>
  );
}
