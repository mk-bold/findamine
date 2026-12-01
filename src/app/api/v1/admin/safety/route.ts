import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse } from "@/lib/utils/api-auth";
import { MODERATOR_ROLES } from "@/lib/moderation/roles";
import { internalError } from "@/lib/utils/internal-error";
import { StopHoldError } from "@/lib/safety/stop-holds";
import { loadSafetyQueue } from "@/lib/safety/safety-queue";

const ROUTE = "/api/v1/admin/safety";

/**
 * GET /api/v1/admin/safety (admins only): the stop safety queue. Stops on
 * hold, safety reports on stops that are not held, and pending removal
 * requests, oldest respond-by first.
 * → { held, reported, removal_requests, pending_count }
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, ...MODERATOR_ROLES);

    const supabase = await createSupabaseServiceClient();
    try {
      return Response.json(await loadSafetyQueue(supabase));
    } catch (err) {
      if (err instanceof StopHoldError) throw internalError(ROUTE, err.dbError, "Couldn't load the safety queue.");
      throw err;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
