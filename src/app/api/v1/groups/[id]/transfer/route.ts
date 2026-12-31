import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { transferOwnership } from "@/lib/groups/membership";
import { openGroupRequest, parseGroupId, parseUserId, readBody } from "@/lib/groups/request";

/** POST { user_id }: make another member the owner. The old owner becomes a moderator. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const groupId = parseGroupId((await params).id);
    const newOwnerId = parseUserId((await readBody(request)).user_id);
    const member = await transferOwnership(supabase, groupId, user.id, newOwnerId);
    return Response.json({ owner_id: member.user_id, your_role: "moderator" });
  } catch (error) {
    return errorResponse(error);
  }
}
