import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { createGroup } from "@/lib/groups/membership";
import { listMyGroups } from "@/lib/groups/read";
import { openGroupRequest, parseGroupName, readBody } from "@/lib/groups/request";
import { assertSharingAgreed } from "@/lib/groups/sharing";

/** GET: the groups the caller is in. There is no list of anyone else's. */
export async function GET(request: NextRequest) {
  try {
    const { user, supabase } = await openGroupRequest(request, "read");
    return Response.json({ groups: await listMyGroups(supabase, user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * POST { name, sharing_version }: create a group. The caller becomes its owner.
 * `sharing_version` names the sharing notice they were shown and agreed to
 * (GROUP_SHARING_VERSION), as it does when joining.
 */
export async function POST(request: NextRequest) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const body = await readBody(request);
    const name = parseGroupName(body.name, user.role);
    const sharingVersion = assertSharingAgreed(body.sharing_version);
    const { id, status, created_at, archived_at, name: saved } = await createGroup(supabase, user.id, name, sharingVersion);
    return Response.json(
      { group: { id, name: saved, status, created_at, archived_at, your_role: "owner", member_count: 1 } },
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
