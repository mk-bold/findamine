import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { createGroup } from "@/lib/groups/membership";
import { listMyGroups } from "@/lib/groups/read";
import { openGroupRequest, parseGroupName, readBody } from "@/lib/groups/request";

/** GET: the groups the caller is in. There is no list of anyone else's. */
export async function GET(request: NextRequest) {
  try {
    const { user, supabase } = await openGroupRequest(request, "read");
    return Response.json({ groups: await listMyGroups(supabase, user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST { name }: create a group. The caller becomes its owner. */
export async function POST(request: NextRequest) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const name = parseGroupName((await readBody(request)).name, user.role);
    const { id, status, created_at, archived_at, name: saved } = await createGroup(supabase, user.id, name);
    return Response.json(
      { group: { id, name: saved, status, created_at, archived_at, your_role: "owner", member_count: 1 } },
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
