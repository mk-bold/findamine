import { ApiError } from "@/lib/utils/api-auth";
import {
  HAZARD_LABELS,
  flagsMissingNote,
  normalizeHazardFlags,
  type HazardFlag,
} from "@/lib/safety/hazards";

/**
 * Stop hazard flags (plan 7.4) as sent by the stop editor. Undefined when the
 * request leaves them out, so an update can tell "not sent" from "cleared".
 * Unknown flags are dropped. Anything other than a list (or null) is refused.
 */
export function parseHazardFlags(value: unknown): HazardFlag[] | undefined {
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (!Array.isArray(value)) throw new ApiError(400, "hazard_flags must be a list of flags.");
  return normalizeHazardFlags(value);
}

/** Refuse flags that need a safety note when the stop has none. */
export function assertNoteForFlags(flags: ReadonlyArray<HazardFlag>, notes: string | null | undefined): void {
  const missing = flagsMissingNote(flags, notes);
  if (missing.length === 0) return;
  const labels = missing.map((flag) => HAZARD_LABELS[flag]).join(", ");
  throw new ApiError(
    400,
    `Add a safety note for this stop. It is marked: ${labels}. Players read the note on the way, so they know what to watch for.`
  );
}

/** Create: the flags to store, after both checks. */
export function readHazardFields(value: unknown, notes: string | null | undefined): HazardFlag[] {
  const flags = parseHazardFlags(value) ?? [];
  assertNoteForFlags(flags, notes);
  return flags;
}
