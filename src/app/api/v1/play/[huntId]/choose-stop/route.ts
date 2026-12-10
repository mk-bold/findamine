import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import {
  availableNextStops,
  branchingHuntsEnabled,
  readBranchingConfig,
  type BranchingStopLike,
} from "@/lib/play/branching-paths";

const ROUTE = "/api/v1/play/[huntId]/choose-stop";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ huntId: string }> }
) {
  try {
    if (!branchingHuntsEnabled()) {
      return Response.json({ enabled: false });
    }
    const { huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    const { data: hunt, error: huntErr } = await supabase
      .from("hunts")
      .select("id, metadata")
      .eq("id", huntId)
      .is("deleted_at", null)
      .maybeSingle();
    if (huntErr) throw internalError(ROUTE, huntErr);
    if (!hunt) throw new ApiError(404, "Hunt not found");

    const config = readBranchingConfig((hunt.metadata as Record<string, unknown> | null) ?? null);
    if (!config) {
      return Response.json({ enabled: true, branching: false, choices: [], path_complete: false });
    }

    const { data: session } = await supabase
      .from("play_sessions")
      .select("id, metadata")
      .eq("hunt_id", huntId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (!session) throw new ApiError(404, "No active play session");

    const [{ data: finds }, { data: completions }] = await Promise.all([
      supabase.from("finds").select("id, title, sort_order").eq("hunt_id", huntId).is("deleted_at", null),
      supabase
        .from("find_completions")
        .select("find_id, completed_at")
        .eq("session_id", session.id)
        .not("completed_at", "is", null)
        .order("completed_at", { ascending: true }),
    ]);

    const findList = (finds ?? []) as Array<BranchingStopLike & { title?: string | null }>;
    const completedIds = (completions ?? []).map((c) => c.find_id as string);
    const chosenPath = Array.isArray((session.metadata as Record<string, unknown> | null)?.chosen_branch_stops)
      ? ((session.metadata as Record<string, unknown>).chosen_branch_stops as string[])
      : [];

    const { unlockedIds, pathComplete } = availableNextStops({
      finds: findList,
      config,
      completedStopIds: completedIds,
      chosenPathIds: chosenPath,
    });
    const byId = new Map(findList.map((f) => [f.id, f]));

    return Response.json({
      enabled: true,
      branching: true,
      choices: unlockedIds.map((id) => ({ id, title: byId.get(id)?.title ?? "Next stop" })),
      path_complete: pathComplete,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ huntId: string }> }
) {
  try {
    if (!branchingHuntsEnabled()) throw new ApiError(404, "Not found");
    assertTrustedOrigin(request);

    const { huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const body = (await request.json().catch(() => null)) as { next_stop_id?: unknown } | null;
    const nextStopId = typeof body?.next_stop_id === "string" ? body.next_stop_id.trim() : "";
    if (!nextStopId) throw new ApiError(400, "next_stop_id is required");

    const supabase = await createSupabaseServiceClient();
    const { data: hunt, error: huntErr } = await supabase
      .from("hunts")
      .select("id, metadata")
      .eq("id", huntId)
      .is("deleted_at", null)
      .maybeSingle();
    if (huntErr) throw internalError(ROUTE, huntErr);
    if (!hunt) throw new ApiError(404, "Hunt not found");

    const config = readBranchingConfig((hunt.metadata as Record<string, unknown> | null) ?? null);
    if (!config) throw new ApiError(400, "This hunt does not use branching paths");

    const { data: session } = await supabase
      .from("play_sessions")
      .select("id, metadata")
      .eq("hunt_id", huntId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (!session) throw new ApiError(404, "No active play session");

    const [{ data: finds }, { data: completions }] = await Promise.all([
      supabase.from("finds").select("id, sort_order").eq("hunt_id", huntId).is("deleted_at", null),
      supabase
        .from("find_completions")
        .select("find_id, completed_at")
        .eq("session_id", session.id)
        .not("completed_at", "is", null)
        .order("completed_at", { ascending: true }),
    ]);

    const existingMeta =
      session.metadata && typeof session.metadata === "object" && !Array.isArray(session.metadata)
        ? (session.metadata as Record<string, unknown>)
        : {};
    const chosenPath = Array.isArray(existingMeta.chosen_branch_stops)
      ? existingMeta.chosen_branch_stops.filter((x): x is string => typeof x === "string")
      : [];

    const { unlockedIds } = availableNextStops({
      finds: (finds ?? []) as BranchingStopLike[],
      config,
      completedStopIds: (completions ?? []).map((c) => c.find_id as string),
      chosenPathIds: chosenPath,
    });

    if (!unlockedIds.includes(nextStopId)) {
      throw new ApiError(400, "That stop is not currently unlocked on your path");
    }

    const updatedChosen = Array.from(new Set([...chosenPath, nextStopId]));
    const { error: updErr } = await supabase
      .from("play_sessions")
      .update({
        metadata: {
          ...existingMeta,
          chosen_branch_stops: updatedChosen,
        },
      })
      .eq("id", session.id);
    if (updErr) throw internalError(ROUTE, updErr);

    return Response.json({ chosen_stop_id: nextStopId, chosen_branch_stops: updatedChosen });
  } catch (error) {
    return errorResponse(error);
  }
}
