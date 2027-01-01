import { NextRequest } from "next/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { getBoardVisibility, isBoardVisibility, setBoardVisibility } from "@/lib/groups/board-visibility";
import { openGroupRequest, parseGroupId, readBody } from "@/lib/groups/request";

type Context = { params: Promise<{ id: string }> };

/** GET: whether the caller is shown on this group's board. Nobody can ask about anyone else. */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "read");
    const groupId = parseGroupId((await params).id);
    return Response.json({ board_visibility: await getBoardVisibility(supabase, groupId, user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** PATCH { board_visibility: "shown" | "hidden" }: change the caller's own setting, from the next read on. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const { user, supabase } = await openGroupRequest(request, "write");
    const groupId = parseGroupId((await params).id);
    const { board_visibility: wanted } = await readBody(request);
    if (!isBoardVisibility(wanted)) throw new ApiError(400, "Choose shown or hidden.");
    return Response.json({ board_visibility: await setBoardVisibility(supabase, groupId, user.id, wanted) });
  } catch (error) {
    return errorResponse(error);
  }
}
