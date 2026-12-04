import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { MODERATOR_ROLES } from "@/lib/moderation/roles";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import {
  APP_FEEDBACK_TABLE,
  FEEDBACK_NOT_READY,
  FEEDBACK_STATUSES,
  isFeedbackStatus,
  isMissingTableError,
} from "@/lib/feedback/app-feedback";
import { writeAudit } from "../../_lib/audit";

const ROUTE = "/api/v1/admin/app-feedback/[id]";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/v1/admin/app-feedback/:id (admins only): set the status.
 * Body: { status: "new" | "seen" | "fixed", note? }
 * → { ok, id, status }
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    const user = await getAuthUser(request);
    requireRole(user, ...MODERATOR_ROLES);

    if (!UUID_RE.test(id)) throw new ApiError(400, "Not a feedback id");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (!isFeedbackStatus(body.status)) {
      throw new ApiError(400, `Invalid status. Valid: ${FEEDBACK_STATUSES.join(", ")}`);
    }
    const status = body.status;
    const update: Record<string, unknown> = {
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    };
    if (typeof body.note === "string") update.admin_note = body.note.trim().slice(0, 1000) || null;

    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from(APP_FEEDBACK_TABLE)
      .update(update)
      .eq("id", id)
      .select("id, status")
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) throw new ApiError(503, FEEDBACK_NOT_READY);
      throw internalError(ROUTE, error, "Couldn't update that item. Please try again.");
    }
    if (!data) throw new ApiError(404, "Feedback not found");

    await writeAudit(supabase, {
      user_id: user.id,
      action: "update",
      entity_type: "app_feedback",
      entity_id: id,
      new_values: { op: "app_feedback_status", status },
    });

    return Response.json({ ok: true, id, status });
  } catch (error) {
    return errorResponse(error);
  }
}
