import { createHash } from "node:crypto";
import { distanceMeters } from "@/lib/hunts/card-data";
import { withNewHuntScoring } from "@/lib/hunts/scoring-version";
import { withClueDelivery } from "@/lib/play/clue-delivery";
import { withNavigationHelp } from "@/lib/play/navigation-help";
import { normalizeHazardFlags } from "@/lib/safety/hazards";
import { gradeRangeForAudience } from "@/lib/utils/grade-bands";
import { DEFAULT_MAX_TEAM_SIZE, type HuntFile, type HuntFileStop } from "./schema";

/**
 * Turns a valid hunt file into the rows it becomes, and into the quality
 * checker's input. Pure, so a dry run shows exactly what a write would store.
 */

/** Room around the outermost stop on the hunt's map, in km. */
const AREA_MARGIN_KM = 0.2;
/** What the city seeds use: middling difficulty, a few minutes each. */
const DIFFICULTY_LEVEL = 2;
const DIFFICULTY_RATING = 3;
const TASK_MINUTES = 3;
const PRIMER_MINUTES = 2;

/** Namespace for hunt ids. Changing it would orphan every hunt already imported. */
const HUNT_KEY_NAMESPACE = "8f1f5a0e-6f0c-4f0b-9a38-2f4f6f1f7a11";

/**
 * A hunt's id is worked out from its key (UUID version 5). So the same file
 * always means the same row, and the primary key stops two imports racing.
 */
export function huntIdFor(key: string): string {
  const namespace = Buffer.from(HUNT_KEY_NAMESPACE.replaceAll("-", ""), "hex");
  const hash = createHash("sha1").update(namespace).update(key).digest().subarray(0, 16);
  const bytes = Buffer.from(hash);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** The challenge as stored in tasks.content. Players are sent this, minus the answer keys. */
function storedContent(stop: HuntFileStop): Record<string, unknown> {
  return Object.fromEntries(Object.entries(stop.content).filter(([, value]) => value !== undefined));
}

function mapArea(stops: readonly HuntFileStop[]) {
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const center = { lat: mean(stops.map((s) => s.lat)), lng: mean(stops.map((s) => s.lng)) };
  const farthestKm = Math.max(...stops.map((s) => distanceMeters(center, s))) / 1000;
  return { ...center, radiusKm: Math.ceil((farthestKm + AREA_MARGIN_KM) * 10) / 10 };
}

function planStop(stop: HuntFileStop, sortOrder: number) {
  const subject = stop.domain ?? null;
  return {
    location: {
      name: stop.place,
      latitude: stop.lat,
      longitude: stop.lng,
      radius_meters: stop.radius,
      location_type: stop.loc_type,
      safety_notes: stop.safety ?? null,
      hazard_flags: normalizeHazardFlags(stop.hazard_flags),
    },
    primer: stop.primer
      ? {
          title: stop.primer.title,
          content: { text: stop.primer.text, items: stop.primer.items },
          subject_domain: subject,
          estimated_minutes: PRIMER_MINUTES,
        }
      : null,
    task: {
      title: stop.task_title,
      subject_domain: subject,
      challenge_type: stop.type,
      content: storedContent(stop),
      difficulty_level: DIFFICULTY_LEVEL,
      estimated_minutes: TASK_MINUTES,
    },
    find: {
      sort_order: sortOrder,
      clue_text: stop.clue,
      clue_hints: stop.hints,
      hot_cold_enabled: stop.hot_cold,
      scaffolding_level: stop.scaffolding,
      reading_check: stop.reading_check ?? null,
      // Only a hunt's editors can read a stop's metadata; a public hunt's own metadata is open to everyone.
      metadata: { hunt_file: { aliases: stop.aliases, fact_sources: stop.fact_sources } },
    },
  };
}

function planRow(file: HuntFile) {
  const area = mapArea(file.stops);
  const grades = gradeRangeForAudience(file.audience);
  const { clue_delivery, navigation_help, ...settings } = file.meta;
  return {
    title: file.title,
    description: file.description,
    target_audience: file.audience,
    play_mode: file.play_mode,
    identity_mode: file.identity_mode,
    center_latitude: area.lat,
    center_longitude: area.lng,
    search_radius_km: area.radiusKm,
    estimated_duration_min: file.minutes,
    grade_range_min: file.grade_min ?? grades?.min ?? null,
    grade_range_max: file.grade_max ?? grades?.max ?? null,
    subject_domains: [...new Set(file.domains)],
    theme: file.theme,
    theme_narrative: file.narrative,
    difficulty_progression: file.progression,
    min_team_size: file.min_team_size ?? 1,
    max_team_size: file.max_team_size ?? DEFAULT_MAX_TEAM_SIZE,
    max_teams: file.max_teams ?? null,
    allow_late_join: file.allow_late_join,
    metadata: withNewHuntScoring(
      withNavigationHelp(withClueDelivery({ ...settings, region: file.region }, clue_delivery), navigation_help)
    ),
  };
}

export interface HuntPlan {
  huntId: string;
  key: string;
  hunt: ReturnType<typeof planRow>;
  stops: Array<ReturnType<typeof planStop>>;
  /** The 1-10 rating stored on every challenge and primer. */
  difficultyRating: number;
  /** Changes when, and only when, the rows would. */
  fingerprint: string;
}

/** JSON with keys in one order, so the same content always gives the same text. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );
}

export function planHunt(file: HuntFile): HuntPlan {
  const hunt = planRow(file);
  const stops = file.stops.map(planStop);
  const fingerprint = createHash("sha256").update(canonical({ hunt, stops })).digest("hex");
  return { huntId: huntIdFor(file.key), key: file.key, hunt, stops, difficultyRating: DIFFICULTY_RATING, fingerprint };
}

/** The file as quality/normalize.ts reads it, with each challenge exactly as it would be stored. */
export function qualityInput(file: HuntFile): Record<string, unknown> {
  return {
    ...file,
    // Unless the order is fixed, a player may reach a stop without having read an earlier primer.
    meta: { shuffle_stops: file.meta.clue_delivery !== "fixed_order" },
    stops: file.stops.map((stop) => ({
      ...stop,
      content: storedContent(stop),
      fact_sources: stop.fact_sources.map((s) => `${s.fact} (${"url" in s ? s.url : `seen there on ${s.visited}`})`),
    })),
  };
}
