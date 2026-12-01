/**
 * Social-tie exports for the two-week study (week 2 asks students to follow
 * each other and build crews):
 *  - dataset=social_events : every follow / unfollow / crew join / crew
 *    audience approve or remove, long format. player_follows deletes its row
 *    on unfollow and minion_links overwrites audience_approved_at, so these
 *    events are the only history.
 *  - dataset=social_ties   : the ties as they stand at export time.
 *
 * Both are keyed by Study ID. The other person in a tie is written as their
 * Study ID, or "non_participant" when they are not an active participant
 * (never enrolled, or withdrawn). No raw user ids leave this module.
 */

import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { fetchAllByIds } from "@/lib/utils/paginate";
import { serialize, type ExportConfig } from "@/lib/services/research-export";
import { daysBetween, loadActiveEnrollments } from "@/lib/services/pilot-export";

export const SOCIAL_EVENT_TYPES = [
  "follow_added",
  "follow_removed",
  "referral_redeemed",
  "crew_audience_approved",
  "crew_audience_removed",
] as const;

export const NON_PARTICIPANT = "non_participant";

export const SOCIAL_EVENT_HEADERS = [
  "participant_id",
  "event_at",
  "days_since_enrollment",
  "event_type",
  "from_participant",
  "to_participant",
  "detail",
] as const;

export const SOCIAL_TIE_HEADERS = [
  "tie_type",
  "from_participant",
  "to_participant",
  "created_at",
  "audience_approved_at",
] as const;

