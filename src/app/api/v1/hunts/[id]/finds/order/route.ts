import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { requireHuntBuilder } from "@/lib/hunts/builder-access";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { assertStopSetEditable } from "../../../delivery-guard";
import { notDraftResponse, staleResponse } from "../../../edit-guard";

const ROUTE = "/api/v1/hunts/[id]/finds/order";
/** Far more stops than any hunt has. */
const MAX_STOPS = 200;

function parseOrder(value: unknown, name: string): string[] {
  const ok = Array.isArray(value) && value.length <= MAX_STOPS && value.every((id) => typeof id === "string");
  if (!ok || new Set(value).size !== value.length) throw new ApiError(400, `${name} must list each stop once`);
  return value as string[];
}

/**
 * PUT: put a draft's stops in a new order, all in one statement, so a lost
 * connection never leaves half of them moved.
 *
 * Body: { order, expected }, both lists of stop ids. `expected` is the order
 * the new one was made from; when the stops or their order have changed since,
 * nothing is written and the reply is the 409 described in edit-guard.ts.
 * Reply: { versions: { [stopId]: updated_at } } for the stops that moved.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireHuntBuilder(await getAuthUser(request));
    if (!canUseHuntWorkspace(user)) throw new ApiError(404, "Not found");

    const body = await request.json().catch(() => null);
    const order = parseOrder(body?.order, "order");
    const expected = parseOrder(body?.expected, "expected");

    const supabase = await createSupabaseServiceClient();
    const { data: hunt } = await supabase
      .from("hunts")
      .select("created_by, status, metadata, starts_at, ends_at")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (!hunt) throw new ApiError(404, "Hunt not found");
    if (hunt.created_by !== user.id && !["admin", "researcher"].includes(user.role)) {
      throw new ApiError(403, "You can only edit finds in your own hunts");
    }
    const notDraft = notDraftResponse({ version: null, draftOnly: true }, hunt.status);
    if (notDraft) return notDraft;
    await assertStopSetEditable(supabase, { hunt: { id, ...hunt }, route: ROUTE });

    const { data: live, error: liveError } = await supabase
      .from("finds")
      .select("id, sort_order")
      .eq("hunt_id", id)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true });
    if (liveError) throw internalError(ROUTE, liveError);

    const current = live ?? [];
    const position = new Map(expected.map((stopId, i) => [stopId, i]));
    // Two stops can share a sort_order, and then either may come first.
    const unchanged =
      current.length === expected.length &&
      current.every((stop) => {
        const at = position.get(stop.id);
        return at !== undefined && current[at].sort_order === stop.sort_order;
      });
    if (!unchanged) return staleResponse();
    if (order.length !== expected.length || !order.every((stopId) => position.has(stopId))) {
      throw new ApiError(400, "order must hold the same stops as expected");
    }

    const stored = new Map(current.map((stop) => [stop.id, stop.sort_order]));
    const moved = order.flatMap((stopId, i) => (stored.get(stopId) === i ? [] : [{ id: stopId, hunt_id: id, sort_order: i }]));
    if (moved.length === 0) return Response.json({ versions: {} });
    // Every id was just read from this hunt, so this only ever updates.
    const { data: saved, error } = await supabase.from("finds").upsert(moved, { onConflict: "id" }).select("id, updated_at");
    if (error) throw internalError(ROUTE, error);
    return Response.json({ versions: Object.fromEntries((saved ?? []).map((stop) => [stop.id, stop.updated_at])) });
  } catch (error) {
    return errorResponse(error);
  }
}
