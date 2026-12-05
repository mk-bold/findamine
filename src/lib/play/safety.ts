/**
 * Player safety: the per-hunt briefing (plan section 8, decisions D4, D11,
 * D14, D15), the speed check (8.6), stop safety notes and the tips shown on
 * the hunt page.
 *
 * The briefing is enforced by the server. POST /api/v1/play/[huntId]/start
 * creates a new session only when the request carries a current
 * acknowledgement (`safety_ack`, see `isCurrentSafetyAck`), and asks again
 * on a resume when the session's last acknowledgement is more than 12 hours
 * old. It records each tap in public.safety_acknowledgements (migration 093)
 * and, for a new session, in the session's own metadata. Bump
 * SAFETY_NOTICE_VERSION when the briefing changes materially.
 *
 * Version 1 was a one-time "Play safely" notice before a player's first hunt,
 * stored in users.metadata. Version 2 replaces it with the per-hunt briefing.
 */
import { TERMS_VERSION } from "@/lib/constants/legal";
import type { SafetyVariant } from "@/lib/legal/records";
import type { Darkness } from "@/lib/play/daylight";

export type { SafetyVariant } from "@/lib/legal/records";
export type { Darkness } from "@/lib/play/daylight";

export const SAFETY_NOTICE_VERSION = 2;

/** Longest stop-level safety note a creator can write. */
export const MAX_SAFETY_NOTES_LENGTH = 500;

export interface SafetyTip {
  id: string;
  text: string;
}

/** Short, friendly, age-appropriate tips for the hunt page. */
export const SAFETY_TIPS: readonly SafetyTip[] = [
  { id: "aware", text: "Look up from your screen. Watch for cars, bikes, curbs and other people." },
  { id: "moving", text: "Never play while driving, biking or skating. Stop somewhere safe first." },
  { id: "property", text: "Stay on public paths. Don't go onto private property or into closed or restricted areas." },
  { id: "rules", text: "Follow local laws and your school or campus rules." },
  { id: "daylight", text: "Play in daylight, and bring a buddy when you can." },
  { id: "kids", text: "Kids: play with a parent, teacher or another adult you trust." },
];

/** The one-line reminder shown while a player is walking to a stop. */
export const SAFETY_REMINDER = "Watch where you're walking. Stop to look at your screen.";

/** Normalize a creator-written stop safety note: trimmed, capped, or null when empty. */
export function normalizeSafetyNotes(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, MAX_SAFETY_NOTES_LENGTH).trim();
  return trimmed || null;
}

/* ─── The per-hunt briefing ──────────────────────────────────────────────── */

/** A resume asks again when the session's last acknowledgement is older than this (D14). */
export const SAFETY_ACK_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * The "will it be dark before you finish" window when the hunt has no
 * estimated duration (hunts.estimated_duration_min). Longer estimates are
 * capped at SAFETY_DARK_MAX_MINUTES.
 */
export const SAFETY_DARK_DEFAULT_MINUTES = 60;
export const SAFETY_DARK_MAX_MINUTES = 12 * 60;

/** Which briefing a player sees: child accounts get the child version (D11), teens add the parent line. */
export function safetyVariantForRole(role: string | null | undefined): SafetyVariant {
  if (role === "child") return "child";
  if (role === "teen") return "teen";
  return "adult";
}

/** What the play page sends with "I agree. Start the hunt". */
export interface SafetyAckPayload {
  notice_version: number;
  terms_version: string;
  variant?: SafetyVariant;
}

export function currentSafetyAck(variant?: SafetyVariant): SafetyAckPayload {
  return { notice_version: SAFETY_NOTICE_VERSION, terms_version: TERMS_VERSION, ...(variant ? { variant } : {}) };
}

/** True only for an acknowledgement of this exact briefing and these exact terms. */
export function isCurrentSafetyAck(value: unknown): value is SafetyAckPayload {
  if (!value || typeof value !== "object") return false;
  const ack = value as Record<string, unknown>;
  return ack.notice_version === SAFETY_NOTICE_VERSION && ack.terms_version === TERMS_VERSION;
}

export type SafetyAckContext = "new_session" | "resume";

/**
 * The hunt-specific facts behind the briefing, computed by the start route
 * from the hunt and its stops. Recorded with the acknowledgement as `shown`.
 */
