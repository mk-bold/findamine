import { checkHunt, normalizeHunt, type Finding } from "@/lib/hunts/quality";
import { MAX_STOP_RADIUS_M, MIN_STOP_RADIUS_M } from "@/lib/play/arrival-check";
import { HAZARD_LABELS, normalizeHazardFlags } from "@/lib/safety/hazards";
import { partPayload } from "./parts";
import { describeQuality, type Quality } from "./suggestions";
import type { Draft, SavedHunt, Stop } from "./types";

/**
 * The "to fix" list: the hunt quality checker's must-pass rules, run on the
 * draft in the browser and worded for someone writing a hunt.
 *
 * The same run also gives the two quality scores; suggestions.ts puts those in
 * words. Nothing in this file decides whether a hunt may be submitted.
 */

/** The box in the stop editor (or Settings) a check points at. */
export type CheckField =
  | "title" | "description" | "minutes" | "place" | "safety" | "clue" | "hint-1" | "hint-2" | "hint-3" | "kind" | "question" | "answer" | "primer";

export interface Check {
  key: string;
  stopId: string | null;
  field: CheckField | null;
  text: string;
  /** Worth knowing, but not something to fix. */
  note: boolean;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** What an imported hunt file recorded about its stop: other names for the place, and where facts came from. */
function fileNotes(metadata: Json | undefined): Json {
  const notes = isObject(metadata?.hunt_file) ? metadata.hunt_file : {};
  const sources = Array.isArray(notes.fact_sources) ? notes.fact_sources.filter(isObject) : [];
  return { aliases: texts(notes.aliases), fact_sources: sources.map((s) => String(s.fact ?? "")).filter(Boolean) };
}

function stopInput(stop: Stop, metadata: Json | undefined): Json {
  const { place, clue, primer } = stop;
  // A library challenge is read-only here but still checked.
  const task = partPayload("challenge", { ...stop.challenge, libraryTaskId: null });
  const content = isObject(task?.content) ? task.content : {};
  return {
    place: place.name,
    lat: place.lat,
    lng: place.lng,
    radius: place.radius,
    loc_type: typeof place.extra.location_type === "string" ? place.extra.location_type : null,
    safety: place.safetyNotes,
    hazard_flags: place.hazardFlags,
    clue: clue.clue,
    hints: clue.hints,
    primer: primer.title.trim() || primer.text.trim() ? { title: primer.title, text: primer.text, items: texts(primer.extra.items) } : null,
    task_title: typeof task?.title === "string" ? task.title : "Challenge",
    type: stop.challenge.type,
    content: { ...content, hints: texts(content.hints) },
    ...fileNotes(metadata),
  };
}

type Worded = [field: CheckField | null, text: string] | null;

const REQUIRED: Record<string, Worded> = {
  "the title": ["title", "Give the hunt a title."],
  "the description": ["description", "Add a short description in Settings."],
  "the list of stops": [null, "Add your first stop."],
  "the place": ["place", "Name the place."],
  "the clue": ["clue", "Write the clue."],
  "the challenge question": ["question", "Write the challenge."],
};

function hintsCheck(stop: Stop): Worded {
  if (stop.clue.hints.length > 3) return ["hint-3", "Keep to three hints."];
  const missing = stop.clue.hints.flatMap((h, i) => (h.trim() ? [] : [i + 1]));
  if (missing.length === 0) return null;
  const field = `hint-${missing[0]}` as CheckField;
  return [field, missing.length === 3 ? "Write three hints." : `Add hint ${missing.join(" and ")}.`];
}

function answerCheck({ measured, fix }: Finding, stop: Stop): Worded {
  if (stop.challenge.type === "multiple_choice") {
    if (/^\d+ options$/.test(String(measured))) return ["answer", "Give at least two answers to choose from."];
    if (measured === "no answer") return ["answer", "Mark the right answer."];
  }
  if (/^\d+ items$/.test(String(measured))) return ["answer", "List at least two things to put in order."];
  return ["answer", fix.replace(/correct_answer/g, "the answer").replace(/^the/, "The")];
}

function hazardNames(measured: Finding["measured"]): string {
  return normalizeHazardFlags(String(measured).split(", ")).map((f) => `"${HAZARD_LABELS[f]}"`).join(" and ");
}

function wordStopFinding(finding: Finding, stop: Stop): Worded {
  const { rule, measured, fix } = finding;
  switch (rule) {
    case "required-field":
      return REQUIRED[String(measured)] ?? null;
    case "valid-pin":
      return ["place", "Put this stop on the map."];
    case "valid-radius":
      return ["place", `Set the arrival distance between ${MIN_STOP_RADIUS_M} and ${MAX_STOP_RADIUS_M} meters.`];
    case "clue-hint-count":
      return hintsCheck(stop);
    case "clue-names-place":
      return ["clue", `Take "${measured}" out of the clue. It gives the place away.`];
    case "hint-names-place":
      return [String(measured).startsWith("hint 1") ? "hint-1" : "hint-2", fix.replace("clue hint", "hint")];
    case "one-answer":
      return answerCheck(finding, stop);
    case "fact-unsupported":
      return ["primer", "Nothing here backs up the answer. Put the fact behind it in the primer."];
    case "safety-note":
      return ["safety", `Add a safety note about ${hazardNames(measured)}.`];
    case "safety-text":
      return [String(measured).startsWith("place") ? "place" : String(measured).startsWith("challenge") ? "question" : "clue", fix];
    default:
      return [null, fix];
  }
}

function wordFinding(finding: Finding, draft: Draft, index: number): Check[] {
  const { rule, stopIndex, measured, fix } = finding;
  const stop = stopIndex === null ? null : draft.stops[stopIndex];
  const key = `${stop?.id ?? "hunt"}:${rule}:${index}`;
  // On easy the map already names the stop, so the primer gives nothing away.
  if (stop && rule === "primer-names-place" && draft.hunt.navigationHelp !== "easy") {
    return [{ key, stopId: stop.id, field: "primer", note: true, text: `Players read the primer before the clue, and "${measured}" gives the place away.` }];
  }
  if (finding.severity !== "gate") return [];
  if (stop && rule === "untried-challenge") {
    return [{ key, stopId: stop.id, field: "kind", note: true, text: "Players haven't tried this kind of challenge on a real hunt yet. Test it yourself first." }];
  }
  const worded = stop ? wordStopFinding(finding, stop) : rule === "required-field" ? REQUIRED[String(measured)] : ([null, fix] as const);
  return worded ? [{ key, stopId: stop?.id ?? null, field: worded[0], text: worded[1], note: false }] : [];
}

export interface DraftReport {
  /** Hunt-wide checks first, then each stop's in order, notes last. */
  checks: Check[];
  /** Null when the hunt can't be read. */
  quality: Quality | null;
}

export function draftReport(draft: Draft, saved: Pick<SavedHunt, "stops" | "metadata">): DraftReport {
  const metadata = new Map(saved.stops.map((s) => [s.value.id, s.metadata]));
  const normalized = normalizeHunt({
    title: draft.hunt.title,
    description: draft.hunt.description,
    audience: draft.hunt.audience,
    minutes: draft.hunt.minutes,
    region: typeof saved.metadata.region === "string" ? saved.metadata.region : "",
    // Unless the order is fixed, a player may not have read an earlier stop's primer.
    meta: { shuffle_stops: draft.hunt.clueDelivery !== "fixed_order" },
    stops: draft.stops.map((s) => stopInput(s, metadata.get(s.id))),
  });
  if (!normalized.ok) {
    const text = "Part of this hunt is in an old format, so it can't be checked here.";
    return { checks: [{ key: "unreadable", stopId: null, field: null, note: true, text }], quality: null };
  }
  const report = checkHunt(normalized.draft);
  const found = report.findings.flatMap((f, i) => wordFinding(f, draft, i));
  const rank = (c: Check) => (c.note ? draft.stops.length + 1 : draft.stops.findIndex((s) => s.id === c.stopId));
  const checks = [...found].sort((a, b) => rank(a) - rank(b));
  return { checks, quality: describeQuality(report, draft, checks) };
}

export const draftChecks = (...args: Parameters<typeof draftReport>): Check[] => draftReport(...args).checks;
