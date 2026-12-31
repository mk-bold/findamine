"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { Check } from "@/lib/hunts/workspace/checks";
import type { Draft, SavedHunt } from "@/lib/hunts/workspace/types";

type Checker = typeof import("@/lib/hunts/workspace/checks").draftChecks;

/** The "to fix" list for the draft. The checker is its own chunk, and runs after typing has been painted. */
export function useChecks(draft: Draft, saved: SavedHunt): Check[] | null {
  const [checker, setChecker] = useState<{ run: Checker } | null>(null);
  const later = useDeferredValue(draft);
  useEffect(() => {
    let live = true;
    import("@/lib/hunts/workspace/checks")
      .then((m) => live && setChecker({ run: m.draftChecks }))
      // Offline before it loaded: the list stays "Checking"; saving and editing don't depend on it.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => (checker ? checker.run(later, saved) : null), [checker, later, saved]);
}
