import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { logger } from "@/lib/utils/logger";

const ROUTE = "/api/v1/admin/users/[id]/mfa";

/**
 * Remove all enrolled MFA factors for a user (lost-phone recovery).
 * Admin-only, after verifying the user's identity out of band.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    const adminUser = await getAuthUser(request);
    requireRole(adminUser, "admin");

    if (id === adminUser.id) {
      throw new ApiError(400, "Use Settings to remove your own authenticator app.");
    }

    const supabase = await createSupabaseServiceClient();
    const { data: target, error: lookupError } = await supabase
      .from("users")
      .select("id, auth_id")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();

    if (lookupError) throw internalError(ROUTE, lookupError);
    if (!target?.auth_id) throw new ApiError(404, "User not found");

    const { data: listed, error: listError } = await supabase.auth.admin.mfa.listFactors({
      userId: target.auth_id,
    });
    if (listError) throw internalError(ROUTE, listError);

    const factors = listed?.factors ?? [];
    for (const factor of factors) {
      const { error: delError } = await supabase.auth.admin.mfa.deleteFactor({
        id: factor.id,
        userId: target.auth_id,
      });
      if (delError) throw internalError(ROUTE, delError);
    }

    logger.info("admin.mfa_removed", {
      adminUserId: adminUser.id,
      targetUserId: target.id,
      removedCount: factors.length,
    });

    return Response.json({ removed: factors.length });
  } catch (error) {
    return errorResponse(error);
  }
}
