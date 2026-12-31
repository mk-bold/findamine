import { NextRequest } from "next/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { removeMember, setMemberRole } from "@/lib/groups/membership";
import { openGroupRequest, parseGroupId, parseUserId, readBody } from "@/lib/groups/request";

type Context = { params: Promise<{ id: string; userId: string }> };

/** PATCH { role: "moderator" | "member" }: change a member's role. Owner only. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const { id, userId } = await params;
    const groupId = parseGroupId(id);
    const memberId = parseUserId(userId);
    const { role } = await readBody(request);
    if (role !== "moderator" && role !== "member") {
      throw new ApiError(400, "A member's role can be moderator or member.");
    }
    const member = await setMemberRole(supabase, groupId, user.id, memberId, role);
    return Response.json({ member: { user_id: member.user_id, role: member.role } });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE: remove a member. The owner may remove anyone else, a moderator only plain members. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const { id, userId } = await params;
    await removeMember(supabase, parseGroupId(id), user.id, parseUserId(userId));
    return Response.json({ removed: true });
  } catch (error) {
    return errorResponse(error);
  }
}
