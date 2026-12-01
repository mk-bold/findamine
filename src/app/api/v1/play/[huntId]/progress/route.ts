import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { readNavigationHelp, withoutArrivalDistance } from "@/lib/play/navigation-help";
import { internalError } from "@/lib/utils/internal-error";
import { StopHoldError, listHeldFindIds } from "@/lib/safety/stop-holds";

const ROUTE = "/api/v1/play/[huntId]/progress";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ huntId: string }> }
) {
  try {
    const { huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();

    // The session, the hunt's stops, its settings and its safety holds are independent reads.
    const [{ data: session }, { data: liveFinds }, { data: hunt, error: huntError }, heldIds] = await Promise.all([
      supabase
        .from("play_sessions")
        .select("*, find_completions(*)")
        .eq("hunt_id", huntId)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("finds").select("id").eq("hunt_id", huntId).is("deleted_at", null),
      supabase.from("hunts").select("metadata").eq("id", huntId).maybeSingle(),
      listHeldFindIds(supabase, huntId).catch((err: unknown) => {
        throw internalError(ROUTE, err instanceof StopHoldError ? err.dbError : { message: String(err) });
      }),
    ]);

    if (!session) {
      return Response.json({ session: null, completions: [], total_finds: 0 });
    }
    // Without the hunt's difficulty there is no telling what to leave out:
    // fail rather than read a missing hunt as Easy and send everything.
    if (huntError || !hunt) throw internalError(ROUTE, huntError);

    // Hard hunts give no distance to a stop, so the player's own rows come
    // back without how far off their check-in was (issue #15).
    const completions = withoutArrivalDistance(
      (session.find_completions || []) as {
        find_id: string;
        completed_at: string | null;
        metadata?: Record<string, unknown> | null;
      }[],
      readNavigationHelp(hunt.metadata as Record<string, unknown> | null)
    );

    // A stop on a safety hold is out of the hunt for this player unless they
    // finished it before the hold (D13, _lib/stop-access.ts).
    const finishedIds = new Set(completions.filter((c) => c.completed_at).map((c) => c.find_id));
    const totalFinds = ((liveFinds ?? []) as { id: string }[]).filter(
      (f) => !heldIds.has(f.id) || finishedIds.has(f.id)
    ).length;

    return Response.json({
      session: { ...session, find_completions: completions },
      completions,
      total_finds: totalFinds,
      completed_finds: completions.filter(
        (c: { completed_at: string | null }) => c.completed_at
      ).length,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
