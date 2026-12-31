import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { joinWithInvite } from "@/lib/groups/invites";
import { openGroupRequest, readBody } from "@/lib/groups/request";
import { groupInviteLimiter } from "@/lib/utils/rate-limit";

/**
 * POST { sharing_version }: join the group an invite link leads to. Sent only
 * when the person confirms on the preview; `sharing_version` names the sharing
 * notice they were shown there (GROUP_SHARING_VERSION).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    await groupInviteLimiter.check(request);
    const { sharing_version } = await readBody(request);
    const group = await joinWithInvite(supabase, (await params).code, user.id, sharing_version);
    return Response.json({ group }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
