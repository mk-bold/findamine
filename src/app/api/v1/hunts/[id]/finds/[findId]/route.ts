import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { requireHuntBuilder } from "@/lib/hunts/builder-access";
import {
  getAuthUser,
  errorResponse,
  ApiError,
} from "@/lib/utils/api-auth";
import { parseFindFields } from "../../../find-fields";
import {
  assertCleanFindText,
  FIND_REVIEW_KEYS,
  findTextChanged,
  requeuedMessage,
  settleRequeue,
} from "@/lib/hunts/review";
import { internalError } from "@/lib/utils/internal-error";
import { assertStopSetEditable } from "../../../delivery-guard";
import { assertFindContentAllowed } from "../../../find-content-guard";
import { editGuardFrom, editGuardFromQuery, notDraftResponse, staleResponse } from "../../../edit-guard";
import { freezesStops } from "@/lib/hunts/delivery-lock";
import { isScheduledHunt } from "@/lib/hunts/schedule";

const ROUTE = "/api/v1/hunts/[id]/finds/[findId]";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; findId: string }> }
) {
  try {
    const { id, findId } = await params;
    const user = await requireHuntBuilder(await getAuthUser(request));

    const body = await request.json();
    const supabase = await createSupabaseServiceClient();

    // Verify hunt ownership
    const { data: hunt } = await supabase
      .from("hunts")
      .select("created_by, status, review_status, metadata, starts_at, ends_at")
      .eq("id", id)
      .is("deleted_at", null)
      .single();

    if (!hunt) throw new ApiError(404, "Hunt not found");
    if (hunt.created_by !== user.id && !["admin", "researcher"].includes(user.role)) {
      throw new ApiError(403, "You can only edit finds in your own hunts");
    }
    const guard = editGuardFrom(body);
    const notDraft = notDraftResponse(guard, hunt.status);
    if (notDraft) return notDraft;

    const updates = parseFindFields(body);
    if (Object.keys(updates).length === 0) {
      throw new ApiError(400, "No editable fields provided");
    }
    assertCleanFindText(updates);
    // A stop may only point at a place, challenge and primer its builder may read.
    await assertFindContentAllowed(supabase, { user, huntId: id, fields: updates, route: ROUTE });

    // Moving a stop is a stop-set change: frozen on a locked study hunt (or
    // one with assigned orders). Re-saving a stop at its current position is fine.
    if (updates.sort_order !== undefined && (freezesStops(hunt.metadata as Record<string, unknown> | null) || isScheduledHunt(hunt))) {
      const { data: current } = await supabase
        .from("finds")
        .select("sort_order")
        .eq("id", findId)
        .eq("hunt_id", id)
        .is("deleted_at", null)
        .maybeSingle();
      if (current && current.sort_order !== updates.sort_order) {
        await assertStopSetEditable(supabase, { hunt: { id, status: hunt.status, metadata: hunt.metadata, starts_at: hunt.starts_at, ends_at: hunt.ends_at }, route: ROUTE });
      }
    }

    // On a listed hunt, note whether this edit changes what reviewers approved
    // (the finds trigger applies the same rule in the database, and moves a
    // pending hunt's review_submitted_at forward on any such edit).
    const wasListed = hunt.review_status === "approved" && hunt.status !== "draft";
    let predicted = false;
    if (wasListed) {
      const { data: before } = await supabase
        .from("finds")
        .select(FIND_REVIEW_KEYS.join(", "))
        .eq("id", findId)
        .eq("hunt_id", id)
        .maybeSingle();
      predicted = !!before && findTextChanged(before as unknown as Record<string, unknown>, updates);
    }

    const update = supabase.from("finds").update(updates).eq("id", findId).eq("hunt_id", id).is("deleted_at", null);
    const { data: find, error } = await (guard.version ? update.eq("updated_at", guard.version) : update)
      .select("*, locations(*), tasks(*), primers(*)")
      .maybeSingle();

    if (error) throw internalError("/api/v1/hunts/[id]/finds/[findId]", error);
    // Changed or removed since: either way the caller has to load what is there now.
    if (!find && guard.version) return staleResponse();
    if (!find) throw new ApiError(404, "Stop not found in this hunt");

    if (await settleRequeue(supabase, id, wasListed, predicted)) {
      return Response.json({ find, review_status: "pending", message: requeuedMessage(user.id, hunt.created_by) });
    }

    return Response.json({ find });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; findId: string }> }
) {
  try {
    const { id, findId } = await params;
    const user = await requireHuntBuilder(await getAuthUser(request));

    const supabase = await createSupabaseServiceClient();

    // Verify hunt ownership
    const { data: hunt } = await supabase
      .from("hunts")
      .select("created_by, status, review_status, metadata, starts_at, ends_at")
      .eq("id", id)
      .is("deleted_at", null)
      .single();

    if (!hunt) throw new ApiError(404, "Hunt not found");
    if (hunt.created_by !== user.id && !["admin", "researcher"].includes(user.role)) {
      throw new ApiError(403, "You can only delete finds in your own hunts");
    }
    const guard = editGuardFromQuery(new URL(request.url).searchParams);
    const notDraft = notDraftResponse(guard, hunt.status);
    if (notDraft) return notDraft;
    // A locked study hunt (or one with assigned orders) has frozen stops.
    await assertStopSetEditable(supabase, { hunt: { id, status: hunt.status, metadata: hunt.metadata, starts_at: hunt.starts_at, ends_at: hunt.ends_at }, route: ROUTE });

    const removal = supabase
      .from("finds")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", findId)
      .eq("hunt_id", id)
      .is("deleted_at", null);
    const { data: removed, error } = await (guard.version ? removal.eq("updated_at", guard.version) : removal).select("id");

    if (error) throw internalError("/api/v1/hunts/[id]/finds/[findId]", error);
    if (guard.version && removed?.length === 0) return staleResponse();
    if (!removed || removed.length === 0) throw new ApiError(404, "Stop not found in this hunt");

    return Response.json({ message: "Find deleted" });
  } catch (error) {
    return errorResponse(error);
  }
}
