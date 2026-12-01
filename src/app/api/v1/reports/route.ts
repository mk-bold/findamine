import { NextRequest, after } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { authLimiter } from "@/lib/utils/rate-limit";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { fileReport, reportReplyMessage } from "@/lib/safety/file-report";

/**
 * Report a problem: a player flags a chat message, kudos, wall post, shoutout,
 * user, hunt, review or find for moderator review (/admin/moderation).
 *
 * Body: { category, target_type, target_id, comment?, block? }
 *   block: true also blocks the author of the reported item.
 *
 * The reported item's author and text are snapshotted onto the report so a
 * moderator can act on it even after it changes. Reported chat messages and
 * kudos are hidden from the reporter straight away (see the chat/kudos GETs).
 *
 * A hunt stop can also be reported as an unsafe place, private property or
 * closed (lib/safety/stop-reports.ts). Those go to /admin/moderation/safety,
 * email admins at once, and two players' unsafe or private reports hide the
 * stop until review (lib/safety/file-report.ts, lib/safety/stop-holds.ts).
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await authLimiter.check(request, user.id);

    const body = await request.json().catch(() => null);
    const supabase = await createSupabaseServiceClient();
    const filed = await fileReport(supabase, { id: user.id, role: user.role }, body ?? {});

    after(filed.followUp);

    return Response.json({
      reported: true,
      blocked: filed.blocked,
      message: reportReplyMessage(filed),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
