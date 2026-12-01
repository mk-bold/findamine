/**
 * Day-to-day study pulse for the researcher dashboard (two-week study).
 *
 * Answers the questions the team checks each morning: is the two-survey plan
 * switched on, how many joined each day, how many opened / finished the START,
 * MIDWEEK and END surveys (as far as the app knows: a launch is "opened the link", a
 * finished tap is self-report; true completion is in Qualtrics), how many were
 * active in the last 24 hours, and how many follows and crew links exist.
 */

import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { fetchAllByIds, fetchAllRows, ID_CHUNK } from "@/lib/utils/paginate";
import {
  FOUR_WAVE_PLAN,
  TWO_WAVE_PLAN,
  surveyPlanFor,
  twoWaveConfig,
  type QualtricsWave,
} from "@/lib/research/qualtrics";

export const PULSE_TIME_ZONE = "America/Denver";
const DAY_MS = 86_400_000;

export interface TwoWaveStatus {
  on: boolean;
  from: string | null;
  startSurveySet: boolean;
  midweekSurveySet: boolean;
  endSurveySet: boolean;
  midweekOpensAt: string | null;
  endOpensAt: string | null;
}

export interface WaveCounts {
  wave: QualtricsWave;
  /** Participants on a plan that includes this wave. */
  assigned: number;
  launched: number;
  markedDone: number;
}

export interface StudyPulse {
  twoWave: TwoWaveStatus;
  cohorts: { twoWave: number; earlier: number };
  /** Local (Mountain) dates, oldest first, last 14 days. */
  enrollmentsByDay: { date: string; count: number }[];
  waves: WaveCounts[];
  active24h: { inApp: number; played: number };
  social: { follows: number; crewLinks: number; crewApproved: number };
}

/** Pure: an instant as a YYYY-MM-DD date in the given time zone. */
export function localDate(iso: string | number, timeZone: string = PULSE_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso)
  );
}

/** Pure: counts per local date for the last `days` days ending at `nowMs` (zero-filled). */
export function enrollmentsByDay(
  enrolledAt: readonly string[],
  nowMs: number,
  days = 14,
  timeZone: string = PULSE_TIME_ZONE
): { date: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const at of enrolledAt) {
    const d = localDate(at, timeZone);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const out: { date: string; count: number }[] = [];
  const seen = new Set<string>();
  for (let i = days - 1; i >= 0; i--) {
    const d = localDate(nowMs - i * DAY_MS, timeZone);
    if (seen.has(d)) continue; // DST days can repeat a date
    seen.add(d);
    out.push({ date: d, count: counts.get(d) ?? 0 });
  }
  return out;
}

/** Pure: distinct participants per wave who launched / tapped finished. */
export function waveCounts(
  plans: ReadonlyMap<string, readonly QualtricsWave[]>,
  launches: readonly { user_id: string; wave: string; action: string }[],
  waves: readonly QualtricsWave[]
): WaveCounts[] {
  return waves.map((wave) => {
    const launched = new Set<string>();
    const done = new Set<string>();
    for (const l of launches) {
      if (l.wave !== wave || !plans.has(l.user_id)) continue;
      if (l.action === "launched") launched.add(l.user_id);
      if (l.action === "marked_done") done.add(l.user_id);
    }
    let assigned = 0;
    for (const plan of plans.values()) if (plan.includes(wave)) assigned++;
    return { wave, assigned, launched: launched.size, markedDone: done.size };
  });
}

export async function getStudyPulse(studyId: string, nowMs: number = Date.now()): Promise<StudyPulse> {
  const supabase = await createSupabaseServiceClient();
  const config = twoWaveConfig();
  const twoWave: TwoWaveStatus = {
    on: config !== null,
    from: config ? new Date(config.fromMs).toISOString() : null,
    startSurveySet: Boolean(config?.startSurveyId),
    midweekSurveySet: Boolean(config?.midweekSurveyId),
    endSurveySet: Boolean(config?.endSurveyId),
    midweekOpensAt: config?.midweekOpensAtMs ? new Date(config.midweekOpensAtMs).toISOString() : null,
    endOpensAt: config?.endOpensAtMs ? new Date(config.endOpensAtMs).toISOString() : null,
  };

  const enrollments = await fetchAllRows<{ user_id: string; enrolled_at: string }>((from, to) =>
    supabase
      .from("study_enrollments")
      .select("user_id, enrolled_at")
      .eq("study_id", studyId)
      .is("withdrawn_at", null)
      .order("id", { ascending: true })
      .range(from, to)
  );
  const userIds = enrollments.map((e) => e.user_id);
  const plans = new Map(enrollments.map((e) => [e.user_id, surveyPlanFor(e.enrolled_at, config)]));
  const twoWaveCount = [...plans.values()].filter((p) => p.includes("START")).length;

  const sinceIso = new Date(nowMs - DAY_MS).toISOString();
  const [launches, recentEvents, sessions, follows, crews] = await Promise.all([
    fetchAllByIds<{ user_id: string; wave: string; action: string }>(userIds, (ids, from, to) =>
      supabase
        .from("qualtrics_launches")
        .select("user_id, wave, action")
        .in("user_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllByIds<{ user_id: string }>(userIds, (ids, from, to) =>
      supabase
        .from("behavioral_events")
        .select("user_id")
        .in("user_id", ids)
        .eq("event_type", "screen_view")
        .gte("created_at", sinceIso)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllByIds<{ id: string; user_id: string }>(userIds, (ids, from, to) =>
      supabase.from("play_sessions").select("id, user_id").in("user_id", ids).order("id", { ascending: true }).range(from, to)
    ),
    countByChunks(userIds, (ids) =>
      supabase.from("player_follows").select("*", { count: "exact", head: true }).in("follower_id", ids)
    ),
    fetchAllByIds<{ audience_approved_at: string | null }>(userIds, (ids, from, to) =>
      supabase
        .from("minion_links")
        .select("audience_approved_at")
        .in("recruiter_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

  const sessionUser = new Map(sessions.map((s) => [s.id, s.user_id]));
  const recentStops = await fetchAllByIds<{ play_session_id: string }>([...sessionUser.keys()], (ids, from, to) =>
    supabase
      .from("find_completions")
      .select("play_session_id")
      .in("play_session_id", ids)
      .gte("completed_at", sinceIso)
      .order("id", { ascending: true })
      .range(from, to)
  );
  const played = new Set(recentStops.map((r) => sessionUser.get(r.play_session_id)).filter(Boolean));

  return {
    twoWave,
    cohorts: { twoWave: twoWaveCount, earlier: enrollments.length - twoWaveCount },
    enrollmentsByDay: enrollmentsByDay(
      enrollments.map((e) => e.enrolled_at),
      nowMs
    ),
    waves: waveCounts(plans, launches, twoWaveCount > 0 || twoWave.on ? TWO_WAVE_PLAN : FOUR_WAVE_PLAN),
    active24h: { inApp: new Set(recentEvents.map((e) => e.user_id)).size, played: played.size },
    social: {
      follows,
      crewLinks: crews.length,
      crewApproved: crews.filter((c) => c.audience_approved_at).length,
    },
  };
}

async function countByChunks(
  ids: readonly string[],
  query: (chunk: string[]) => PromiseLike<{ count: number | null; error: { message: string } | null }>
): Promise<number> {
  let total = 0;
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { count, error } = await query(ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error(`count failed: ${error.message}`);
    total += count ?? 0;
  }
  return total;
}
