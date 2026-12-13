import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { canAccessHunt } from "@/lib/hunts/review";
import { computeHuntReputation, reputationEnabled } from "@/lib/hunts/reputation";

const ROUTE = "/api/v1/hunts/[id]/reputation";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!reputationEnabled()) {
      return Response.json({ enabled: false });
    }
    const { id: huntId } = await params;
    const user = await getAuthUser(request);

    const supabase = await createSupabaseServiceClient();
    const { data: hunt, error: huntErr } = await supabase
      .from("hunts")
      .select("id, created_by, status, review_status")
      .eq("id", huntId)
      .is("deleted_at", null)
      .maybeSingle();

    if (huntErr) throw internalError(ROUTE, huntErr);
    if (!hunt) throw new ApiError(404, "Hunt not found");

    const allowed = await canAccessHunt(
      supabase,
      { created_by: hunt.created_by ?? "", status: hunt.status, review_status: hunt.review_status ?? null },
      user
    );
    if (!allowed) throw new ApiError(404, "Hunt not found");

    const [{ data: ratings, error: ratErr }, { data: sessions, error: sessErr }] = await Promise.all([
      supabase.from("hunt_ratings").select("user_id, rating").eq("hunt_id", huntId).limit(500),
      supabase
        .from("play_sessions")
        .select("user_id")
        .eq("hunt_id", huntId)
        .eq("status", "completed")
        .limit(1000),
    ]);

    if (ratErr) throw internalError(ROUTE, ratErr);
    if (sessErr) throw internalError(ROUTE, sessErr);

    const eligibleUserIds = new Set((sessions ?? []).map((s) => s.user_id as string));
    const summary = computeHuntReputation({
      creatorId: hunt.created_by ?? null,
      ratings: (ratings ?? []) as Array<{ user_id: string; rating: number | null }>,
      eligibleUserIds,
      completionCount: (sessions ?? []).length,
    });

    return Response.json({ enabled: true, reputation: summary });
  } catch (error) {
    return errorResponse(error);
  }
}
