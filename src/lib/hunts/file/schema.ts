import { z } from "zod";
import { MAX_ATTEMPTS, type ScoringMode } from "@/lib/hunts/attempt-limits";
import { SOLVE_WINDOW_MINUTES } from "@/lib/hunts/scoring-version";
import { MAX_STOP_RADIUS_M, MIN_STOP_RADIUS_M } from "@/lib/play/arrival-check";
import { NAVIGATION_HELP_LEVELS, NEW_HUNT_NAVIGATION_HELP } from "@/lib/play/navigation-help";
import { MAX_SAFETY_NOTES_LENGTH } from "@/lib/play/safety";
import { HAZARD_FLAGS } from "@/lib/safety/hazards";
import type { ChallengeType } from "@/lib/types/enums";
import { VALID_DIFFICULTY_PROGRESSIONS, VALID_LOCATION_TYPES, VALID_SUBJECTS } from "@/lib/utils/ai-validation";

/**
 * The hunt file: one JSON file, one complete hunt (docs/HUNT_FILE_FORMAT.md).
 *
 * The keys are the ones the city seeds and the quality checker already use
 * (supabase/seed/st_george_hunts.sql, quality/normalize.ts). Every object is
 * strict: an unknown key is refused, so a typo or an attempt to set `status`
 * is an error instead of being dropped.
 */

export const HUNT_FILE_VERSION = 1;

const MAX_TEXT = 5000;
const MAX_STOPS = 50;
/** Limits the app has for hints: find-fields.ts for clues, the play screen for challenges. */
const MAX_CLUE_HINTS = 5;
const MAX_CHALLENGE_HINTS = 4;
const MAX_GRADE = 16;

const text = (max = MAX_TEXT) => z.string().trim().min(1, "must not be empty").max(max);
const line = () => text(200);

// ── Challenges ───────────────────────────────────────────────

const base = { question: text(), hints: z.array(text(1000)).max(MAX_CHALLENGE_HINTS).default([]) };
const answer = z.union([text(500), z.number().finite()]).transform(String);

/** Share of the credit for near misses. The grader looks answers up in lower case, so any other key never matches. */
const partialAnswers = z
  .record(
    z.string().refine((key) => key !== "" && key === key.trim().toLowerCase(), "keys must be lower case with no spaces around them"),
    z.number().gt(0).lt(1)
  )
  .optional();

const keyed = z.object({ ...base, correct_answer: answer.nullable().default(null), partial_answers: partialAnswers }).strict();
/** Answered with a photo, drawing or recording: there is nothing a key could match. */
const unkeyed = z.object({ ...base, correct_answer: z.null().default(null) }).strict();

const multipleChoice = z
  .object({ ...base, options: z.array(text(300)).min(2).max(8), correct_answer: answer, partial_answers: partialAnswers })
  .strict();
const numericEntry = z
  .object({
    ...base,
    correct_answer: answer.refine((v) => Number.isFinite(Number(v)), "must be a number").nullable().default(null),
    partial_answers: partialAnswers,
    unit: z.string().trim().min(1).max(40).optional(),
    placeholder: line().optional(),
  })
  .strict();
const sortingOrdering = z
  .object({ ...base, items: z.array(text(300)).min(2).max(10), correct_order: z.array(text(300)).min(2).max(10) })
  .strict();

// ── Stops ────────────────────────────────────────────────────

