import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { createInvite, listInvites } from "@/lib/groups/invites";
import { openGroupRequest, parseGroupId, parseInviteDays, readBody } from "@/lib/groups/request";

type Context = { params: Promise<{ id: string }> };

/** GET: the group's live invite links. Owner and moderators only. */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "read");
    return Response.json({ invites: await listInvites(supabase, parseGroupId((await params).id), user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST { expires_in_days?: 1 | 7 | 30 }: make an invite link. Owner and moderators only. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const groupId = parseGroupId((await params).id);
    const days = parseInviteDays((await readBody(request)).expires_in_days);
    return Response.json({ invite: await createInvite(supabase, groupId, user.id, days) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
