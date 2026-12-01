/**
 * dataset=play_sessions: one row per play session, keyed by the stable Study
 * ID (study_enrollments.participant_code) like every other dataset.
 *
 * Carries the clue delivery each session was played under, as recorded by
 * /play/start in play_sessions.metadata (see lib/play/clue-delivery.ts):
 *   clue_delivery     all_at_once | fixed_order | assigned_order | random_order
 *   clue_order_index  assigned_order only: the 0-based order group
 *   navigation_help   easy | medium | hard: the hunt's difficulty, i.e. how
 *                     much navigation help the player had (see
 *                     lib/play/navigation-help.ts). Blank for sessions started
 *                     before the setting existed, which were all played as easy.
 * and whether the hunt is a study hunt (hunt metadata `study_hunt`, "1"/"0"),
 * and which scoring version scored it (hunt metadata `scoring_version`, "1" or
 * "2"; see lib/hunts/scoring-version.ts). A stop is out of 100 on version 1 and
 * out of 1000 on version 2, so scores from the two must not be pooled as they
 * are. The version cannot change once a hunt has been played.
 * Only those allowlisted values leave the metadata, and only when they are
 * well-formed. Sessions from before a person's enrollment (pre-consent) and
 * withdrawn people are left out, matching the other datasets. Cells go through
 * the shared serializer, so the spreadsheet formula guard applies.
 */

import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { fetchAllByIds } from "@/lib/utils/paginate";
import { isClueDelivery, SESSION_ORDER_INDEX_KEY, CLUE_DELIVERY_KEY } from "@/lib/play/clue-delivery";
import { isNavigationHelp, NAVIGATION_HELP_KEY } from "@/lib/play/navigation-help";
import { readStudyHunt } from "@/lib/hunts/delivery-lock";
import { readScoringVersion } from "@/lib/hunts/scoring-version";
import { serialize, type ExportConfig } from "@/lib/services/research-export";
import { daysBetween, loadActiveEnrollments } from "@/lib/services/pilot-export";
import { isSkippedUnsafe } from "@/lib/safety/stop-holds";

export const PLAY_SESSION_HEADERS = [
  "participant_id",
  "session_id",
  "hunt_id",
  "status",
  "started_at",
  "completed_at",
  "days_since_enrollment",
  "clue_delivery",
  "clue_order_index",
  "study_hunt",
  // New columns go last, so the columns before them keep their positions.
  "navigation_help",
  "scoring_version",
  // Hunt performance: the session total, plus stops finished and the sum of
  // their scores from find_completions (a check on total_score).
  "total_score",
  "stops_completed",
  "stop_score_sum",
  // Stops the player skipped as unsafe (plan 8.6). They are saved as done
  // with 0 points so the hunt can finish, but stops_completed leaves them out.
  "stops_skipped_unsafe",
];

export interface SessionExportRow {
  id: string;
  user_id: string;
  hunt_id: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  metadata: Record<string, unknown> | null;
  total_score?: number | null;
}

/** Per-session stop stats from find_completions. */
export interface SessionStopStats {
  completed: number;
  scoreSum: number;
  /** Stops skipped as unsafe; not counted in `completed`. */
  skippedUnsafe?: number;
}

interface EnrollmentKey {
  user_id: string;
  participant_code: string;
  enrolled_at: string;
}

/** [clue_delivery, clue_order_index] from session metadata; "" when absent or malformed. Pure. */
export function sessionDeliveryColumns(metadata: Readonly<Record<string, unknown>> | null | undefined): [string, string] {
  const mode = metadata?.[CLUE_DELIVERY_KEY];
  const index = metadata?.[SESSION_ORDER_INDEX_KEY];
  return [
    isClueDelivery(mode) ? mode : "",
    typeof index === "number" && Number.isInteger(index) && index >= 0 ? String(index) : "",
  ];
}

/** navigation_help from session metadata; "" when absent or malformed. Pure. */
export function sessionNavigationHelpColumn(metadata: Readonly<Record<string, unknown>> | null | undefined): string {
  const level = metadata?.[NAVIGATION_HELP_KEY];
  return isNavigationHelp(level) ? level : "";
}

