"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { DraftReport } from "@/lib/hunts/workspace/checks";
import type { Draft, SavedHunt } from "@/lib/hunts/workspace/types";

type Checker = typeof import("@/lib/hunts/workspace/checks").draftReport;

/** How long typing has to pause before the hunt is checked again. */
export const CHECK_DELAY_MS = 300;

const sameStops = (a: Draft, b: Draft): boolean => a.stops.length === b.stops.length && a.stops.every((s, i) => s.id === b.stops[i].id);

/** The draft as it was at the last pause in typing. An added, removed or moved stop counts straight away. */
function useSettled(draft: Draft): Draft {
  const [settled, setSettled] = useState(draft);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(draft), CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  return sameStops(settled, draft) ? settled : draft;
}

/** The to-fix list and the quality advice, from one run of the checker. The checker is its own chunk. */
export function useChecks(draft: Draft, saved: SavedHunt): DraftReport | null {
  const [checker, setChecker] = useState<{ run: Checker } | null>(null);
  const later = useDeferredValue(useSettled(draft));
  const { stops, metadata } = saved;
  useEffect(() => {
    let live = true;
    import("@/lib/hunts/workspace/checks")
      .then((m) => live && setChecker({ run: m.draftReport }))
      // Offline before it loaded: the list stays "Checking"; saving and editing don't depend on it.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => (checker ? checker.run(later, { stops, metadata }) : null), [checker, later, stops, metadata]);
}
