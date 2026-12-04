/**
 * Stop hazard flags (plan section 7.4), stored in locations.hazard_flags
 * (migration 093, which CHECKs the same list). A creator ticks them in the
 * stop editor; reviewers see them; the per-hunt briefing summarizes them
 * ("2 stops are near water"); an unlit stop makes the hunt daylight only.
 */

export const HAZARD_FLAGS = [
  "near_traffic",
  "near_water",
  "steep_or_uneven",
  "unlit_at_night",
  "limited_hours",
  "permission_obtained",
] as const;

export type HazardFlag = (typeof HAZARD_FLAGS)[number];

/** One line under "Location" in the stop editor, every time a creator adds or moves a stop. */
export const STOP_PLACEMENT_REMINDER =
  "Pick a public spot that is safe and legal to reach. No private homes, construction sites, rooftops, rail lines or water edges.";

export const HAZARD_LABELS: Record<HazardFlag, string> = {
  near_traffic: "Near traffic",
  near_water: "Near water",
  steep_or_uneven: "Steep or uneven ground",
  unlit_at_night: "Unlit at night",
  limited_hours: "Limited hours",
  permission_obtained: "Owner's permission obtained",
};

/** Flags that need a safety note, so players know what to watch for. */
export const NOTE_REQUIRED_FLAGS: ReadonlySet<HazardFlag> = new Set([
  "near_traffic",
  "near_water",
  "steep_or_uneven",
  "unlit_at_night",
  "limited_hours",
]);

/** Briefing phrases: "2 stops are near water". */
const BRIEFING_PHRASES: Partial<Record<HazardFlag, [singular: string, plural: string]>> = {
  near_traffic: ["is near traffic", "are near traffic"],
  near_water: ["is near water", "are near water"],
  steep_or_uneven: ["has steep or uneven ground", "have steep or uneven ground"],
  unlit_at_night: ["is unlit at night", "are unlit at night"],
  limited_hours: ["has limited hours", "have limited hours"],
};

export function isHazardFlag(value: unknown): value is HazardFlag {
  return typeof value === "string" && (HAZARD_FLAGS as readonly string[]).includes(value);
}

/** Known flags only, de-duplicated, in HAZARD_FLAGS order. Unknown values are dropped. */
export function normalizeHazardFlags(value: unknown): HazardFlag[] {
  if (!Array.isArray(value)) return [];
  const set = new Set(value.filter(isHazardFlag));
  return HAZARD_FLAGS.filter((flag) => set.has(flag));
}

/** The flags in `flags` that need a note when `notes` is empty; [] when all is well. */
export function flagsMissingNote(flags: ReadonlyArray<HazardFlag>, notes: string | null | undefined): HazardFlag[] {
  if (typeof notes === "string" && notes.trim()) return [];
  return flags.filter((flag) => NOTE_REQUIRED_FLAGS.has(flag));
}

export interface StopSafetyFacts {
  hazard_flags?: ReadonlyArray<string> | null;
  safety_notes?: string | null;
}

export interface HuntHazardSummary {
  /** Stops with a creator safety note. */
  stopsWithNotes: number;
  /** Count of stops per flag (permission_obtained left out). */
  flagCounts: Partial<Record<HazardFlag, number>>;
  /** Any stop unlit at night: the hunt counts as daylight only. */
  anyUnlit: boolean;
  /** Ready-to-show lines, e.g. "2 stops are near water." */
  lines: string[];
}

export function summarizeHazards(stops: ReadonlyArray<StopSafetyFacts>): HuntHazardSummary {
  const flagCounts: Partial<Record<HazardFlag, number>> = {};
  let stopsWithNotes = 0;
  for (const stop of stops) {
    if (typeof stop.safety_notes === "string" && stop.safety_notes.trim()) stopsWithNotes += 1;
    for (const flag of normalizeHazardFlags(stop.hazard_flags ?? [])) {
      if (flag === "permission_obtained") continue;
      flagCounts[flag] = (flagCounts[flag] ?? 0) + 1;
    }
  }
  const lines: string[] = [];
  for (const flag of HAZARD_FLAGS) {
    const n = flagCounts[flag];
    const phrase = BRIEFING_PHRASES[flag];
    if (!n || !phrase) continue;
    lines.push(n === 1 ? `1 stop ${phrase[0]}.` : `${n} stops ${phrase[1]}.`);
  }
  return { stopsWithNotes, flagCounts, anyUnlit: (flagCounts.unlit_at_night ?? 0) > 0, lines };
}
