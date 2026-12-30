import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { maxPlayersForSubscription } from "@/lib/billing/plans";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    const [{ data: sub }, { data: passes }] = await Promise.all([
      supabase
        .from("user_subscriptions")
        .select("plan_key, status, current_period_end, cancel_at_period_end, stripe_customer_id")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("hunt_event_passes")
        .select("id, hunt_id, max_players, status, created_at")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    const activePasses = passes || [];
    const maxPlayers = maxPlayersForSubscription(sub?.plan_key, sub?.status, activePasses.length > 0);

    return Response.json({
      plan_key: sub?.plan_key ?? "free",
      status: sub?.status ?? "inactive",
      current_period_end: sub?.current_period_end ?? null,
      cancel_at_period_end: sub?.cancel_at_period_end ?? false,
      has_customer: Boolean(sub?.stripe_customer_id),
      event_passes: activePasses,
      max_players_per_hunt: maxPlayers,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
