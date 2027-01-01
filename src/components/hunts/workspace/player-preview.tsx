"use client";

import { useRef, useState } from "react";
import { Lightbulb } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { ProgressSegments } from "@/components/ui/progress";
import { HINT_COSTS, readScoringVersion } from "@/lib/hunts/scoring-version";
import { clueHintsOf, previewFind, previewSteps, type PreviewStep } from "@/lib/hunts/workspace/preview";
import type { HuntFields, Stop } from "@/lib/hunts/workspace/types";
import { cn } from "@/lib/utils/cn";
import { OUTLINE_BUTTON_CLASS } from "./fields";
import { ChallengeScreen, ClueScreen, PrimerScreen } from "./preview-screens";

const STEP_LABELS: Record<PreviewStep, string> = { primer: "Primer", clue: "Clue", walk: "On the way", challenge: "Challenge" };

interface PlayerPreviewProps {
  stops: readonly Stop[];
  index: number;
  hunt: HuntFields;
  metadata: Record<string, unknown>;
  onGo: (index: number) => void;
  onClose: () => void;
}

/** What a player sees at the selected stop, drawn from the draft on screen. Nothing in here saves or sends anything. */
export function PlayerPreview({ stops, index, hunt, metadata, onGo, onClose }: PlayerPreviewProps) {
  const stop = stops[index];
  const first = index === 0;
  const last = index === stops.length - 1;
  return (
    <div className="flex flex-col items-center gap-3 lg:h-full">
      <div className="flex w-full items-center justify-between gap-3 lg:justify-center">
        <h2 id="stop-editor-title" tabIndex={-1} className="m-0 scroll-mt-[calc(var(--fm-header-h)+20px)] text-sm font-medium text-themed-muted">What a player sees at stop {index + 1}</h2>
        <button type="button" onClick={onClose} className={cn(OUTLINE_BUTTON_CLASS, "lg:hidden")}>Back to editing</button>
      </div>
      <Phone key={stop.id} stop={stop} index={index} total={stops.length} hunt={hunt} metadata={metadata} />
      {/* aria-disabled, so reaching an end doesn't drop keyboard focus. */}
      <div className="flex shrink-0 gap-2.5">
        <button type="button" aria-disabled={first} onClick={() => !first && onGo(index - 1)} className={cn(OUTLINE_BUTTON_CLASS, "aria-disabled:cursor-default aria-disabled:text-themed-muted aria-disabled:opacity-60")}>Previous stop</button>
        <button type="button" aria-disabled={last} onClick={() => !last && onGo(index + 1)} className={cn(OUTLINE_BUTTON_CLASS, "aria-disabled:cursor-default aria-disabled:text-themed-muted aria-disabled:opacity-60")}>Next stop</button>
      </div>
    </div>
  );
}

interface PhoneProps extends Pick<PlayerPreviewProps, "hunt" | "metadata" | "index"> {
  stop: Stop;
  total: number;
}

