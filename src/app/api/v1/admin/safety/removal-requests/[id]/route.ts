import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { MODERATOR_ROLES } from "@/lib/moderation/roles";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { StopHoldError } from "@/lib/safety/stop-holds";
import { reviewRemovalRequest } from "@/lib/safety/safety-queue";
import { writeAudit } from "../../../_lib/audit";

const ROUTE = "/api/v1/admin/safety/removal-requests/[id]";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ["actioned", "dismissed"] as const;

/**
 * POST /api/v1/admin/safety/removal-requests/:id (admins only): close a
 * removal request without hiding a stop from here. To hide the stop for the
 * request, use POST /api/v1/admin/safety/stops/:findId with action "hide" and
 * removal_request_id, which also closes the request.
 *
 * Body: { status: "actioned" | "dismissed", note? }  (a note is required to dismiss)
 * → { ok, id, status }
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    const user = await getAuthUser(request);
    requireRole(user, ...MODERATOR_ROLES);

    if (!UUID_RE.test(id)) throw new ApiError(400, "Not a removal request id");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const status = body.status;
    if (status !== "actioned" && status !== "dismissed") {
      throw new ApiError(400, `Invalid status. Valid: ${STATUSES.join(", ")}`);
    }
    const note = typeof body.note === "string" ? body.note.slice(0, 1000) : null;

    const supabase = await createSupabaseServiceClient();
    let row;
    try {
      row = await reviewRemovalRequest(supabase, { id, adminId: user.id, status, note });
    } catch (err) {
      if (err instanceof StopHoldError) {
        throw internalError(ROUTE, err.dbError, "Couldn't update that request. Please try again.");
      }
      throw err;
    }

    // No requester details in the audit row: the request itself keeps them.
    await writeAudit(supabase, {
      user_id: user.id,
      action: "update",
      entity_type: "removal_request",
      entity_id: id,
      new_values: { op: "removal_request_review", status: row.status },
    });

    return Response.json({ ok: true, id: row.id, status: row.status });
  } catch (error) {
    return errorResponse(error);
  }
}
