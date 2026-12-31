import { NextRequest } from "next/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { accountOfMember, removeMember, setMemberRole } from "@/lib/groups/membership";
import { openGroupRequest, parseGroupId, parseMemberId, readBody } from "@/lib/groups/request";

type Context = { params: Promise<{ id: string; memberId: string }> };

/** PATCH { role: "moderator" | "member" }: change a member's role. Owner only. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const { id, memberId } = await params;
    const groupId = parseGroupId(id);
    const seat = parseMemberId(memberId);
    const { role } = await readBody(request);
    if (role !== "moderator" && role !== "member") {
      throw new ApiError(400, "A member's role can be moderator or member.");
    }
    const member = await setMemberRole(supabase, groupId, user.id, await accountOfMember(supabase, groupId, seat), role);
    return Response.json({ member: { member_id: seat, role: member.role } });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE: remove a member. The owner may remove anyone else, a moderator only plain members. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const { id, memberId } = await params;
    const groupId = parseGroupId(id);
    await removeMember(supabase, groupId, user.id, await accountOfMember(supabase, groupId, parseMemberId(memberId)));
    return Response.json({ removed: true });
  } catch (error) {
    return errorResponse(error);
  }
}
