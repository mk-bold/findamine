import type { HazardFlag } from "@/lib/safety/hazards";
import type { ChallengeType, IdentityMode, PlayMode, TargetAudience } from "@/lib/types/enums";

/**
 * What the workspace edits (a Draft) and what it last heard from the server (a
 * SavedHunt). Everything here is plain data and never mutated.
 *
 * A stop is saved in four parts, because the database keeps them in four
 * places: the place, the challenge and the primer each have their own row,
 * and the clue and hints sit on the stop itself. Copies of a hunt share those
 * rows, so a changed part is always saved as a new row.
 */

export interface PlacePart {
  name: string;
  lat: number | null;
  lng: number | null;
  /** Null while the box is empty. */
  radius: number | null;
  safetyNotes: string;
  hazardFlags: HazardFlag[];
  /** Columns this editor doesn't show, carried over when the place is replaced. */
  extra: Record<string, unknown>;
}

export interface CluePart {
  clue: string;
  /** Always at least three boxes; empty ones aren't stored. */
  hints: string[];
}

export interface ChallengePart {
  /** Set when the stop uses a shared library challenge, which can't be edited. */
  libraryTaskId: string | null;
  type: ChallengeType;
  /** Empty means "none given": the question then stands in for it. */
  title: string;
  question: string;
  options: string[];
  /** Which option is right. An index, so two boxes that briefly match don't swap the answer. */
  correctOption: number | null;
  /** In the right order. */
  items: string[];
  /** Typed answer for the other kinds; empty means any answer counts. */
  answer: string;
  /** Stored content this editor doesn't show (hints and so on), used while the kind stays `extraType`. */
  extra: Record<string, unknown>;
  extraType: ChallengeType | null;
  /** Columns carried over when the challenge is replaced. */
  carried: Record<string, unknown>;
}

export interface PrimerPart {
  title: string;
  text: string;
  extra: Record<string, unknown>;
  carried: Record<string, unknown>;
}

export interface StopParts {
  place: PlacePart;
  clue: CluePart;
  challenge: ChallengePart;
  primer: PrimerPart;
}
export type PartName = keyof StopParts;
export const PART_NAMES = ["place", "clue", "challenge", "primer"] as const satisfies readonly PartName[];

export interface Stop extends StopParts {
  id: string;
}

export interface HuntFields {
  title: string;
  description: string;
  audience: TargetAudience;
  playMode: PlayMode;
  identityMode: IdentityMode;
  minutes: number | null;
  clueDelivery: "all_at_once" | "fixed_order" | "assigned_order" | "random_order";
  navigationHelp: "easy" | "medium" | "hard";
}
export type HuntFieldName = keyof HuntFields;
export const HUNT_FIELD_NAMES = [
  "title", "description", "audience", "playMode", "identityMode", "minutes", "clueDelivery", "navigationHelp",
] as const satisfies readonly HuntFieldName[];

export interface Draft {
  hunt: HuntFields;
  stops: Stop[];
}

export interface SavedStop {
  value: Stop;
  /** finds.updated_at as the server sent it: the version a change is based on. */
  version: string;
  metadata: Record<string, unknown>;
}

export interface SavedHunt {
  id: string;
  version: string;
  hunt: HuntFields;
  metadata: Record<string, unknown>;
  center: { lat: number; lng: number } | null;
  stops: SavedStop[];
  /** "draft" is the only status the workspace edits. */
  status: string;
  canBuild: boolean;
  /** Stops can't be added, removed or reordered (a played study or scheduled hunt). */
  stopsFrozen: boolean;
  /** Clue order and map help can't change (the hunt has been played). */
  settingsLocked: boolean;
}
