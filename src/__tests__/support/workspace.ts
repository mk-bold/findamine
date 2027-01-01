import { newStop } from "@/lib/hunts/workspace/parts";
import type { Draft, SavedHunt, SavedStop, Stop, StopParts } from "@/lib/hunts/workspace/types";

/** Invented hunts for the workspace tests. */

export function stop(id: string, parts: { [K in keyof StopParts]?: Partial<StopParts[K]> } = {}): Stop {
  const blank = newStop(id, 40.25, -111.65, `Place ${id}`);
  return {
    id,
    place: { ...blank.place, ...parts.place },
    clue: { ...blank.clue, ...parts.clue },
    challenge: { ...blank.challenge, ...parts.challenge },
    primer: { ...blank.primer, ...parts.primer },
  };
}

export function savedHunt(stops: Stop[], over: Partial<SavedHunt> = {}): SavedHunt {
  return {
    id: "hunt",
    version: "h1",
    hunt: {
      title: "A hunt", description: "", audience: "adults", playMode: "solo", identityMode: "codename_assigned",
      minutes: null, clueDelivery: "fixed_order", navigationHelp: "easy",
    },
    metadata: {},
    center: null,
    stops: stops.map((value): SavedStop => ({ value, version: "v1", metadata: {} })),
    status: "draft",
    canBuild: true,
    stopsFrozen: false,
    settingsLocked: false,
    ...over,
  };
}

export const draftOf = (saved: SavedHunt): Draft => ({ hunt: saved.hunt, stops: saved.stops.map((s) => s.value) });
export const idsOf = (draft: Draft): string[] => draft.stops.map((s) => s.id);