/** Rows for enrolled people's sessions started on or after their enrollment. Pure. */
export function playSessionRows(
  enrollments: ReadonlyArray<EnrollmentKey>,
  sessions: ReadonlyArray<SessionExportRow>,
  studyHuntIds: ReadonlySet<string>,
  /** Hunts on scoring version 2; every other hunt is on version 1. */
  v2HuntIds: ReadonlySet<string> = new Set(),
  stopStats: ReadonlyMap<string, SessionStopStats> = new Map()
): string[][] {
  const byUser = new Map(enrollments.map((e) => [e.user_id, e]));
  return sessions.flatMap((s) => {
    const e = byUser.get(s.user_id);
    if (!e || !s.started_at || Date.parse(s.started_at) < Date.parse(e.enrolled_at)) return [];
    return [[
      e.participant_code,
      s.id,
      s.hunt_id,
      s.status,
      s.started_at,
      s.completed_at ?? "",
      daysBetween(e.enrolled_at, s.started_at),
      ...sessionDeliveryColumns(s.metadata),
      studyHuntIds.has(s.hunt_id) ? "1" : "0",
      sessionNavigationHelpColumn(s.metadata),
      v2HuntIds.has(s.hunt_id) ? "2" : "1",
      typeof s.total_score === "number" ? String(s.total_score) : "",
      String(stopStats.get(s.id)?.completed ?? 0),
      String(stopStats.get(s.id)?.scoreSum ?? 0),
      String(stopStats.get(s.id)?.skippedUnsafe ?? 0),
    ]];
  });
}

export async function generatePlaySessionsExport(config: ExportConfig): Promise<string> {
  const supabase = await createSupabaseServiceClient();
  const enrollments = await loadActiveEnrollments(supabase, config.studyId);
  if (enrollments.length === 0) return "";

  const sessions = await fetchAllByIds<SessionExportRow>(
    enrollments.map((e) => e.user_id),
    (ids, from, to) =>
      supabase
        .from("play_sessions")
        .select("id, user_id, hunt_id, status, started_at, completed_at, metadata, total_score")
        .in("user_id", ids)
        .order("started_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
  );

  const hunts = await loadHuntFlags(supabase, sessions);
  const stopStats = await loadStopStats(supabase, sessions);
  const rows = playSessionRows(enrollments, sessions, hunts.studyHuntIds, hunts.v2HuntIds, stopStats);
  if (rows.length === 0) return "";
  return serialize(PLAY_SESSION_HEADERS, rows, config.format);
}

/** Stops completed and their score sum per session, from find_completions. */
async function loadStopStats(
  supabase: Awaited<ReturnType<typeof createSupabaseServiceClient>>,
  sessions: ReadonlyArray<SessionExportRow>
): Promise<Map<string, SessionStopStats>> {
  const stats = new Map<string, SessionStopStats>();
  if (sessions.length === 0) return stats;
  const rows = await fetchAllByIds<{
    play_session_id: string;
    completed_at: string | null;
    score: number | null;
    metadata?: unknown;
  }>(
    sessions.map((s) => s.id),
    (ids, from, to) =>
      supabase
        .from("find_completions")
        .select("play_session_id, completed_at, score, metadata")
        .in("play_session_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
  );
  for (const r of rows) {
    if (!r.completed_at) continue;
    const cur = stats.get(r.play_session_id) ?? { completed: 0, scoreSum: 0, skippedUnsafe: 0 };
    if (isSkippedUnsafe(r.metadata)) {
      stats.set(r.play_session_id, { ...cur, skippedUnsafe: (cur.skippedUnsafe ?? 0) + 1 });
      continue;
    }
    stats.set(r.play_session_id, { ...cur, completed: cur.completed + 1, scoreSum: cur.scoreSum + (r.score ?? 0) });
  }
  return stats;
}

interface HuntFlags {
  studyHuntIds: Set<string>;
  v2HuntIds: Set<string>;
}

/**
 * Which of the played hunts are study hunts, and which are on scoring version
 * 2. Reads only those two values from each hunt's metadata.
 */
async function loadHuntFlags(
  supabase: Awaited<ReturnType<typeof createSupabaseServiceClient>>,
  sessions: ReadonlyArray<SessionExportRow>
): Promise<HuntFlags> {
  const huntIds = [...new Set(sessions.map((s) => s.hunt_id))];
  if (huntIds.length === 0) return { studyHuntIds: new Set(), v2HuntIds: new Set() };
  const hunts = await fetchAllByIds<{ id: string; metadata: Record<string, unknown> | null }>(huntIds, (ids, from, to) =>
    supabase.from("hunts").select("id, metadata").in("id", ids).order("id", { ascending: true }).range(from, to)
  );
  return {
    studyHuntIds: new Set(hunts.filter((h) => readStudyHunt(h.metadata)).map((h) => h.id)),
    v2HuntIds: new Set(hunts.filter((h) => readScoringVersion(h.metadata) === 2).map((h) => h.id)),
  };
}
