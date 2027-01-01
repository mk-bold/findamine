import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { accountOfMember, transferOwnership } from "@/lib/groups/membership";
import { openGroupRequest, parseGroupId, parseMemberId, readBody } from "@/lib/groups/request";

/** POST { member_id }: make another member the owner. The old owner becomes a moderator. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const groupId = parseGroupId((await params).id);
    const seat = parseMemberId((await readBody(request)).member_id);
    await transferOwnership(supabase, groupId, user.id, await accountOfMember(supabase, groupId, seat));
    return Response.json({ your_role: "moderator" });
  } catch (error) {
    return errorResponse(error);
  }
}
