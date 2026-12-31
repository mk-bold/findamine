import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { inviteRedeemLimiter } from "@/lib/utils/rate-limit";
import { internalError } from "@/lib/utils/internal-error";
import { logger } from "@/lib/utils/logger";
import { hashInviteCode, normalizeInviteCode } from "@/lib/hunts/builder-invites";
import { mayHoldBuilderAccess } from "@/lib/hunts/builder-rules";

const ROUTE = "/api/v1/hunt-builder/redeem";
/** One answer for every code that doesn't work, so replies say nothing about which codes exist. */
const BAD_CODE = "That code didn't work. Check it, or ask whoever sent it for a new one.";
const INELIGIBLE = "This account can't build hunts. Hunt building is for adult accounts.";

/**
 * POST /api/v1/hunt-builder/redeem { code }: use an invite code to get hunt
 * building access. → { access: true, already: boolean }
 *
 * The database function does the work in one transaction (migration 104): a
 * code is never used more times than it allows, and someone who already has
 * access gets a success without using the code up.
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await inviteRedeemLimiter.check(request, user.id);
    // Decided by the account alone, before the code is looked at.
    if (!mayHoldBuilderAccess(user.role)) throw new ApiError(403, INELIGIBLE);

    const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
    const code = normalizeInviteCode(body?.code);
    if (!code) throw new ApiError(400, BAD_CODE);

    const supabase = await createSupabaseServiceClient();
    const { data: outcome, error } = await supabase.rpc("redeem_hunt_builder_invite", {
      p_user_id: user.id,
      p_code_hash: hashInviteCode(code),
    });
    if (error) throw internalError(ROUTE, error);

    switch (outcome) {
      case "granted":
        logger.info("hunt_builder.invite_redeemed", { userId: user.id });
        return Response.json({ access: true, already: false });
      case "already":
        return Response.json({ access: true, already: true });
      case "ineligible":
        throw new ApiError(403, INELIGIBLE);
      case "invalid":
        throw new ApiError(400, BAD_CODE);
      default:
        throw internalError(ROUTE, { message: `unexpected outcome: ${String(outcome)}` });
    }
  } catch (error) {
    return errorResponse(error);
  }
}
