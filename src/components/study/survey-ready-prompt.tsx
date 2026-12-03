"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { m } from "framer-motion";
import { useReducedMotion } from "@/lib/hooks/use-reduced-motion";
import { useStudySurveys } from "@/components/study/use-study-surveys";
import { pickPromptWave } from "@/lib/research/survey-prompt";

const LAUNCHED_KEY = "fm:survey-prompt-launched";

function readLaunched(code: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(`${LAUNCHED_KEY}:${code}`);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function writeLaunched(code: string, waves: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(`${LAUNCHED_KEY}:${code}`, JSON.stringify([...waves]));
  } catch {
    // Private mode or blocked storage: the card may show again, which is fine.
  }
}

/**
 * Offers a study participant Survey 2 right after the find that opens it (the
 * 3rd), and Survey 3 after the 6th, with the link on the card. Re-checks the
 * schedule after every completed find; renders nothing for non-participants.
 * `hold` keeps it out of the way while the celebration or the study's privacy
 * notice is on screen, so it never covers or competes with them. Neutral
 * wording only: nothing here mentions privacy.
 */
export function SurveyReadyPrompt({ findsDone, hold }: { findsDone: number; hold: boolean }) {
  const { state, openWave, reload } = useStudySurveys({ notify: true });
  const reducedMotion = useReducedMotion();
  const lastFinds = useRef(findsDone);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [launchTick, setLaunchTick] = useState(0);

  // The first check runs on mount; after that, once per newly completed find.
  useEffect(() => {
    if (findsDone > lastFinds.current) reload();
    lastFinds.current = findsDone;
  }, [findsDone, reload]);

  const code = state.kind === "enrolled" ? state.participantCode : null;
  const launched = useMemo(
    () => (code ? readLaunched(code) : new Set<string>()),
    // launchTick re-reads storage after a launch on this device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [code, launchTick]
  );

  // Only participants whose surveys open on finds; earlier enrollees keep the
  // day schedule and the study page, as before the find rule.
  if (state.kind !== "enrolled" || !state.findGated || hold) return null;
  const wave = pickPromptWave(state.waves, launched, dismissedAt, findsDone);
  if (!wave || !code) return null;

  function start() {
    if (!wave || !code) return;
    openWave(wave); // synchronous inside the tap, so the browser allows the new tab
    writeLaunched(code, new Set([...launched, wave.wave]));
    setLaunchTick((n) => n + 1);
  }

  return (
    <m.div
      role="status"
      aria-live="polite"
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0.15 : 0.25 }}
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-[56] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-lg"
    >
      <p className="text-sm font-semibold text-gray-900">{wave.title} is ready</p>
      <p className="mt-0.5 text-xs text-gray-600">
        It takes about {wave.minutes} minute{wave.minutes === 1 ? "" : "s"}. You can also open it later from Settings,
        Research participation.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={start}
          className="inline-flex min-h-11 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
        >
          Start survey
        </button>
        <button
          type="button"
          onClick={() => setDismissedAt(findsDone)}
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
        >
          Later
        </button>
      </div>
    </m.div>
  );
}