interface SocialEventRow {
  user_id: string;
  event_type: string;
  payload: unknown;
  created_at: string;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

/**
 * Pure: who the tie runs from and to, in user ids. "from" is the follower or
 * the crew member who joined; "to" is the person followed or the recruiter.
 * Returns null for a payload this module does not understand.
 */
export function socialEventEnds(
  ev: SocialEventRow
): { from: string | null; to: string | null; detail: string } | null {
  const p = (ev.payload ?? {}) as Record<string, unknown>;
  switch (ev.event_type) {
    case "follow_added":
      return { from: ev.user_id, to: str(p.followee_id), detail: "" };
    case "follow_removed":
      return { from: str(p.follower_id), to: str(p.followee_id), detail: str(p.removed_by) ?? "" };
    case "referral_redeemed":
      return { from: ev.user_id, to: str(p.recruiter_id), detail: "" };
    case "crew_audience_approved":
    case "crew_audience_removed":
      return { from: str(p.minion_id), to: ev.user_id, detail: "" };
    default:
      return null;
  }
}

/** Pure: a user id as a Study ID, or NON_PARTICIPANT. */
export function codeFor(codes: ReadonlyMap<string, string>, userId: string | null): string {
  if (!userId) return "";
  return codes.get(userId) ?? NON_PARTICIPANT;
}

/** dataset=social_events */
export async function generateSocialEventsExport(config: ExportConfig): Promise<string> {
  const supabase = await createSupabaseServiceClient();
  const enrollments = await loadActiveEnrollments(supabase, config.studyId);
  if (enrollments.length === 0) return "";
  const byUser = new Map(enrollments.map((e) => [e.user_id, e]));
  const codes = new Map(enrollments.map((e) => [e.user_id, e.participant_code]));

  const events = await fetchAllByIds<SocialEventRow>([...byUser.keys()], (ids, from, to) =>
    supabase
      .from("behavioral_events")
      .select("user_id, event_type, payload, created_at")
      .in("user_id", ids)
      .in("event_type", [...SOCIAL_EVENT_TYPES])
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );

  const rows: string[][] = [];
  for (const ev of events) {
    const e = byUser.get(ev.user_id);
    // Only from the enrollment on; earlier events predate consent.
    if (!e || Date.parse(ev.created_at) < Date.parse(e.enrolled_at)) continue;
    const ends = socialEventEnds(ev);
    if (!ends) continue;
    rows.push([
      e.participant_code,
      ev.created_at,
      daysBetween(e.enrolled_at, ev.created_at),
      ev.event_type,
      codeFor(codes, ends.from),
      codeFor(codes, ends.to),
      ends.detail,
    ]);
  }
  if (rows.length === 0) return "";
  return serialize([...SOCIAL_EVENT_HEADERS], rows, config.format);
}

/** dataset=social_ties: follows and crew links touching a participant, as of now. */
export async function generateSocialTiesExport(config: ExportConfig): Promise<string> {
  const supabase = await createSupabaseServiceClient();
  const enrollments = await loadActiveEnrollments(supabase, config.studyId);
  if (enrollments.length === 0) return "";
  const codes = new Map(enrollments.map((e) => [e.user_id, e.participant_code]));
  const ids = [...codes.keys()];

  type Follow = { id: string; follower_id: string; followee_id: string; created_at: string };
  type Crew = {
    id: string;
    minion_id: string;
    recruiter_id: string;
    created_at: string;
    audience_approved_at: string | null;
  };

  const followCols = "id, follower_id, followee_id, created_at";
  const crewCols = "id, minion_id, recruiter_id, created_at, audience_approved_at";
  const [followsOut, followsIn, crewOut, crewIn] = await Promise.all([
    fetchAllByIds<Follow>(ids, (chunk, from, to) =>
      supabase.from("player_follows").select(followCols).in("follower_id", chunk).order("id", { ascending: true }).range(from, to)
    ),
    fetchAllByIds<Follow>(ids, (chunk, from, to) =>
      supabase.from("player_follows").select(followCols).in("followee_id", chunk).order("id", { ascending: true }).range(from, to)
    ),
    fetchAllByIds<Crew>(ids, (chunk, from, to) =>
      supabase.from("minion_links").select(crewCols).in("minion_id", chunk).order("id", { ascending: true }).range(from, to)
    ),
    fetchAllByIds<Crew>(ids, (chunk, from, to) =>
      supabase.from("minion_links").select(crewCols).in("recruiter_id", chunk).order("id", { ascending: true }).range(from, to)
    ),
  ]);

  const enrolledAt = new Map(enrollments.map((e) => [e.user_id, e.enrolled_at]));
  return buildSocialTies(codes, [...followsOut, ...followsIn], [...crewOut, ...crewIn], config, enrolledAt);
}

/**
 * Pure (apart from serialize): dedupe ties seen from both ends and write rows.
 *
 * A tie is the action of its "from" person (the follower, or the crew member
 * who joined), so it is kept only when that person is an active participant
 * and made it on or after enrolling. A tie a non-participant made toward a
 * participant is behavior of someone who did not consent, and is left out.
 * The recruiter's approval is their own action: it is blanked unless the
 * recruiter is a participant too.
 */
export function buildSocialTies(
  codes: ReadonlyMap<string, string>,
  follows: readonly { id: string; follower_id: string; followee_id: string; created_at: string }[],
  crews: readonly {
    id: string;
    minion_id: string;
    recruiter_id: string;
    created_at: string;
    audience_approved_at: string | null;
  }[],
  config: ExportConfig,
  /** Each participant's enrolled_at; ties made before it are left out. */
  enrolledAt: ReadonlyMap<string, string> = new Map()
): string {
  const consented = (userId: string, at: string): boolean => {
    if (!codes.has(userId)) return false;
    const since = enrolledAt.get(userId);
    return !since || Date.parse(at) >= Date.parse(since);
  };
  const rows: string[][] = [];
  const seen = new Set<string>();
  for (const f of follows) {
    if (seen.has(`f:${f.id}`)) continue;
    seen.add(`f:${f.id}`);
    if (!consented(f.follower_id, f.created_at)) continue;
    rows.push(["follow", codeFor(codes, f.follower_id), codeFor(codes, f.followee_id), f.created_at, ""]);
  }
  for (const c of crews) {
    if (seen.has(`c:${c.id}`)) continue;
    seen.add(`c:${c.id}`);
    if (!consented(c.minion_id, c.created_at)) continue;
    const approval = codes.has(c.recruiter_id) ? (c.audience_approved_at ?? "") : "";
    rows.push(["crew", codeFor(codes, c.minion_id), codeFor(codes, c.recruiter_id), c.created_at, approval]);
  }
  if (rows.length === 0) return "";
  rows.sort((a, b) => a[3].localeCompare(b[3]) || a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  return serialize([...SOCIAL_TIE_HEADERS], rows, config.format);
}
