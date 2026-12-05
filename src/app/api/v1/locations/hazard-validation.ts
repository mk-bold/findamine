import { ApiError } from "@/lib/utils/api-auth";
import {
  HAZARD_LABELS,
  flagsMissingNote,
  normalizeHazardFlags,
  type HazardFlag,
} from "@/lib/safety/hazards";
import { checkStopLocationOsm, type OsmCheckOptions } from "@/lib/safety/osm-stop-check";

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

/**
 * Checks `(lat, lng)` against OpenStreetMap: blocks pins on rail lines or
 * highways, and requires a safety note when near water, school grounds, or
 * homes. Fails open if Overpass is unreachable.
 */
export async function assertOsmLocationSafe(
  lat: number,
  lng: number,
  notes: string | null | undefined,
  options?: OsmCheckOptions
): Promise<void> {
  const osm = await checkStopLocationOsm(lat, lng, options);
  if (osm.blocked && osm.blocks.length > 0) {
    throw new ApiError(400, osm.blocks[0].message);
  }
  const hasNote = typeof notes === "string" && notes.trim().length > 0;
  if (osm.warnings.length > 0 && !hasNote) {
    throw new ApiError(400, osm.warnings[0].message);
  }
}
