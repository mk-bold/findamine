import { readClueDelivery } from "@/lib/play/clue-delivery";
import { readNavigationHelp } from "@/lib/play/navigation-help";
import { normalizeHazardFlags } from "@/lib/safety/hazards";
import type { ChallengeType, IdentityMode, PlayMode, TargetAudience } from "@/lib/types/enums";
import { emptyChallenge, emptyPlace, emptyPrimer, padHints, UNNAMED_PLACE } from "./parts";
import type { ChallengePart, CluePart, PlacePart, PrimerPart, SavedHunt, SavedStop } from "./types";

/** Turns GET /api/v1/hunts/{id} (and the stop rows other routes return) into workspace data. */

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const object = (v: unknown): Json => (isObject(v) ? v : {});
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const answerText = (v: unknown): string => (typeof v === "number" ? String(v) : text(v));
const numberOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function pick(row: Json, keys: readonly string[]): Json {
  return Object.fromEntries(keys.filter((k) => row[k] !== undefined && row[k] !== null).map((k) => [k, row[k]]));
}

function omit(row: Json, keys: readonly string[]): Json {
  return Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));
}

function parsePlace(row: unknown): PlacePart {
  if (!isObject(row)) return emptyPlace();
  const name = text(row.name);
  return {
    name: name === UNNAMED_PLACE ? "" : name,
    lat: numberOrNull(row.latitude),
    lng: numberOrNull(row.longitude),
    radius: numberOrNull(row.radius_meters),
    safetyNotes: text(row.safety_notes),
    hazardFlags: normalizeHazardFlags(row.hazard_flags),
    extra: pick(row, ["description", "address", "place_id", "location_type"]),
  };
}

const TASK_COLUMNS = ["description", "subject_domain", "grade_range_min", "grade_range_max", "difficulty_level", "feedback"];
const PRIMER_COLUMNS = ["subject_domain", "grade_range_min", "grade_range_max"];
const EDITED_CONTENT = ["question", "options", "items", "correct_order", "correct_answer"];

/** The option the app's grader would accept, compared the way it compares. */
function correctOptionIndex(options: string[], answer: string): number | null {
  const key = answer.trim().toLowerCase();
  if (!key) return null;
  const at = options.findIndex((o) => o.trim().toLowerCase() === key);
  return at >= 0 ? at : null;
}

function parseChallenge(row: unknown, taskId: unknown): ChallengePart {
  if (!isObject(row)) return emptyChallenge();
  const content = object(row.content);
  const type = text(row.challenge_type) as ChallengeType;
  const question = text(content.question);
  const title = text(row.title);
  const options = texts(content.options);
  const order = texts(content.correct_order);
  const answer = answerText(content.correct_answer);
  const blank = emptyChallenge();
  return {
    libraryTaskId: row.is_library === true ? text(taskId) || null : null,
    type,
    title: title === question ? "" : title,
    question,
    options: options.length > 0 ? options : blank.options,
    correctOption: type === "multiple_choice" ? correctOptionIndex(options, answer) : null,
    items: order.length > 0 ? order : texts(content.items).length > 0 ? texts(content.items) : blank.items,
    answer: type === "multiple_choice" ? "" : answer,
    extra: omit(content, EDITED_CONTENT),
    extraType: type,
    carried: pick(row, TASK_COLUMNS),
  };
}

function parsePrimer(row: unknown): PrimerPart {
  if (!isObject(row)) return emptyPrimer();
  const content = object(row.content);
  return {
    title: text(row.title),
    text: text(content.text),
    extra: omit(content, ["text"]),
    carried: pick(row, PRIMER_COLUMNS),
  };
}

function parseClue(row: Json): CluePart {
  return { clue: text(row.clue_text), hints: padHints(texts(row.clue_hints)) };
}

export function parseStop(row: unknown): SavedStop | null {
  if (!isObject(row) || typeof row.id !== "string" || typeof row.updated_at !== "string") return null;
  return {
    value: {
      id: row.id,
      place: parsePlace(row.locations),
      clue: parseClue(row),
      challenge: parseChallenge(row.tasks, row.task_id),
      primer: parsePrimer(row.primers),
    },
    version: row.updated_at,
    metadata: object(row.metadata),
  };
}

/** The hunt's own columns, from any route that returns the hunt row. */
export function parseHuntRow(row: Json): Pick<SavedHunt, "version" | "hunt" | "metadata" | "center"> {
  const metadata = object(row.metadata);
  const lat = numberOrNull(row.center_latitude);
  const lng = numberOrNull(row.center_longitude);
  return {
    version: text(row.updated_at),
    metadata,
    center: lat !== null && lng !== null ? { lat, lng } : null,
    hunt: {
      title: text(row.title),
      description: text(row.description),
      audience: (text(row.target_audience) || "all") as TargetAudience,
      playMode: (text(row.play_mode) || "solo") as PlayMode,
      identityMode: (text(row.identity_mode) || "codename_assigned") as IdentityMode,
      minutes: numberOrNull(row.estimated_duration_min),
      clueDelivery: readClueDelivery(metadata),
      navigationHelp: readNavigationHelp(metadata),
    },
  };
}

/** Null when the reply isn't a hunt this viewer may edit in full. */
export function parseHunt(row: unknown): SavedHunt | null {
  if (!isObject(row) || typeof row.id !== "string" || typeof row.updated_at !== "string") return null;
  const finds = Array.isArray(row.finds) ? row.finds : [];
  const stops = finds.map(parseStop);
  if (stops.some((s) => s === null)) return null;
  const status = text(row.status);
  return {
    id: row.id,
    ...parseHuntRow(row),
    stops: stops as SavedStop[],
    status,
    canBuild: row.viewer_can_build === true,
    stopsFrozen: row.stops_frozen === true,
    settingsLocked: status !== "draft" || row.delivery_locked === true,
  };
}
