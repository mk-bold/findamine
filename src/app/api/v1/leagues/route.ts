import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { filterProfileForViewer } from "@/lib/utils/privacy";
import {
  leagueTierForPoints,
  leaguesEnabled,
  mayJoinLeague,
  readLeagueOptIn,
  withLeagueOptIn,
} from "@/lib/social/leagues";

const ROUTE = "/api/v1/leagues";
const WINDOW_DAYS = 30;

export async function GET(request: NextRequest) {
  try {
    if (!leaguesEnabled()) {
      return Response.json({ enabled: false });
    }
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const eligible = mayJoinLeague(user.role);
    const supabase = await createSupabaseServiceClient();
    const { data: me, error: meErr } = await supabase
      .from("users")
      .select("id, metadata")
      .eq("id", user.id)
      .maybeSingle();
    if (meErr) throw internalError(ROUTE, meErr);

    const optedIn = eligible && readLeagueOptIn(me?.metadata);
    if (!eligible || !optedIn) {
      return Response.json({
        enabled: true,
        eligible,
        opted_in: false,
        tier: null,
        standings: [],
      });
    }

    const sinceIso = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
    const { data: optedUsers, error: usersErr } = await supabase
      .from("users")
      .select("id, display_name, avatar_url, role, profile_visibility, metadata")
      .neq("role", "child")
      .is("deleted_at", null)
      .contains("metadata", { league_opt_in: true })
      .limit(200);
    if (usersErr) throw internalError(ROUTE, usersErr);

    const userIds = (optedUsers ?? []).map((u) => u.id as string);
    const pointsByUser = new Map<string, number>();
    if (userIds.length > 0) {
      const { data: sessions } = await supabase
        .from("play_sessions")
        .select("user_id, total_score")
        .in("user_id", userIds)
        .gte("started_at", sinceIso)
        .limit(1000);
      for (const s of sessions ?? []) {
        const uid = s.user_id as string;
        const pts = typeof s.total_score === "number" ? s.total_score : 0;
        pointsByUser.set(uid, (pointsByUser.get(uid) ?? 0) + pts);
      }
    }

    const myPoints = pointsByUser.get(user.id) ?? 0;
    const myTier = leagueTierForPoints(myPoints);

    const standings = (optedUsers ?? [])
      .map((u) => {
        const pts = pointsByUser.get(u.id as string) ?? 0;
        const tier = leagueTierForPoints(pts);
        const visible = filterProfileForViewer(
          {
            display_name: (u.display_name as string | null) ?? null,
            avatar_url: (u.avatar_url as string | null) ?? null,
            profile_visibility: (u.profile_visibility as Record<string, string> | undefined) ?? undefined,
          },
          u.id === user.id ? "self" : "public"
        );
        return {
          user_id: u.id as string,
          is_self: u.id === user.id,
          display_name: u.id === user.id ? "You" : visible.display_name || "Explorer",
          points: pts,
          tier_id: tier.id,
        };
      })
      .filter((row) => row.tier_id === myTier.id)
      .sort((a, b) => b.points - a.points)
      .map((row, idx) => ({ rank: idx + 1, ...row }));

    return Response.json({
      enabled: true,
      eligible: true,
      opted_in: true,
      tier: myTier,
      my_points: myPoints,
      standings,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!leaguesEnabled()) throw new ApiError(404, "Not found");
    assertTrustedOrigin(request);

    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    if (!mayJoinLeague(user.role)) {
      throw new ApiError(403, "Child accounts cannot join open leagues.");
    }

    const body = (await request.json().catch(() => null)) as { opted_in?: unknown } | null;
    if (typeof body?.opted_in !== "boolean") {
      throw new ApiError(400, "opted_in boolean is required");
    }

    const supabase = await createSupabaseServiceClient();
    const { data: me, error: meErr } = await supabase
      .from("users")
      .select("id, metadata")
      .eq("id", user.id)
      .maybeSingle();
    if (meErr) throw internalError(ROUTE, meErr);
    if (!me) throw new ApiError(404, "User not found");

    const nextMeta = withLeagueOptIn(me.metadata, body.opted_in);
    const { error: updErr } = await supabase
      .from("users")
      .update({ metadata: nextMeta })
      .eq("id", user.id);
    if (updErr) throw internalError(ROUTE, updErr);

    return Response.json({ opted_in: body.opted_in });
  } catch (error) {
    return errorResponse(error);
  }
}
