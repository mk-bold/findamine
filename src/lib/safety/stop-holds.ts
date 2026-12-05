import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_HOLD_THRESHOLD, HOLD_CATEGORIES, STOP_SAFETY_CATEGORIES } from "@/lib/safety/stop-reports";

/**
 * Safety holds on stops (decisions D13 and D19, public.stop_safety_holds,
 * migration 093).
 *
 * A held stop is out of play for every player who has not finished it: the
 * play API stops serving it, does not count it toward finishing the hunt and
 * refuses any work on it (app/api/v1/play/_lib/stop-access.ts). A player who
 * finished it before the hold keeps it and its points.
 *
 * A stop is held when AUTO_HOLD_THRESHOLD different players report it as an
 * unsafe place or private property (checkAutoHold), when an admin hides it
 * for a property owner's removal request, or when an admin hides it by hand.
 * It stays held until an admin releases it. The table allows one open hold
 * per stop (a unique partial index), so two requests racing to hold the same
 * stop both end up with the one hold.
 */

const HOLDS = "stop_safety_holds";
const UNIQUE_VIOLATION = "23505";
/** The table is missing: migration 093 not applied yet (Postgres / PostgREST codes). */
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

export const BASE_HOLD_COLUMNS =
  "id, find_id, hunt_id, reason, report_count, removal_request_id, held_at, held_by, released_at, released_by, release_note";
export const HOLD_COLUMNS = `${BASE_HOLD_COLUMNS}, appeal_note, appealed_at, appealed_by`;

export type HoldReason = "unsafe_reports" | "removal_request" | "admin";

export interface StopHold {
  id: string;
  find_id: string;
  hunt_id: string;
  reason: HoldReason;
  report_count: number;
  removal_request_id: string | null;
  held_at: string;
  held_by: string | null;
  released_at: string | null;
  released_by: string | null;
  release_note: string | null;
  appeal_note?: string | null;
  appealed_at?: string | null;
  appealed_by?: string | null;
}

interface DbError {
  code?: string;
  message?: string;
}

function isMissingTable(error: DbError | null | undefined): boolean {
  return !!error?.code && MISSING_TABLE.has(error.code);
}

/** Thrown for a failed read or write; routes turn it into a 500 without the detail. */
export class StopHoldError extends Error {
  constructor(readonly context: string, readonly dbError: DbError) {
    super(`${context}: ${dbError.message ?? "unknown error"}`);
  }
}

/**
 * The ids of a hunt's stops that are on hold now. Before migration 093 is
 * applied the table is missing and nothing is held.
 */
export async function listHeldFindIds(supabase: SupabaseClient, huntId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from(HOLDS).select("find_id").eq("hunt_id", huntId).is("released_at", null);
  if (error) {
    if (isMissingTable(error)) return new Set();
    throw new StopHoldError("listHeldFindIds", error);
  }
  return new Set(((data ?? []) as { find_id: string }[]).map((row) => row.find_id));
}

/** The stop's open hold, or null. */
export async function getOpenHold(supabase: SupabaseClient, findId: string): Promise<StopHold | null> {
  const initial = await supabase
    .from(HOLDS)
    .select(HOLD_COLUMNS)
    .eq("find_id", findId)
    .is("released_at", null)
    .limit(1);
  let data: unknown[] | null = initial.data;
  let error = initial.error;
  if (error?.code === "42703") {
    const fallback = await supabase
      .from(HOLDS)
      .select(BASE_HOLD_COLUMNS)
      .eq("find_id", findId)
      .is("released_at", null)
      .limit(1);
    data = fallback.data;
    error = fallback.error;
  }
  if (error) {
    if (isMissingTable(error)) return null;
    throw new StopHoldError("getOpenHold", error);
  }
  return ((data ?? []) as StopHold[])[0] ?? null;
}

/** When the stop's last hold was released, or null if it never was. */
async function lastReleaseAt(supabase: SupabaseClient, findId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from(HOLDS)
    .select("released_at")
    .eq("find_id", findId)
    .not("released_at", "is", null)
    .order("released_at", { ascending: false })
    .limit(1);
  if (error) {
    if (isMissingTable(error)) return null;
    throw new StopHoldError("lastReleaseAt", error);
  }
  return ((data ?? []) as { released_at: string }[])[0]?.released_at ?? null;
}

/**
 * How many different players reported the stop as an unsafe place or private
 * property. Dismissed reports never count, and after a release only reports
 * made since then count: a reviewer who released the stop has seen the
 * earlier ones. Stop reports are stored as entity_type "content" (see
 * lib/moderation/report-targets.ts).
 */
export async function countHoldReporters(
  supabase: SupabaseClient,
  findId: string,
  since: string | null = null
): Promise<number> {
  let query = supabase
    .from("moderation_reports")
    .select("reporter_id, created_at")
    .eq("entity_type", "content")
    .eq("entity_id", findId)
    .in("reason", [...HOLD_CATEGORIES])
    .neq("status", "dismissed");
  if (since) query = query.gt("created_at", since);
  const { data, error } = await query;
  if (error) throw new StopHoldError("countHoldReporters", error);
  return new Set(((data ?? []) as { reporter_id: string | null }[]).map((r) => r.reporter_id).filter(Boolean)).size;
}

