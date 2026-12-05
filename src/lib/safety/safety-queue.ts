import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/utils/api-auth";
import { STOP_SAFETY_CATEGORIES } from "@/lib/safety/stop-reports";
import {
  BASE_HOLD_COLUMNS,
  HOLD_COLUMNS,
  StopHoldError,
  countPendingSafetyItems,
  getOpenHold,
  placeHold,
  releaseHold,
  type HoldReason,
  type StopHold,
} from "@/lib/safety/stop-holds";

/**
 * The stop safety queue (/admin/moderation/safety): stops on hold, stop
 * safety reports on stops that are not held, and property-owner removal
 * requests, with the actions an admin takes on them. Admin only: the routes
 * under /api/v1/admin/safety check the role before calling anything here.
 */

export const SAFETY_QUEUE_PATH = "/admin/moderation/safety";
const SAFETY_REASONS = [...STOP_SAFETY_CATEGORIES] as string[];
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

export interface QueueReport {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  reporter_id: string | null;
  /** The stop's clue when the reporter had started it (report-targets.ts). */
  content_snapshot: string | null;
}

export interface QueueStop {
  find_id: string;
  hunt_id: string | null;
  hunt_title: string | null;
  /** 1-based, in the creator's order of live stops. Null for a deleted stop. */
  stop_number: number | null;
  place_name: string | null;
  place_address: string | null;
  latitude: number | null;
  longitude: number | null;
  deleted: boolean;
}

export interface HeldStopItem extends QueueStop {
  hold: StopHold;
  reports: QueueReport[];
  /** Different players among the reports. */
  reporter_count: number;
  pending_reports: number;
}

export interface ReportedStopItem extends QueueStop {
  reports: QueueReport[];
  reporter_count: number;
}

export interface RemovalRequestItem {
  id: string;
  hunt_id: string | null;
  find_id: string | null;
  hunt_title: string | null;
  place_description: string;
  requester_name: string;
  requester_email: string;
  relationship: string;
  reason: string;
  details: string | null;
  status: string;
  respond_by: string;
  created_at: string;
  /** The respond-by time has passed. */
  overdue: boolean;
  /** The linked stop is on hold now. */
  stop_held: boolean;
}

export interface SafetyFeedbackItem {
  id: string;
  kind: string;
  message: string | null;
  status: string;
  context: Record<string, unknown> | null;
  created_at: string;
}

export interface SafetyQueue {
  held: HeldStopItem[];
  reported: ReportedStopItem[];
  removal_requests: RemovalRequestItem[];
  safety_feedback: SafetyFeedbackItem[];
  pending_count: number | null;
}

type DbError = { code?: string; message?: string } | null;

function fail(context: string, error: DbError): never {
  throw new StopHoldError(context, error ?? { message: "unknown error" });
}

const distinctReporters = (reports: QueueReport[]) => new Set(reports.map((r) => r.reporter_id).filter(Boolean)).size;

interface FindRow {
  id: string;
  hunt_id: string;
  sort_order: number | null;
  deleted_at: string | null;
  locations?: { name?: string | null; address?: string | null; latitude?: number | null; longitude?: number | null } | null;
}