export interface BriefingFacts {
  hunt_title: string;
  stop_count: number;
  /** Stops with a creator safety note. */
  stops_with_notes: number;
  /** From summarizeHazards: "2 stops are near water." */
  hazard_lines: string[];
  /** hunts.metadata.daylight_only, or any stop flagged unlit at night. */
  daylight_only: boolean;
  /** At the first stop: dark already, dark before the estimated finish, or neither. */
  dark: Darkness;
  /** Active NWS weather alert names near the first stop, if any. */
  weather_alerts?: string[];
  variant: SafetyVariant;
}

/** The `needs_safety_ack` reply of the start route (status 428). */
export interface NeedsSafetyAckReply {
  error: string;
  needs_safety_ack: true;
  context: SafetyAckContext;
  briefing: BriefingFacts;
  notice_version: number;
  terms_version: string;
}

/** Copy, kept here so tests can check it. Wording from plan section 8.2. */
export const BRIEFING_COPY = {
  adultTitle: (huntTitle: string) => `Before you start: ${huntTitle}`,
  intro: (stops: number) =>
    stops === 1
      ? "This hunt sends you to 1 real place. You decide how to get there safely."
      : stops > 1
        ? `This hunt sends you to ${stops} real places. You decide how to get there safely.`
        : "This hunt sends you to real places. You decide how to get there safely.",
  notes: (stops: number) =>
    stops === 1
      ? "1 stop has a safety note from the creator. You'll see it as you head there."
      : `${stops} stops have safety notes from the creator. You'll see each one as you head there.`,
  darkBeforeFinish:
    "It will be dark before you finish. Stick to lit, busy places and bring a buddy, or come back in daylight.",
  darkNow: "It's already dark. Stick to lit, busy places and bring a buddy, or come back in daylight.",
  daylightOnly: 'The creator marked this hunt "daylight only".',
  weather: (summary: string) =>
    `Weather advisory for this area: ${summary}. Check conditions before heading out.`,
  rules: [
    "Look up. Stop walking before you look at your screen.",
    "Never play while driving, biking, scooting or skating.",
    "Stay on public paths. If a stop is fenced, private, closed or looks unsafe, skip it and report it.",
    "No points are worth a risk. Watch for traffic, water, drop-offs, construction and weather.",
    "Tell someone where you're going. In an emergency, call 911. Findamine can't call for help.",
  ] as readonly string[],
  teenParent: "Make sure a parent or guardian knows where you are going.",
  riskLine: "You play at your own risk. Findamine and the hunt's creator don't inspect or control these places.",
  agreeButton: "I agree. Start the hunt",
  /** The words before the links. They name the exact button (plan 8.3). */
  agreeLead: 'By tapping "I agree. Start the hunt", you agree to the',
  termsLinkText: "Terms of Use",
  notNow: "Not now",
  childTitle: "Ready to explore?",
  childRules: [
    "Stay with your grown-up the whole time.",
    "Stop walking when you look at the screen.",
    "Stay on paths. Never go past a fence or into a road.",
    "If a place looks unsafe, tell your grown-up and skip it.",
  ] as readonly string[],
  childButton: "A grown-up is with me. Let's go!",
  /** Shown when the server keeps asking for a briefing this page can't give (an old page). */
  outdated: "This page is out of date. Close and reopen Findamine to keep playing.",
} as const;

/** The hunt-specific lines that apply, in order. The child version shows none (plan 8.2). */
export function briefingLines(facts: BriefingFacts): string[] {
  if (facts.variant === "child") return [];
  const lines: string[] = [];
  if (facts.stops_with_notes > 0) lines.push(BRIEFING_COPY.notes(facts.stops_with_notes));
  lines.push(...facts.hazard_lines);
  if (facts.dark === "now") lines.push(BRIEFING_COPY.darkNow);
  else if (facts.dark === "before_finish") lines.push(BRIEFING_COPY.darkBeforeFinish);
  if (facts.daylight_only) lines.push(BRIEFING_COPY.daylightOnly);
  if (facts.weather_alerts && facts.weather_alerts.length > 0) {
    lines.push(BRIEFING_COPY.weather(facts.weather_alerts.join(", ")));
  }
  return lines;
}

/** Refusal for a new session of a daylight-only hunt between sunset and sunrise (D15). */
export const DAYLIGHT_ONLY_AFTER_DARK_MESSAGE =
  'This hunt is marked "daylight only", and the sun has set where it starts. Come back after sunrise to play.';

/* ─── Speed check (plan 8.6) ─────────────────────────────────────────────── */

/** About 25 km/h (15 mph), in metres per second. */
export const VEHICLE_SPEED_MPS = 25 / 3.6;
/** The speed has to stay above the line for longer than this. */
export const VEHICLE_SUSTAIN_MS = 10_000;
/** A run of fast readings is forgotten when no fast reading arrives for this long. */
export const SPEED_READING_STALE_MS = 10_000;