/** Where a graded fact comes from: a page that says it, or the day someone saw it at the stop. */
const factSource = z.union([
  z.object({ url: z.string().url().regex(/^https?:\/\//i, "must be a web address"), fact: text(1000) }).strict(),
  z.object({ visited: z.string().date(), fact: text(1000) }).strict(),
], { errorMap: () => ({ message: 'needs a "fact" and either a web "url" or a "visited" date (YYYY-MM-DD)' }) });

const readingCheck = z
  .object({
    enabled: z.boolean().default(true),
    questions: z.array(z.object({ question: text(), options: z.array(text(300)).min(2).max(8), correct_answer: text(300) }).strict()).min(1),
  })
  .strict();

const stopBase = z
  .object({
    place: line(),
    aliases: z.array(line()).default([]),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radius: z.number().min(MIN_STOP_RADIUS_M).max(MAX_STOP_RADIUS_M),
    loc_type: z.enum(VALID_LOCATION_TYPES).default("any"),
    safety: text(MAX_SAFETY_NOTES_LENGTH).optional(),
    hazard_flags: z.array(z.enum(HAZARD_FLAGS)).default([]),
    domain: z.enum(VALID_SUBJECTS).optional(),
    clue: text(),
    hints: z.array(text(1000)).max(MAX_CLUE_HINTS),
    hot_cold: z.boolean().default(true),
    scaffolding: z.enum(["high", "medium", "low"]).default("medium"),
    primer: z.object({ title: line(), text: text(), items: z.array(text(500)).default([]) }).strict().optional(),
    reading_check: readingCheck.optional(),
    task_title: line(),
    fact_sources: z.array(factSource).default([]),
  })
  .strict();

const stopOf = <T extends ChallengeType, C extends z.ZodTypeAny>(type: T, content: C) =>
  stopBase.extend({ type: z.literal(type), content });

const stop = z.discriminatedUnion("type", [
  stopOf("multiple_choice", multipleChoice),
  stopOf("numeric_entry", numericEntry),
  stopOf("sorting_ordering", sortingOrdering),
  stopOf("short_text", keyed),
  stopOf("creative_writing", keyed),
  stopOf("data_collection", keyed),
  stopOf("team_debate", keyed),
  stopOf("photo_observation", unkeyed),
  stopOf("sketch_draw", unkeyed),
  stopOf("audio_response", unkeyed),
]);

// ── Hunt ─────────────────────────────────────────────────────

/** Settings kept in hunts.metadata. Study, schedule and assigned-order settings are left to the app on purpose. */
const meta = z
  .object({
    clue_delivery: z.enum(["fixed_order", "random_order", "all_at_once"]).default("fixed_order"),
    navigation_help: z.enum(NAVIGATION_HELP_LEVELS).default(NEW_HUNT_NAVIGATION_HELP),
    scoring_mode: z.enum(Object.keys(MAX_ATTEMPTS) as [ScoringMode, ...ScoringMode[]]).optional(),
    scoring_solve_window_min: z.number().int().min(SOLVE_WINDOW_MINUTES.min).max(SOLVE_WINDOW_MINUTES.max).optional(),
    daylight_only: z.boolean().optional(),
    hide_scores: z.boolean().optional(),
    hide_leaderboard: z.boolean().optional(),
    hide_timer: z.boolean().optional(),
    growth_only_feedback: z.boolean().optional(),
  })
  .strict();

const grade = z.number().int().min(0).max(MAX_GRADE);
const teamSize = z.number().int().min(1).max(50);

const huntFile = z
  .object({
    format_version: z.literal(HUNT_FILE_VERSION),
    key: z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be lower-case words joined by hyphens, like old-mill-mystery"),
    title: line(),
    description: text(),
    audience: z.enum(["kids", "teens", "adults", "family", "all"]),
    minutes: z.number().int().min(1).max(1440),
    region: line(),
    theme: line(),
    narrative: text(),
    grade_min: grade.optional(),
    grade_max: grade.optional(),
    domains: z.array(z.enum(VALID_SUBJECTS)).default([]),
    progression: z.enum(VALID_DIFFICULTY_PROGRESSIONS).default("mixed"),
    play_mode: z
      .enum(["solo", "team_assigned", "team_self_select", "team_random", "team_ai_smart", "team_custom_multi_dim"])
      .default("solo"),
    min_team_size: teamSize.optional(),
    max_team_size: teamSize.optional(),
    max_teams: z.number().int().min(1).optional(),
    identity_mode: z.enum(["codename_assigned", "codename_chosen", "real_name"]).default("codename_assigned"),
    allow_late_join: z.boolean().default(false),
    meta: meta.default({}),
    stops: z.array(stop).min(1).max(MAX_STOPS),
  })
  .strict()
  .superRefine((hunt, ctx) => {
    const refuse = (key: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message });
    if (hunt.play_mode === "solo") {
      for (const key of ["min_team_size", "max_team_size", "max_teams"] as const) {
        if (hunt[key] !== undefined) refuse(key, "is only for team hunts; set play_mode to a team mode or remove it");
      }
    } else if ((hunt.min_team_size ?? 1) > (hunt.max_team_size ?? DEFAULT_MAX_TEAM_SIZE)) {
      refuse("max_team_size", "must be at least min_team_size");
    }
    if (hunt.grade_min !== undefined && hunt.grade_max !== undefined && hunt.grade_min > hunt.grade_max) {
      refuse("grade_max", "must be at least grade_min");
    }
  });

/** The database default for hunts.max_team_size. */
export const DEFAULT_MAX_TEAM_SIZE = 6;

export type HuntFile = z.infer<typeof huntFile>;
export type HuntFileStop = HuntFile["stops"][number];

export type ParseHuntFileResult = { ok: true; file: HuntFile } | { ok: false; errors: string[] };

/** ["stops", 1, "lat"] as "stops[1].lat". */
function pathText(path: ReadonlyArray<string | number>): string {
  const joined = path.reduce<string>((at, key) => (typeof key === "number" ? `${at}[${key}]` : at ? `${at}.${key}` : key), "");
  return joined || "The file";
}

/** Checks a parsed JSON value against the format and reports every problem with its path. */
export function parseHuntFile(input: unknown): ParseHuntFileResult {
  const result = huntFile.safeParse(input);
  if (result.success) return { ok: true, file: result.data };
  return { ok: false, errors: result.error.issues.map((issue) => `${pathText(issue.path)}: ${issue.message}`) };
}