export interface PlaceHoldInput {
  findId: string;
  huntId: string;
  reason: HoldReason;
  reportCount?: number;
  /** The admin who hid it; null for an automatic hold. */
  heldBy?: string | null;
  removalRequestId?: string | null;
}

/**
 * Hold a stop. `placed` is false when it was already held (the open hold is
 * returned instead): a unique violation means another request got there first.
 */
export async function placeHold(
  supabase: SupabaseClient,
  input: PlaceHoldInput
): Promise<{ placed: boolean; hold: StopHold | null }> {
  const { data, error } = await supabase
    .from(HOLDS)
    .insert({
      find_id: input.findId,
      hunt_id: input.huntId,
      reason: input.reason,
      report_count: input.reportCount ?? 0,
      held_by: input.heldBy ?? null,
      removal_request_id: input.removalRequestId ?? null,
      // Explicit, so the open-hold index (where released_at is null) applies.
      released_at: null,
    })
    .select(HOLD_COLUMNS)
    .single();
  if (!error && data) return { placed: true, hold: data as StopHold };
  if (error?.code === UNIQUE_VIOLATION) return { placed: false, hold: await getOpenHold(supabase, input.findId) };
  throw new StopHoldError("placeHold", error ?? { message: "no row returned" });
}

/** Release the stop's open hold. Returns the released hold, or null if none was open. */
export async function releaseHold(
  supabase: SupabaseClient,
  input: { findId: string; releasedBy: string; note: string | null }
): Promise<StopHold | null> {
  const { data, error } = await supabase
    .from(HOLDS)
    .update({ released_at: new Date().toISOString(), released_by: input.releasedBy, release_note: input.note })
    .eq("find_id", input.findId)
    .is("released_at", null)
    .select(HOLD_COLUMNS);
  if (error) throw new StopHoldError("releaseHold", error);
  return ((data ?? []) as StopHold[])[0] ?? null;
}

export interface AutoHoldResult {
  /** The stop is on hold now (just placed, or already). */
  held: boolean;
  /** This call placed the hold: send the hold alerts. */
  placed: boolean;
  /** Distinct reporters counted (the open hold's count when it was already held). */
  reportCount: number;
  huntId: string | null;
}

/**
 * D13: hold the stop once AUTO_HOLD_THRESHOLD different players have reported
 * it as an unsafe place or private property. Called after each such report.
 */
export async function checkAutoHold(supabase: SupabaseClient, findId: string): Promise<AutoHoldResult> {
  const open = await getOpenHold(supabase, findId);
  if (open) return { held: true, placed: false, reportCount: open.report_count, huntId: open.hunt_id };

  const since = await lastReleaseAt(supabase, findId);
  const reportCount = await countHoldReporters(supabase, findId, since);
  if (reportCount < AUTO_HOLD_THRESHOLD) return { held: false, placed: false, reportCount, huntId: null };

  const { data: find, error } = await supabase.from("finds").select("hunt_id").eq("id", findId).maybeSingle();
  if (error) throw new StopHoldError("checkAutoHold", error);
  const huntId = (find as { hunt_id?: string } | null)?.hunt_id;
  if (!huntId) return { held: false, placed: false, reportCount, huntId: null };

  const { placed } = await placeHold(supabase, { findId, huntId, reason: "unsafe_reports", reportCount });
  return { held: true, placed, reportCount, huntId };
}

/** A completion row the player skipped as unsafe (POST /play/[huntId]/skip-unsafe). */
export function isSkippedUnsafe(metadata: unknown): boolean {
  return !!metadata && typeof metadata === "object" && (metadata as Record<string, unknown>).skipped_unsafe === true;
}

/**
 * Items waiting in /admin/moderation/safety: stops with a pending safety
 * report, plus pending removal requests. Null when it can't be read.
 */
export async function countPendingSafetyItems(supabase: SupabaseClient): Promise<number | null> {
  try {
    const [reports, requests, safetyFeedback] = await Promise.all([
      supabase
        .from("moderation_reports")
        .select("entity_id")
        .in("reason", [...STOP_SAFETY_CATEGORIES])
        .eq("status", "pending"),
      supabase.from("removal_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase
        .from("app_feedback")
        .select("id", { count: "exact", head: true })
        .eq("is_safety", true)
        .neq("status", "fixed"),
    ]);
    if (reports.error) return null;
    const stops = new Set(((reports.data ?? []) as { entity_id: string }[]).map((r) => r.entity_id)).size;
    const pendingRequests = requests.error ? (isMissingTable(requests.error) ? 0 : null) : requests.count ?? 0;
    if (pendingRequests === null) return null;
    const pendingFeedback =
      safetyFeedback.error && (isMissingTable(safetyFeedback.error) || safetyFeedback.error.code === "42703")
        ? 0
        : safetyFeedback.error
          ? 0
          : safetyFeedback.count ?? 0;
    return stops + pendingRequests + pendingFeedback;
  } catch {
    return null;
  }
}
