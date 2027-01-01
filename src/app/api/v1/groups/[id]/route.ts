import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { renameGroup } from "@/lib/groups/membership";
import { loadGroupForMember } from "@/lib/groups/read";
import { openGroupRequest, parseGroupId, parseGroupName, readBody } from "@/lib/groups/request";

type Context = { params: Promise<{ id: string }> };

/** GET: a group and its members, for an active member only. */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "read");
    const groupId = parseGroupId((await params).id);
    return Response.json(await loadGroupForMember(supabase, groupId, user.id));
  } catch (error) {
    return errorResponse(error);
  }
}

/** PATCH { name }: rename the group. Owner only. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const groupId = parseGroupId((await params).id);
    const name = parseGroupName((await readBody(request)).name, user.role);
    const group = await renameGroup(supabase, groupId, user.id, name);
    return Response.json({ group: { id: group.id, name: group.name, status: group.status } });
  } catch (error) {
    return errorResponse(error);
  }
}