/** How long "I'm a passenger" suppresses the speed dialog before asking again (30 min). */
export const SPEED_PASSENGER_TTL_MS = 30 * 60 * 1000;

export const SPEED_GUARD_COPY = {
  message: "Looks like you're in a vehicle. Don't play while driving.",
  passenger: "I'm a passenger",
  pause: "Pause",
} as const;

export interface SpeedWatch {
  /** When the current run of fast readings began. */
  fastSince: number | null;
  /** The newest fast reading. */
  lastFastAt: number | null;
}

export const SPEED_WATCH_IDLE: SpeedWatch = { fastSince: null, lastFastAt: null };

/**
 * One step of the speed rule. `speed` is metres per second, or null when the
 * device gave no reading (which neither starts nor ends a run: the answer
 * stays what the last fast reading gave). `vehicle` is true once readings have stayed above
 * VEHICLE_SPEED_MPS for more than VEHICLE_SUSTAIN_MS. A run is forgotten
 * after SPEED_READING_STALE_MS with no fast reading, and ends at the first
 * reading at or under the line.
 */
export function watchSpeed(state: SpeedWatch, speed: number | null, nowMs: number): { state: SpeedWatch; vehicle: boolean } {
  const recent = state.lastFastAt !== null && nowMs - state.lastFastAt <= SPEED_READING_STALE_MS;
  if (speed === null || !Number.isFinite(speed)) {
    // No reading: the run so far stands (as of its last fast reading), until it goes stale.
    if (!recent || state.fastSince === null || state.lastFastAt === null) return { state: SPEED_WATCH_IDLE, vehicle: false };
    return { state, vehicle: state.lastFastAt - state.fastSince > VEHICLE_SUSTAIN_MS };
  }
  if (speed <= VEHICLE_SPEED_MPS) return { state: SPEED_WATCH_IDLE, vehicle: false };
  const fastSince = recent && state.fastSince !== null ? state.fastSince : nowMs;
  return { state: { fastSince, lastFastAt: nowMs }, vehicle: nowMs - fastSince > VEHICLE_SUSTAIN_MS };
}

/** A position fix with the time it arrived. */
export interface TimedFix {
  lat: number;
  lng: number;
  accuracy: number | null;
  at: number;
}

/** Derived speed uses fixes at least this far apart, so GPS jitter can't fake a car. */
export const DERIVED_SPEED_MIN_GAP_MS = 5_000;
/** Fixes further apart than this are too old to measure a speed from. */
export const DERIVED_SPEED_MAX_GAP_MS = 30_000;
/** Only fixes this accurate (metres) or better are used. */
export const DERIVED_SPEED_MAX_ACCURACY_M = 25;

const EARTH_RADIUS_M = 6_371_000;

function metresBetween(a: TimedFix, b: TimedFix): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Speed in metres per second between two fixes, for devices that don't
 * report one. Null when the fixes are too close in time, too far apart or
 * not accurate enough to trust.
 */
export function derivedSpeed(from: TimedFix, to: TimedFix): number | null {
  const gap = to.at - from.at;
  if (gap < DERIVED_SPEED_MIN_GAP_MS || gap > DERIVED_SPEED_MAX_GAP_MS) return null;
  const accurate = (f: TimedFix) => f.accuracy !== null && f.accuracy <= DERIVED_SPEED_MAX_ACCURACY_M;
  if (!accurate(from) || !accurate(to)) return null;
  return metresBetween(from, to) / (gap / 1000);
}

/* ─── Safety events recorded on the session ──────────────────────────────── */

/**
 * Taps recorded in play_sessions.metadata.safety_events by
 * POST /api/v1/play/[huntId]/safety-event.
 */
export const SAFETY_EVENT_TYPES = ["speed_passenger", "speed_pause"] as const;
export type SafetyEventType = (typeof SAFETY_EVENT_TYPES)[number];
/** Only the newest this many events are kept. */
export const MAX_SAFETY_EVENTS = 50;

export function isSafetyEventType(value: unknown): value is SafetyEventType {
  return typeof value === "string" && (SAFETY_EVENT_TYPES as readonly string[]).includes(value);
}

/* ─── Sunset banner ──────────────────────────────────────────────────────── */

export const SUNSET_BANNER_TEXT =
  "The sun has set. Stick to lit, busy places and bring a buddy, or come back in daylight.";
