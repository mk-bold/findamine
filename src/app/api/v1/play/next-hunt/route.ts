import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { canAccessHunt } from "@/lib/hunts/review";
import { PLAYABLE_HUNT_STATUSES } from "@/lib/play/active-hunt-builder";
import { nextHuntAfter } from "@/lib/hunts/second-hunt";
import { completedSessionsFor } from "@/lib/services/second-hunt";
import { internalError } from "@/lib/utils/internal-error";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/v1/play/next-hunt?after=<huntId>: the hunt the summary screen
 * suggests after the player finishes `after` (lib/hunts/second-hunt).
 *
 *   200 { next: { id, title } }  The Getaway, after a first hunt
 *   200 { next: null }           nothing to suggest (already played it, it
 *                                isn't open, or `after` is The Getaway)
 *
 * Self-scoped: reads only the caller's own finished sessions.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    const after = request.nextUrl.searchParams.get("after");
    if (!after) throw new ApiError(400, "after is required");

    const supabase = await createSupabaseServiceClient();
    const finished = await completedSessionsFor(supabase, user.id).catch((err: unknown) => {
      throw internalError("/api/v1/play/next-hunt", { message: err instanceof Error ? err.message : String(err) });
    });
    const next = nextHuntAfter(after, finished);
    if (!next) return Response.json({ next: null }, { headers: NO_STORE });

    // Only suggest it while it can actually be played by this player.
    const { data: hunt } = await supabase
      .from("hunts")
      .select("id, title, status, created_by, review_status, deleted_at")
      .eq("id", next.id)
      .maybeSingle();
    const open = !!hunt && !hunt.deleted_at && PLAYABLE_HUNT_STATUSES.includes(hunt.status) && (await canAccessHunt(supabase, hunt, user));
    return Response.json({ next: open ? { id: hunt.id, title: hunt.title } : null }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
