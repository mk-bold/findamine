import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { openGroupRequest, parseGroupId, readBody } from "@/lib/groups/request";
import { agreeToGroupSharing } from "@/lib/groups/sharing";

/**
 * POST { sharing_version }: the caller, already a member, agrees to the current
 * sharing notice. `sharing_version` names the notice they were shown.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const groupId = parseGroupId((await params).id);
    await agreeToGroupSharing(supabase, groupId, user.id, (await readBody(request)).sharing_version);
    return Response.json({ sharing_agreed: true });
  } catch (error) {
    return errorResponse(error);
  }
}
