import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { archiveGroup } from "@/lib/groups/membership";
import { openGroupRequest, parseGroupId } from "@/lib/groups/request";

/** POST: archive the group. Owner only. Members keep read access. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const group = await archiveGroup(supabase, parseGroupId((await params).id), user.id);
    return Response.json({ group: { id: group.id, status: group.status, archived_at: group.archived_at } });
  } catch (error) {
    return errorResponse(error);
  }
}
