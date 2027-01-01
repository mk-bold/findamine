import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { generalLimiter } from "@/lib/utils/rate-limit";
import { groupsEnabled } from "@/lib/groups/flag";
import { parseGroupId } from "@/lib/groups/request";
import { canUseWeeklyBoards, loadGroupWeek, loadOpenWeek } from "@/lib/social/weekly-boards";
import { weeklyBoardsEnabled } from "@/lib/social/weekly-flag";

/** The same for every reason, so that it says nothing about a study or an age. */
const NOT_AVAILABLE_MESSAGE = "Weekly boards aren't available for this account.";

/**
 * GET /api/v1/leaderboard/weekly?board=friends | everyone
 * GET /api/v1/leaderboard/weekly?group_id=<id>   members of the group only
 *   → { data: WeekBoard } (lib/social/weekly-boards.ts)
 *
 * This week's board as the caller may see it. A group's board also carries last
 * week's final standings.
 */
export async function GET(request: NextRequest) {
  try {
    if (!weeklyBoardsEnabled()) throw new ApiError(404, "Not found");
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await generalLimiter.check(request, user.id);

    const { searchParams } = new URL(request.url);
    const groupId = searchParams.get("group_id");
    const board = searchParams.get("board");
    if (groupId === null && board !== "friends" && board !== "everyone") {
      throw new ApiError(400, "Choose a board: friends, everyone or a group.");
    }
    if (groupId !== null && !groupsEnabled()) throw new ApiError(404, "Not found");

    const supabase = await createSupabaseServiceClient();
    if (!(await canUseWeeklyBoards(supabase, user))) throw new ApiError(403, NOT_AVAILABLE_MESSAGE);

    const data =
      groupId !== null
        ? await loadGroupWeek(supabase, parseGroupId(groupId), user.id)
        : await loadOpenWeek(supabase, board === "friends" ? "friends" : "everyone", user.id);
    return Response.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
