import { DEFAULT_STOP_RADIUS_M, MAX_STOP_RADIUS_M, MIN_STOP_RADIUS_M } from "@/lib/play/arrival-check";
import { flagsMissingNote, HAZARD_LABELS } from "@/lib/safety/hazards";
import { challengeKind } from "./challenge-kinds";
import type { ChallengePart, CluePart, PartName, PlacePart, PrimerPart, Stop, StopParts } from "./types";

/**
 * The four parts of a stop: empty values, and how each is written to the API.
 * The written form doubles as the comparison: two values are the same edit
 * when they would store the same thing, so a trailing space or a blank option
 * box never counts as a change.
 */

export const HINT_BOXES = 3;
/** Stored when a pin has no name yet (the column can't be empty); shown as an empty box. */
export const UNNAMED_PLACE = "Unnamed place";
const DEFAULT_PRIMER_TITLE = "Read this first";

export function padHints(hints: readonly string[]): string[] {
  return [...hints, ...Array(Math.max(0, HINT_BOXES - hints.length)).fill("")];
}

export const emptyPlace = (): PlacePart => ({
  name: "", lat: null, lng: null, radius: DEFAULT_STOP_RADIUS_M, safetyNotes: "", hazardFlags: [], extra: {},
});
export const emptyClue = (): CluePart => ({ clue: "", hints: padHints([]) });
export const emptyChallenge = (): ChallengePart => ({
  libraryTaskId: null, type: "photo_observation", title: "", question: "", options: ["", "", ""], correctOption: null,
  items: ["", "", ""], answer: "", extra: {}, extraType: null, carried: {},
});
export const emptyPrimer = (): PrimerPart => ({ title: "", text: "", extra: {}, carried: {} });

export function newStop(id: string, lat: number | null, lng: number | null, name = ""): Stop {
  return { id, place: { ...emptyPlace(), lat, lng, name }, clue: emptyClue(), challenge: emptyChallenge(), primer: emptyPrimer() };
}

type Payload = Record<string, unknown>;
const filled = (values: readonly string[]) => values.map((v) => v.trim()).filter(Boolean);

function placePayload(p: PlacePart): Payload {
  return {
    ...p.extra,
    name: p.name.trim() || UNNAMED_PLACE,
    latitude: p.lat,
    longitude: p.lng,
    radius_meters: p.radius,
    safety_notes: p.safetyNotes.trim() || null,
    hazard_flags: p.hazardFlags,
  };
}

function challengeContent(c: ChallengePart): Payload {
  const base = { ...(c.extraType === c.type ? c.extra : {}), question: c.question.trim() };
  switch (challengeKind(c.type).answer) {
    case "options":
      return {
        ...base,
        options: filled(c.options),
        correct_answer: c.correctOption === null ? "" : (c.options[c.correctOption] ?? "").trim(),
      };
    case "order":
      return { ...base, items: filled(c.items), correct_order: filled(c.items) };
    case "none":
      return { ...base, correct_answer: null };
    default:
      return { ...base, correct_answer: c.answer.trim() || null };
  }
}

/** Null when nothing has been written, so an untouched stop gets no challenge row. */
function challengePayload(c: ChallengePart): Payload | null {
  if (c.libraryTaskId) return { library: c.libraryTaskId };
  const untouched = !c.title.trim() && !c.question.trim() && !c.answer.trim() && !filled(c.options).length && !filled(c.items).length;
  if (untouched && c.extraType === null && c.type === emptyChallenge().type) return null;
  return {
    // Description, subject and so on described the challenge as it was; they go with its kind.
    ...(c.extraType === c.type ? c.carried : {}),
    title: c.title.trim() || c.question.trim() || challengeKind(c.type).label,
    challenge_type: c.type,
    content: challengeContent(c),
  };
}

function primerPayload(p: PrimerPart): Payload | null {
  if (!p.title.trim() && !p.text.trim()) return null;
  return { ...p.carried, title: p.title.trim() || DEFAULT_PRIMER_TITLE, content: { ...p.extra, text: p.text.trim() } };
}

export function cluePayload(p: CluePart): Payload {
  return { clue_text: p.clue.trim(), clue_hints: filled(p.hints) };
}

const PAYLOADS: { [K in PartName]: (part: StopParts[K]) => Payload | null } = {
  place: placePayload,
  clue: cluePayload,
  challenge: challengePayload,
  primer: primerPayload,
};

export function partPayload<K extends PartName>(name: K, part: StopParts[K]): Payload | null {
  return PAYLOADS[name](part);
}

/** The same for two values exactly when they would store the same thing. */
export function partKey<K extends PartName>(name: K, stop: Pick<StopParts, K>): string {
  return stableJson(partPayload(name, stop[name]));
}

/** JSON with keys in one order. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );
}

/** Why a part can't be sent yet, in the writer's words. The server checks all of this again. */
export function partProblem(name: PartName, stop: StopParts): string | null {
  if (name !== "place") return null;
  const { lat, lng, radius, hazardFlags, safetyNotes } = stop.place;
  if (lat === null || lng === null) return "Put this stop on the map.";
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return "That position isn't a real place. Move the pin.";
  if (radius === null || radius < MIN_STOP_RADIUS_M || radius > MAX_STOP_RADIUS_M) {
    return `Set the arrival distance between ${MIN_STOP_RADIUS_M} and ${MAX_STOP_RADIUS_M} meters.`;
  }
  const missing = flagsMissingNote(hazardFlags, safetyNotes);
  if (missing.length > 0) {
    return `Add a safety note: you marked this stop "${missing.map((f) => HAZARD_LABELS[f]).join('", "')}".`;
  }
  return null;
}
