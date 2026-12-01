import { NextRequest, after } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { playLimiter } from "@/lib/utils/rate-limit";
import { internalError } from "@/lib/utils/internal-error";
import { isStopSafetyCategory, STOP_SAFETY_CATEGORIES } from "@/lib/safety/stop-reports";
import { fileReport } from "@/lib/safety/file-report";
import { OUT_OF_ORDER_MESSAGE, loadSessionStops } from "../../_lib/stop-access";
import { getCompletion, insertCompletion } from "../../_lib/completions";
import { updateSessionTotals } from "../../_lib/session-totals";

const ROUTE = "/api/v1/play/[huntId]/skip-unsafe";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_COMMENT = 1000;

const SKIP_MESSAGE = "We skipped this stop and told our team. Thanks for keeping everyone safe.";
const ALREADY_DONE_MESSAGE = "You've already finished this stop.";

/**
 * POST /api/v1/play/[huntId]/skip-unsafe
 *   { find_id, category: "unsafe_place" | "private_property" | "closed_changed", comment? }
 *   → { skipped: true, hidden, message }
 *
 * "This stop isn't safe or I can't get in" (plan section 8.6). The player
 * leaves their current stop without being stuck on it:
 *   1. the stop is reported, through the same code as POST /api/v1/reports
 *      (lib/safety/file-report.ts), so it reaches the admin queue and counts
 *      toward hiding the stop (D13);
 *   2. the stop is marked done for this session with zero points and
 *      metadata.skipped_unsafe = true. It counts toward finishing the hunt,
 *      but adds no points and no time to the leaderboard tiebreak, so a skip
 *      costs the player that stop's points and nothing else.
 *
 * Only a stop open to the player in their active session can be skipped:
 * the stop their clue order is on (any open stop when every clue is out), on
 * a scheduled hunt released and inside the hunt's window. A stop that is
 * already on hold needs no skip: it is out of the hunt for the player already,
 * so the report is filed and nothing is written to their progress.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ huntId: string }> }) {
  try {
    assertTrustedOrigin(request);
    const { huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await playLimiter.check(request, user.id);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const findId = body?.find_id;
    const category = body?.category;
    const comment = typeof body?.comment === "string" ? body.comment.trim() : "";
    if (typeof findId !== "string" || !UUID_RE.test(findId)) throw new ApiError(400, "find_id must be a stop id");
    if (!isStopSafetyCategory(category)) {
      throw new ApiError(400, `Invalid category. Valid: ${STOP_SAFETY_CATEGORIES.join(", ")}`);
    }
    if (comment.length > MAX_COMMENT) throw new ApiError(400, "Please keep your note under 1,000 characters.");

    const supabase = await createSupabaseServiceClient();
    const { data: session, error: sessionError } = await supabase
      .from("play_sessions")
      .select("id, metadata")
      .eq("hunt_id", huntId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (sessionError) throw internalError(ROUTE, sessionError);
    if (!session) throw new ApiError(404, "No active play session");

    const stops = await loadSessionStops(supabase, { huntId, userId: user.id, session, route: ROUTE });
    const report = () =>
      fileReport(supabase, { id: user.id, role: user.role }, {
        category,
        target_type: "find",
        target_id: findId,
        comment,
      });

    // Already on hold and not finished: it is out of this player's hunt.
    if (stops.heldIds.has(findId) && !stops.completedIds.has(findId)) {
      const filed = await report();
      after(filed.followUp);
      return Response.json({ skipped: true, hidden: true, message: SKIP_MESSAGE });
    }

    if (!stops.ordered.some((f) => f.id === findId)) throw new ApiError(404, "Find not found");
    if (stops.completedIds.has(findId)) throw new ApiError(409, ALREADY_DONE_MESSAGE);
    if (!stops.isOpen(findId)) throw new ApiError(409, OUT_OF_ORDER_MESSAGE);

    // Report first: the report keeps the clue only if the player had started
    // the stop, which the completion row written below would otherwise fake.
    const filed = await report();

    const now = new Date().toISOString();
    const skipMeta = { skipped_unsafe: true, skip_category: category, skipped_at: now };
    const markSkipped = async (row: { id: string; metadata: Record<string, unknown> | null }) => {
      const { data, error } = await supabase
        .from("find_completions")
        .update({ completed_at: now, score: 0, metadata: { ...(row.metadata ?? {}), ...skipMeta } })
        .eq("id", row.id)
        .is("completed_at", null)
        .select("id");
      if (error) throw internalError(ROUTE, error);
      // Finished in another request (an answer) in the meantime: that stands.
      if (!data || data.length === 0) throw new ApiError(409, ALREADY_DONE_MESSAGE);
    };

    const existing = await getCompletion(supabase, session.id, findId);
    if (existing) {
      if (existing.completed_at) throw new ApiError(409, ALREADY_DONE_MESSAGE);
      await markSkipped(existing);
    } else {
      // Skipped before it was started: no start time, and the stops route
      // keeps it a placeholder (nothing about the place is released).
      const inserted = await insertCompletion(supabase, session.id, findId, {
        score: 0,
        completed_at: now,
        metadata: { ...skipMeta, skipped_before_start: true },
      });
      if (!inserted.created) {
        if (inserted.row.completed_at) throw new ApiError(409, ALREADY_DONE_MESSAGE);
        await markSkipped(inserted.row);
      }
    }

    await updateSessionTotals(supabase, session.id, huntId);

    after(filed.followUp);
    return Response.json({ skipped: true, hidden: filed.held, message: SKIP_MESSAGE });
  } catch (error) {
    return errorResponse(error);
  }
}
