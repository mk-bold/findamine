/**
 * Which study survey the play screen offers right after a find (Mark,
 * 2026-12-02): Survey 2 as soon as the 3rd find opens it, Survey 3 as soon as
 * the 6th does. The schedule itself lives in qualtrics.ts; this only picks
 * what to show. Pure.
 */

import type { QualtricsWave } from "@/lib/research/qualtrics";

/** Surveys that open on finds, in the order they should be taken. */
export const FIND_OPENED_WAVES: readonly QualtricsWave[] = ["MID", "T2"];

export interface PromptCandidate {
  wave: QualtricsWave;
  status: string;
  url: string | null;
}

/**
 * The survey to offer now, or null.
 * - only Survey 2 or 3, open, with a link
 * - not one already opened on this device
 * - not right after "Later": it comes back after the next completed find
 * - Survey 2 before Survey 3 when both are open
 */
export function pickPromptWave<T extends PromptCandidate>(
  waves: readonly T[],
  launchedHere: ReadonlySet<string>,
  dismissedAtFinds: number | null,
  findsDone: number
): T | null {
  if (dismissedAtFinds !== null && findsDone <= dismissedAtFinds) return null;
  for (const key of FIND_OPENED_WAVES) {
    const w = waves.find((x) => x.wave === key);
    if (w && w.status === "open" && w.url && !launchedHere.has(w.wave)) return w;
  }
  return null;
}
