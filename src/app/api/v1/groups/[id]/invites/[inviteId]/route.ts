import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { cancelInvite } from "@/lib/groups/invites";
import { openGroupRequest, parseGroupId, parseInviteId } from "@/lib/groups/request";

type Context = { params: Promise<{ id: string; inviteId: string }> };

/** DELETE: cancel an invite link. The owner and any moderator may cancel any of them. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const { id, inviteId } = await params;
    await cancelInvite(supabase, parseGroupId(id), user.id, parseInviteId(inviteId));
    return Response.json({ cancelled: true });
  } catch (error) {
    return errorResponse(error);
  }
}
