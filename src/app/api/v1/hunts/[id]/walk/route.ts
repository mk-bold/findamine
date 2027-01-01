import { NextRequest } from "next/server";
import { z } from "zod";
import { requireHuntBuilder } from "@/lib/hunts/builder-access";
import { checkWalk, MAX_WALK_NOTES, type WalkMethod, type WalkState } from "@/lib/hunts/walk";
import { loadWalks, toStopWalk, WALK_COLUMNS } from "@/lib/hunts/walk-store";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";
import { formatDistance } from "@/lib/play/arrival-check";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { notDraftResponse } from "../../edit-guard";

/**
 * Walking a hunt (migration 115): which stops someone has stood at, and their
 * notes about what is there. For the hunt's owner and staff, never players.
 */

const ROUTE = "/api/v1/hunts/[id]/walk";
type Context = { params: Promise<{ id: string }> };

/** The signed-in builder and their hunt, or a refusal. */
async function openHunt(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const user = await requireHuntBuilder(await getAuthUser(request));
  if (!canUseHuntWorkspace(user)) throw new ApiError(404, "Not found");
  const db = await createSupabaseServiceClient();
  const { data: hunt, error } = await db
    .from("hunts")
    .select("id, created_by, status, needs_walk")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw internalError(ROUTE, error);
  if (!hunt) throw new ApiError(404, "Hunt not found");
  if (hunt.created_by !== user.id && !["admin", "researcher"].includes(user.role)) {
    throw new ApiError(403, "You can only walk your own hunts");
  }
  return { db, user, hunt };
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const { db, hunt } = await openHunt(request, context);
    const walks = await loadWalks(db, [hunt.id]).catch((err) => {
      throw internalError(ROUTE, err);
    });
    const state: WalkState = { needsWalk: hunt.needs_walk === true, stops: [...walks.values()] };
    return Response.json(state);
  } catch (error) {
    return errorResponse(error);
  }
}

const Body = z.object({
  find_id: z.string().uuid(),
  notes: z.string().max(MAX_WALK_NOTES, `Keep notes under ${MAX_WALK_NOTES} characters.`).optional(),
  /** Where the phone is. Compared with the pin and then forgotten: it is never stored or logged. */
  position: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).nullable() })
    .optional(),
  /** "I'm here", when GPS can't tell. Recorded as the builder's word, which reviewers see. */
  self: z.literal(true).optional(),
});

/** Saves notes, marks a stop as walked, or both. Reply: { stop } as GET lists it. */
export async function POST(request: NextRequest, context: Context) {
  try {
    const { db, user, hunt } = await openHunt(request, context);
    const notDraft = notDraftResponse({ version: null, draftOnly: true }, hunt.status);
    if (notDraft) return notDraft;

    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "That request isn't right.");
    const { find_id, notes, position, self } = parsed.data;
    if (notes === undefined && !position && !self) throw new ApiError(400, "Nothing to save.");

    const { data: find, error: findError } = await db
      .from("finds")
      .select("id, locations(latitude, longitude)")
      .eq("id", find_id)
      .eq("hunt_id", hunt.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (findError) throw internalError(ROUTE, findError);
    if (!find) throw new ApiError(404, "Stop not found in this hunt");

    const changes: Record<string, unknown> = {};
    if (notes !== undefined) changes.notes = notes.trim() || null;
    if (position || self) {
      const place = (Array.isArray(find.locations) ? find.locations[0] : find.locations) as { latitude: number | null; longitude: number | null } | null;
      if (!place || place.latitude === null || place.longitude === null) throw new ApiError(400, "Put this stop on the map first.");
      const pin = { lat: place.latitude, lng: place.longitude };
      // Their word is the fallback: a position that matches always counts as GPS.
      const verdict = position ? checkWalk(position, pin) : null;
      if (verdict?.kind !== "inside" && !self) {
        return Response.json(
          verdict?.kind === "too_far"
            ? { error: `You're ${formatDistance(verdict.distance)} from the pin. Walk to it, or move the pin to you.`, code: "too_far" }
            : { error: "GPS is too weak here to tell. Step into the open and try again.", code: "weak_gps" },
          { status: 422 }
        );
      }
      const method: WalkMethod = verdict?.kind === "inside" ? "gps" : "self";
      Object.assign(changes, {
        walked_at: new Date().toISOString(), walked_by: user.id, method, pin_latitude: pin.lat, pin_longitude: pin.lng,
      });
    }

    const { data: saved, error } = await db
      .from("hunt_stop_walks")
      .upsert({ find_id, hunt_id: hunt.id, ...changes }, { onConflict: "find_id" })
      .select(WALK_COLUMNS)
      .single();
    if (error) throw internalError(ROUTE, error);
    return Response.json({ stop: toStopWalk(saved as Parameters<typeof toStopWalk>[0]) });
  } catch (error) {
    return errorResponse(error);
  }
}
