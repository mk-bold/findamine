import type { Place, PlacePack } from "@/lib/hunts/places/place-pack";
import type { HazardFlag } from "@/lib/safety/hazards";
import type { TargetAudience } from "@/lib/types/enums";

/** The kinds of challenge a plan uses. The untried kinds stay out until players have tried them. */
export type PlannedChallengeType =
  | "multiple_choice"
  | "numeric_entry"
  | "sorting_ordering"
  | "photo_observation"
  | "short_text"
  | "creative_writing";

export interface PlanRequest {
  seed: number;
  stops: number;
  minutes: number;
  audience: TargetAudience;
  /** Place ids. */
  start: string | null;
  exclude: readonly string[];
  /** Places the pack puts on hold that may be used anyway. */
  include: readonly string[];
}

export type Fact = Place["facts"][number];
export type OddDetail = Place["oddDetails"][number];
export type Sight = Place["visibleThings"][number];

/**
 * Where the graded answer comes from. It is always a fact in the pack, never
 * something to see: the pack doesn't hold the answers to those.
 */
export type AnswerSource =
  /** Nothing is graded; any real answer counts. */
  | { kind: "open" }
  /** The answer is this number, stated in the fact. */
  | { kind: "number"; factId: string; value: number }
  /** The answer is words from this fact. `position` is where the right option goes, from zero. */
  | { kind: "words"; factId: string; position: number }
  /** Oldest first. `shown` is the order players first see them in, as indexes into `events`. */
  | { kind: "order"; events: Array<{ factId: string; year: number }>; shown: number[] };

/** Something for the writer to fill in. `field` is its key in the writing (fill.ts). */
export interface WriteSlot {
  field: string;
  ask: string;
}

export interface PlannedStop {
  number: number;
  placeId: string;
  standAt: string;
  /** Straight line plus the checker's 30%. 0 for the first stop. */
  walkFromPreviousM: number;
  /** Which way to walk from the stop before; null for the first stop. */
  direction: string | null;
  onSite: boolean;
  oddDetail: string;
  /** Everything the writer may state as true at this stop. */
  facts: Array<Pick<Fact, "id" | "text" | "confidence" | "note">>;
  sight: Pick<Sight, "text" | "action" | "needsWalk" | "note"> | null;
  answer: AnswerSource;
  sensitivity: Place["access"]["sensitivity"];
  accessNotes: string;
  avoid: string[];
  /** What a person has to confirm at the place before this stop can go live. */
  walkChecks: string[];
  write: WriteSlot[];
  /** The parts of the hunt file that are already decided, with the file's own keys. */
  file: {
    place: string;
    aliases: string[];
    lat: number;
    lng: number;
    radius: number;
    hazard_flags: HazardFlag[];
    safety?: string;
    type: PlannedChallengeType;
    fact_sources: Array<{ url: string; fact: string }>;
  };
}

export interface PlannedHunt {
  planVersion: 1;
  /** The hunt file's key: the same for the same plan, and different for any other. */
  key: string;
  packId: string;
  /** Repeat this request to get this plan again. */
  request: PlanRequest;
  region: string;
  /** From the checker's own time model. This is what players should be told. */
  minutes: number;
  walkM: number;
  /** Stop numbers whose challenge needs the player there. */
  onSiteStops: number[];
  /** Earlier stops the last one should bring back. */
  callBackTo: number[];
  stops: PlannedStop[];
  write: WriteSlot[];
  rules: string[];
  /** Gone, moved or closed: the story must not send anyone to these. */
  doNotMention: Array<{ name: string; reason: string }>;
  /** Credits that must stay with the pins. */
  attribution: PlacePack["attribution"];
}

export type PlanResult = { ok: true; plans: PlannedHunt[] } | { ok: false; error: string };
