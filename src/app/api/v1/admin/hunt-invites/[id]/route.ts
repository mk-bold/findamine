import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { isUuid } from "@/lib/hunts/cover-image";
import { writeAudit } from "../../_lib/audit";

const ROUTE = "/api/v1/admin/hunt-invites/[id]";
const FAILED = "Couldn't cancel that invite. Please try again.";

/**
 * DELETE /api/v1/admin/hunt-invites/:id (admins only): stop a code from
 * working. People who already used it keep their access; turn that off with
 * DELETE /api/v1/admin/hunt-builders/:userId. Revoking twice is fine.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    const user = await getAuthUser(request);
    requireRole(user, "admin");
    if (!isUuid(id)) throw new ApiError(404, "Invite not found");

    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from("hunt_builder_invites")
      .update({ revoked_at: new Date().toISOString(), revoked_by: user.id })
      .eq("id", id)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw internalError(ROUTE, error, FAILED);

    if (!data) {
      const { data: existing, error: readError } = await supabase
        .from("hunt_builder_invites")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (readError) throw internalError(ROUTE, readError, FAILED);
      if (!existing) throw new ApiError(404, "Invite not found");
      return Response.json({ ok: true });
    }

    await writeAudit(supabase, {
      user_id: user.id,
      action: "update",
      entity_type: "hunt_builder_invite",
      entity_id: id,
      new_values: { op: "hunt_invite_revoke" },
    });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