/** Hunt titles, stop numbers and places for the stops in the queue. */
async function describeStops(supabase: SupabaseClient, findIds: string[]): Promise<Map<string, QueueStop>> {
  const out = new Map<string, QueueStop>();
  if (findIds.length === 0) return out;
  const { data: finds, error } = await supabase
    .from("finds")
    .select("id, hunt_id, sort_order, deleted_at, locations(name, address, latitude, longitude)")
    .in("id", findIds);
  if (error) fail("describeStops", error);
  const rows = (finds ?? []) as unknown as FindRow[];
  const huntIds = [...new Set(rows.map((f) => f.hunt_id).filter(Boolean))];

  const [huntsRes, siblingsRes] = await Promise.all([
    huntIds.length
      ? supabase.from("hunts").select("id, title").in("id", huntIds)
      : Promise.resolve({ data: [], error: null }),
    huntIds.length
      ? supabase.from("finds").select("id, hunt_id, sort_order").in("hunt_id", huntIds).is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (huntsRes.error) fail("describeStops.hunts", huntsRes.error);
  if (siblingsRes.error) fail("describeStops.siblings", siblingsRes.error);
  const titles = new Map(((huntsRes.data ?? []) as { id: string; title: string | null }[]).map((h) => [h.id, h.title]));
  const siblings = (siblingsRes.data ?? []) as { id: string; hunt_id: string; sort_order: number | null }[];

  for (const find of rows) {
    const order = siblings
      .filter((s) => s.hunt_id === find.hunt_id)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const index = order.findIndex((s) => s.id === find.id);
    const place = Array.isArray(find.locations) ? find.locations[0] : find.locations;
    out.set(find.id, {
      find_id: find.id,
      hunt_id: find.hunt_id,
      hunt_title: titles.get(find.hunt_id) ?? null,
      stop_number: index >= 0 ? index + 1 : null,
      place_name: place?.name ?? null,
      place_address: place?.address ?? null,
      latitude: place?.latitude ?? null,
      longitude: place?.longitude ?? null,
      deleted: !!find.deleted_at,
    });
  }
  return out;
}

const unknownStop = (findId: string): QueueStop => ({
  find_id: findId,
  hunt_id: null,
  hunt_title: null,
  stop_number: null,
  place_name: null,
  place_address: null,
  latitude: null,
  longitude: null,
  deleted: true,
});

/** Everything the safety queue page shows. */
export async function loadSafetyQueue(supabase: SupabaseClient, now: Date = new Date()): Promise<SafetyQueue> {
  const [initialHoldsRes, pendingRes, requestsRes, safetyFeedbackRes] = await Promise.all([
    supabase.from("stop_safety_holds").select(HOLD_COLUMNS).is("released_at", null).order("held_at", { ascending: true }),
    supabase
      .from("moderation_reports")
      .select("id, entity_id, reason, details, status, created_at, reporter_id, content_snapshot")
      .eq("entity_type", "content")
      .in("reason", SAFETY_REASONS)
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    supabase
      .from("removal_requests")
      .select(
        "id, hunt_id, find_id, place_description, requester_name, requester_email, relationship, reason, details, status, respond_by, created_at"
      )
      .eq("status", "pending")
      .order("respond_by", { ascending: true }),
    supabase
      .from("app_feedback")
      .select("id, kind, message, status, context, created_at")
      .eq("is_safety", true)
      .neq("status", "fixed")
      .order("created_at", { ascending: true })
      .limit(50),
  ]);
  let holdsData: unknown[] | null = initialHoldsRes.data;
  let holdsError = initialHoldsRes.error;
  if (holdsError?.code === "42703") {
    const fallbackHolds = await supabase
      .from("stop_safety_holds")
      .select(BASE_HOLD_COLUMNS)
      .is("released_at", null)
      .order("held_at", { ascending: true });
    holdsData = fallbackHolds.data;
    holdsError = fallbackHolds.error;
  }
  if (holdsError && !MISSING_TABLE.has(holdsError.code ?? "")) fail("loadSafetyQueue.holds", holdsError);
  if (pendingRes.error) fail("loadSafetyQueue.reports", pendingRes.error);
  if (requestsRes.error && !MISSING_TABLE.has(requestsRes.error.code ?? "")) {
    fail("loadSafetyQueue.requests", requestsRes.error);
  }
  const safetyFeedbackMissing =
    safetyFeedbackRes.error && (MISSING_TABLE.has(safetyFeedbackRes.error.code ?? "") || safetyFeedbackRes.error.code === "42703");
  if (safetyFeedbackRes.error && !safetyFeedbackMissing) {
    fail("loadSafetyQueue.safetyFeedback", safetyFeedbackRes.error);
  }

  const holds = (holdsError ? [] : holdsData ?? []) as StopHold[];
  const heldIds = new Set(holds.map((h) => h.find_id));
  const pending = (pendingRes.data ?? []) as (QueueReport & { entity_id: string })[];

  // Held stops: every report not dismissed (some may be actioned already,
  // when an admin chose to keep the stop hidden).
  const heldReportsRes = heldIds.size
    ? await supabase
        .from("moderation_reports")
        .select("id, entity_id, reason, details, status, created_at, reporter_id, content_snapshot")
        .eq("entity_type", "content")
        .in("entity_id", [...heldIds])
        .in("reason", SAFETY_REASONS)
        .neq("status", "dismissed")
        .order("created_at", { ascending: true })
    : { data: [], error: null };
  if (heldReportsRes.error) fail("loadSafetyQueue.heldReports", heldReportsRes.error);
  const heldReports = (heldReportsRes.data ?? []) as (QueueReport & { entity_id: string })[];

  const requests = (requestsRes.error ? [] : requestsRes.data ?? []) as Omit<
    RemovalRequestItem,
    "overdue" | "stop_held" | "hunt_title"
  >[];

  const reportedIds = [...new Set(pending.map((r) => r.entity_id).filter((id) => !heldIds.has(id)))];
  const stops = await describeStops(supabase, [...new Set([...heldIds, ...reportedIds])]);

  const requestHuntIds = [...new Set(requests.map((r) => r.hunt_id).filter((id): id is string => !!id))];
  const huntTitles = new Map<string, string | null>();
  if (requestHuntIds.length) {
    const { data, error } = await supabase.from("hunts").select("id, title").in("id", requestHuntIds);
    if (error) fail("loadSafetyQueue.requestHunts", error);
    for (const h of (data ?? []) as { id: string; title: string | null }[]) huntTitles.set(h.id, h.title);
  }

  const strip = (row: QueueReport & { entity_id: string }): QueueReport => ({
    id: row.id,
    reason: row.reason,
    details: row.details,
    status: row.status,
    created_at: row.created_at,
    reporter_id: row.reporter_id,
    content_snapshot: row.content_snapshot,
  });
  const held: HeldStopItem[] = holds.map((hold) => {
    const reports = heldReports.filter((r) => r.entity_id === hold.find_id).map(strip);
    return {
      ...(stops.get(hold.find_id) ?? unknownStop(hold.find_id)),
      hunt_id: hold.hunt_id,
      hold,
      reports,
      reporter_count: distinctReporters(reports),
      pending_reports: reports.filter((r) => r.status === "pending").length,
    };
  });

  const reported: ReportedStopItem[] = reportedIds.map((findId) => {
    const reports = pending.filter((r) => r.entity_id === findId).map(strip);
    return { ...(stops.get(findId) ?? unknownStop(findId)), reports, reporter_count: distinctReporters(reports) };
  });

  const nowMs = now.getTime();
  const removal_requests: RemovalRequestItem[] = requests.map((r) => ({
    ...r,
    hunt_title: r.hunt_id ? huntTitles.get(r.hunt_id) ?? null : null,
    overdue: Date.parse(r.respond_by) < nowMs,
    stop_held: !!r.find_id && heldIds.has(r.find_id),
  }));

  const safety_feedback = (safetyFeedbackRes.error ? [] : safetyFeedbackRes.data ?? []) as SafetyFeedbackItem[];

  return { held, reported, removal_requests, safety_feedback, pending_count: await countPendingSafetyItems(supabase) };
}

// ── Actions ────────────────────────────────────────────────────

export const STOP_ACTIONS = ["hide", "release", "keep_hidden", "resolve_reports", "dismiss_reports"] as const;
export type StopAction = (typeof STOP_ACTIONS)[number];

export function isStopAction(value: unknown): value is StopAction {
  return typeof value === "string" && (STOP_ACTIONS as readonly string[]).includes(value);
}

/** Close the stop's pending safety reports. Returns how many changed. */
async function closeStopReports(
  supabase: SupabaseClient,
  findId: string,
  status: "actioned" | "dismissed",
  adminId: string,
  actionTaken: string
): Promise<number> {
  const { data, error } = await supabase
    .from("moderation_reports")
    .update({ status, reviewed_by: adminId, action_taken: actionTaken.slice(0, 500) })
    .eq("entity_type", "content")
    .eq("entity_id", findId)
    .in("reason", SAFETY_REASONS)
    .eq("status", "pending")
    .select("id");
  if (error) fail("closeStopReports", error);
  return (data ?? []).length;
}

export interface StopActionInput {
  findId: string;
  adminId: string;
  action: StopAction;
  /** Required to release a hold. */
  note: string | null;
  /** Hide for this removal request (D19): links it and marks it actioned. */
  removalRequestId?: string | null;
}

export interface StopActionResult {
  action: StopAction;
  hold: StopHold | null;
  /** A new hold was placed: tell the hunt's creator (notifyOfStopHold). */
  placed: boolean;
  reportsClosed: number;
  huntId: string | null;
  holdReason: HoldReason | null;
}

/** Hide, release or keep hidden a stop, or close its reports. Throws ApiError for a bad request. */
export async function applyStopAction(supabase: SupabaseClient, input: StopActionInput): Promise<StopActionResult> {
  const { findId, adminId, action } = input;
  const note = input.note?.trim() || null;
  const base = { action, placed: false, reportsClosed: 0, holdReason: null as HoldReason | null };

  if (action === "hide") {
    const { data: find, error } = await supabase.from("finds").select("id, hunt_id").eq("id", findId).maybeSingle();
    if (error) fail("applyStopAction.find", error);
    const huntId = (find as { hunt_id?: string } | null)?.hunt_id;
    if (!huntId) throw new ApiError(404, "Stop not found");

    let removalRequestId: string | null = null;
    if (input.removalRequestId) {
      const { data: request, error: requestError } = await supabase
        .from("removal_requests")
        .select("id")
        .eq("id", input.removalRequestId)
        .maybeSingle();
      if (requestError) fail("applyStopAction.request", requestError);
      if (!request) throw new ApiError(404, "Removal request not found");
      removalRequestId = input.removalRequestId;
    }

    const reason: HoldReason = removalRequestId ? "removal_request" : "admin";
    const { placed, hold } = await placeHold(supabase, { findId, huntId, reason, heldBy: adminId, removalRequestId });
    const reportsClosed = await closeStopReports(supabase, findId, "actioned", adminId, note ?? "Stop hidden from players.");
    if (removalRequestId) {
      const { error: updateError } = await supabase
        .from("removal_requests")
        .update({
          status: "actioned",
          reviewed_by: adminId,
          reviewed_at: new Date().toISOString(),
          action_taken: (note ?? "Stop hidden from players.").slice(0, 1000),
        })
        .eq("id", removalRequestId)
        .eq("status", "pending");
      if (updateError) fail("applyStopAction.requestUpdate", updateError);
    }
    return { ...base, hold, placed, reportsClosed, huntId, holdReason: reason };
  }

  if (action === "release") {
    if (!note) throw new ApiError(400, "Add a note saying why the stop is safe to show again.");
    const released = await releaseHold(supabase, { findId, releasedBy: adminId, note: note.slice(0, 1000) });
    if (!released) throw new ApiError(404, "This stop isn't on hold.");
    const reportsClosed = await closeStopReports(supabase, findId, "dismissed", adminId, `Released: ${note}`);
    return { ...base, hold: released, reportsClosed, huntId: released.hunt_id };
  }

  if (action === "keep_hidden") {
    const hold = await getOpenHold(supabase, findId);
    if (!hold) throw new ApiError(404, "This stop isn't on hold.");
    const reportsClosed = await closeStopReports(supabase, findId, "actioned", adminId, note ?? "Kept hidden.");
    return { ...base, hold, reportsClosed, huntId: hold.hunt_id };
  }

  // Reports on a stop that is not held: dealt with (resolve) or not a problem (dismiss).
  const status = action === "resolve_reports" ? "actioned" : "dismissed";
  const reportsClosed = await closeStopReports(
    supabase,
    findId,
    status,
    adminId,
    note ?? (status === "actioned" ? "Dealt with." : "No action needed.")
  );
  return { ...base, hold: null, reportsClosed, huntId: null };
}

/** Close a removal request with a note. Throws ApiError for a bad request. */
export async function reviewRemovalRequest(
  supabase: SupabaseClient,
  input: { id: string; adminId: string; status: "actioned" | "dismissed"; note: string | null }
): Promise<{ id: string; status: string }> {
  const note = input.note?.trim() || null;
  if (input.status === "dismissed" && !note) throw new ApiError(400, "Add a note saying why no action is needed.");
  const { data, error } = await supabase
    .from("removal_requests")
    .update({
      status: input.status,
      reviewed_by: input.adminId,
      reviewed_at: new Date().toISOString(),
      action_taken: (note ?? "Done.").slice(0, 1000),
    })
    .eq("id", input.id)
    .select("id, status");
  if (error) fail("reviewRemovalRequest", error);
  const row = ((data ?? []) as { id: string; status: string }[])[0];
  if (!row) throw new ApiError(404, "Removal request not found");
  return row;
}
