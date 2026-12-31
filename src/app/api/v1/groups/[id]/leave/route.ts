import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { leaveGroup } from "@/lib/groups/membership";
import { openGroupRequest, parseGroupId } from "@/lib/groups/request";

/** POST: leave the group. An owner has to transfer or archive it first. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    await leaveGroup(supabase, parseGroupId((await params).id), user.id);
    return Response.json({ left: true });
  } catch (error) {
    return errorResponse(error);
  }
}
