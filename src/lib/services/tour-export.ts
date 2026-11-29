/**
 * Welcome-tour columns for the participant-level export (study 2026-11-30).
 * Built from behavioral_events rows of event_type "tour"
 * (lib/onboarding/tour-tracking.ts); the raw events are also in
 * dataset=app_events. summarizeTour is pure and unit tested; loadTourColumns
 * does the read.
 *
 * Columns describe the participant's FIRST tour run after enrollment (the
 * first-login tour). Replays from Settings are only counted.
 *  - tour_status: completed | skipped | partial (started, never finished or
 *    skipped) | none (no tour events)
 *  - tour_last_step: step id where the run ended (skip step for skipped)
 *  - tour_last_step_index: 0-based index of that step
 *  - tour_steps_viewed: distinct steps seen in the run
 *  - tour_total_steps: steps in this participant's tour (varies by role/tabs)
 *  - tour_abandon_count: times the participant left the app mid-run
 *  - tour_runs: tour runs recorded in total (first run + replays)
 */

import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { fetchAllByIds } from "@/lib/utils/paginate";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

export interface TourEventLite {
  user_id: string;
  event_name: string | null;
  payload: unknown;
  created_at: string;
}

export type TourStatus = "completed" | "skipped" | "partial" | "none";

export const TOUR_COLUMN_HEADERS: readonly string[] = [
  "tour_status",
  "tour_last_step",
  "tour_last_step_index",
  "tour_steps_viewed",
  "tour_total_steps",
  "tour_abandon_count",
  "tour_runs",
];

function field(e: TourEventLite, key: string): unknown {
  return e.payload && typeof e.payload === "object" ? (e.payload as Record<string, unknown>)[key] : undefined;
}

function text(e: TourEventLite, key: string): string {
  const v = field(e, key);
  return typeof v === "string" ? v : "";
}

function count(e: TourEventLite, key: string): string {
  const v = field(e, key);
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? String(v) : "";
}

/**
 * When the client logged the event. One batch insert gives every row in it the
 * same created_at, so the client timestamp (kept in the payload by
 * events/batch) is what orders events within a batch.
 */
function eventTime(e: TourEventLite): number {
  const client = Date.parse(text(e, "client_ts"));
  return Number.isFinite(client) ? client : Date.parse(e.created_at);
}

/** Tour columns for one participant, from their tour events (any order). Pure. */
export function summarizeTour(events: readonly TourEventLite[]): string[] {
  const ordered = [...events].sort((a, b) => eventTime(a) - eventTime(b));
  const runs = new Map<string, TourEventLite[]>();
  for (const e of ordered) {
    const id = text(e, "run_id");
    if (!id) continue;
    runs.set(id, [...(runs.get(id) ?? []), e]);
  }
  // Map keeps insertion order, so the first key is the earliest run.
  const first = runs.values().next().value as TourEventLite[] | undefined;
  if (!first) return ["none", "", "", "", "", "", "0"];

  const terminal = first.find((e) => e.event_name === "tour_completed" || e.event_name === "tour_skipped");
  const status: TourStatus =
    terminal?.event_name === "tour_completed" ? "completed" : terminal ? "skipped" : "partial";
  const endAt = terminal ?? first[first.length - 1];
  const viewed = new Set(first.filter((e) => e.event_name === "tour_step_viewed").map((e) => text(e, "step_id")));
  viewed.delete("");

  return [
    status,
    text(endAt, "step_id"),
    count(endAt, "step_index"),
    String(viewed.size),
    count(endAt, "total_steps"),
    String(first.filter((e) => e.event_name === "tour_abandoned").length),
    String(runs.size),
  ];
}

/**
 * Tour column block: headers plus a per-user value function. Only events from
 * the enrollment on are used (earlier ones predate consent).
 */
export async function loadTourColumns(
  supabase: ServiceClient,
  enrollments: readonly { user_id: string; enrolled_at: string }[]
): Promise<{ headers: readonly string[]; valuesFor: (userId: string) => string[] }> {
  const enrolledAt = new Map(enrollments.map((e) => [e.user_id, Date.parse(e.enrolled_at)]));
  const rows = await fetchAllByIds<TourEventLite>([...enrolledAt.keys()], (ids, from, to) =>
    supabase
      .from("behavioral_events")
      .select("user_id, event_name, payload, created_at")
      .in("user_id", ids)
      .eq("event_type", "tour")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  const byUser = new Map<string, TourEventLite[]>();
  for (const r of rows) {
    const since = enrolledAt.get(r.user_id);
    if (since === undefined || Date.parse(r.created_at) < since) continue;
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  }
  return {
    headers: TOUR_COLUMN_HEADERS,
    valuesFor: (userId) => summarizeTour(byUser.get(userId) ?? []),
  };
}