function Phone({ stop, index, total, hunt, metadata }: PhoneProps) {
  const find = previewFind(stop, index, hunt);
  const steps = previewSteps(find);
  const [picked, setPicked] = useState<PreviewStep>(steps[0]);
  // A primer that was just undone takes its screen with it.
  const step = steps.includes(picked) ? picked : steps[0];
  const [hintLevel, setHintLevel] = useState(0);
  const [askedForNone, setAskedForNone] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const hintCount = clueHintsOf(stop).length;
  const hintsUnavailable = askedForNone && hintCount === 0;
  const canAsk = !hintsUnavailable && (hintLevel < hintCount || hintCount === 0);

  /** Moves on from a button inside the phone, which is about to go: keep focus in the phone. */
  const moveOn = (to: PreviewStep) => {
    setPicked(to);
    screen.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div role="group" aria-label="Steps at this stop" className="flex max-w-full shrink-0 flex-wrap justify-center gap-1 rounded-2xl bg-themed-border/60 p-1">
        {steps.map((s) => (
          <button
            key={s}
            type="button"
            aria-current={s === step ? "step" : undefined}
            onClick={() => setPicked(s)}
            className={cn("min-h-11 rounded-xl px-3 text-sm font-semibold text-themed-text transition-colors duration-150", s === step ? "bg-surface shadow-sm" : "hover:bg-surface/60")}
          >
            {STEP_LABELS[s]}
          </button>
        ))}
      </div>
      <div
        ref={screen}
        role="group"
        tabIndex={-1}
        aria-label={`Phone, ${STEP_LABELS[step].toLowerCase()} screen`}
        className={cn(
          "relative isolate h-[clamp(480px,calc(100dvh-290px),700px)] w-full max-w-[390px] overflow-hidden rounded-[34px] border-8 border-ink bg-map-ground text-ink",
          "max-sm:w-[calc(100%+2.5rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-x-0 max-sm:border-y-4 lg:h-auto lg:min-h-[540px] lg:max-h-[760px] lg:flex-1"
        )}
      >
        <MapGround />
        <Hud
          stopNumber={index + 1}
          total={total}
          allAtOnce={hunt.clueDelivery === "all_at_once"}
          hint={step === "clue" || step === "walk" ? { canAsk, cost: HINT_COSTS[readScoringVersion(metadata)].clue } : null}
          onHint={() => (hintCount === 0 ? setAskedForNone(true) : setHintLevel(Math.min(hintLevel, hintCount) + 1))}
        />
        {step === "primer" && <PrimerScreen find={find} stopNumber={index + 1} onNext={() => moveOn("clue")} />}
        {(step === "clue" || step === "walk") && (
          <ClueScreen
            stop={stop}
            find={find}
            hunt={hunt}
            walking={step === "walk"}
            hintLevel={hintLevel}
            hintsUnavailable={hintsUnavailable}
            onNext={() => moveOn(step === "walk" ? "challenge" : "walk")}
          />
        )}
        {step === "challenge" && <ChallengeScreen stop={stop} find={find} stopNumber={index + 1} />}
      </div>
    </>
  );
}

/** Stands in for the player's map: a second live map would cost a load and show nothing new. */
function MapGround() {
  return (
    <svg viewBox="0 0 100 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 h-full w-full">
      <path d="M0 62H100M0 128H100M24 0V180M74 0V180M0 96H74M48 62V128" fill="none" stroke="#FFFFFF" strokeWidth="2.4" />
    </svg>
  );
}

interface HudProps {
  stopNumber: number;
  total: number;
  allAtOnce: boolean;
  /** Null on the screens without a clue hint. */
  hint: { canAsk: boolean; cost: number } | null;
  onHint: () => void;
}

/** The play screen's top bar, less Pause and the More menu, which act on a real session. */
function Hud({ stopNumber, total, allAtOnce, hint, onHint }: HudProps) {
  return (
    <div className="absolute inset-x-4 top-3 z-10 flex items-center gap-2.5">
      <div className="flex h-[52px] min-w-0 flex-1 flex-col justify-center gap-1.5 rounded-full bg-white px-[18px] text-ink shadow-raised">
        <span className="truncate text-sm font-bold tabular-nums">{allAtOnce ? `All clues · 0 of ${total} found` : `Stop ${stopNumber} of ${total}`}</span>
        <ProgressSegments total={total} done={allAtOnce ? 0 : stopNumber - 1} current={stopNumber} height={5} className="gap-[3px]" />
      </div>
      {hint && (
        <IconButton
          label={hint.canAsk ? `Get a clue hint (costs ${hint.cost} points)` : "No more clue hints for this stop"}
          tone="floating"
          size="lg"
          aria-disabled={!hint.canAsk}
          onClick={() => hint.canAsk && onHint()}
          className="bg-white text-ink aria-disabled:cursor-not-allowed aria-disabled:text-themed-muted aria-disabled:opacity-70"
        >
          <Lightbulb className="h-[22px] w-[22px]" strokeWidth={2.2} aria-hidden="true" />
          {hint.canAsk && (
            <span aria-hidden="true" className="absolute -right-1 -top-1 rounded-full bg-ink px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums text-white">−{hint.cost}</span>
          )}
        </IconButton>
      )}
    </div>
  );
}
