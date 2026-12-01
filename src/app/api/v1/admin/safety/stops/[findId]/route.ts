import { NextRequest, after } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { MODERATOR_ROLES } from "@/lib/moderation/roles";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { notifyOfStopHold } from "@/lib/moderation/notify";
import { StopHoldError } from "@/lib/safety/stop-holds";
import { STOP_ACTIONS, applyStopAction, isStopAction } from "@/lib/safety/safety-queue";
import { writeAudit } from "../../../_lib/audit";

const ROUTE = "/api/v1/admin/safety/stops/[findId]";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/v1/admin/safety/stops/:findId (admins only): act on one stop.
 *
 * Body: { action, note?, removal_request_id? }
 *   hide             put the stop on hold (players stop getting it). With
 *                    removal_request_id the hold is for that request, which is
 *                    marked actioned. The hunt's creator is told.
 *   release          end the hold (note required). Pending safety reports on
 *                    the stop are dismissed with the note.
 *   keep_hidden      keep the hold and close the stop's pending reports.
 *   resolve_reports  close the pending reports on a stop that isn't held.
 *   dismiss_reports  dismiss them (no problem found).
 * → { ok, action, held, reports_closed }
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ findId: string }> }) {
  try {
    assertTrustedOrigin(request);
    const { findId } = await params;
    const user = await getAuthUser(request);
    requireRole(user, ...MODERATOR_ROLES);

    if (!UUID_RE.test(findId)) throw new ApiError(400, "Not a stop id");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (!isStopAction(body.action)) throw new ApiError(400, `Invalid action. Valid: ${STOP_ACTIONS.join(", ")}`);
    const note = typeof body.note === "string" ? body.note.slice(0, 1000) : null;
    const removalRequestId = typeof body.removal_request_id === "string" ? body.removal_request_id : null;
    if (removalRequestId && !UUID_RE.test(removalRequestId)) throw new ApiError(400, "Not a removal request id");

    const supabase = await createSupabaseServiceClient();
    let result;
    try {
      result = await applyStopAction(supabase, { findId, adminId: user.id, action: body.action, note, removalRequestId });
    } catch (err) {
      if (err instanceof StopHoldError) throw internalError(ROUTE, err.dbError, "Couldn't update that stop. Please try again.");
      throw err;
    }

    await writeAudit(supabase, {
      user_id: user.id,
      action: "update",
      entity_type: "find",
      entity_id: findId,
      new_values: {
        op: `stop_safety_${result.action}`,
        hold_id: result.hold?.id ?? null,
        removal_request_id: removalRequestId,
        reports_closed: result.reportsClosed,
        note,
      },
    });

    if (result.placed && result.huntId && result.holdReason) {
      const { huntId, holdReason } = result;
      after(() => notifyOfStopHold(supabase, { findId, huntId, reason: holdReason, reportCount: 0 }));
    }

    const held = result.action === "release" ? false : !!result.hold && !result.hold.released_at;
    return Response.json({ ok: true, action: result.action, held, reports_closed: result.reportsClosed });
  } catch (error) {
    return errorResponse(error);
  }
}
