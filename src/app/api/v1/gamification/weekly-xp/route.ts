import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { fetchWeeklyXp, xpWeekAt } from "@/lib/social/weekly-xp";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { generalLimiter } from "@/lib/utils/rate-limit";

/**
 * GET /api/v1/gamification/weekly-xp
 *   → { data: { xp, week_starts_at, week_ends_at } }
 *
 * The caller's own XP for the current week, and nobody else's: there is no
 * parameter for another player. Boards belong to issue #62, where the privacy
 * rules apply. The week's end is the first instant of the next week.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await generalLimiter.check(request, user.id);

    const week = xpWeekAt(new Date());
    const supabase = await createSupabaseServiceClient();
    const totals = await fetchWeeklyXp(supabase, week, [user.id]).catch((error: Error) => {
      throw internalError("gamification.weekly_xp", error);
    });

    return Response.json(
      {
        data: {
          xp: totals.find((t) => t.userId === user.id)?.xp ?? 0,
          week_starts_at: week.startsAt,
          week_ends_at: week.endsAt,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
