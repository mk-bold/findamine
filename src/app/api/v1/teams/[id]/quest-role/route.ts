import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { canManageHunt, isActiveMember, loadHunt } from "../../team-rules";
import {
  parseTeamQuestRole,
  readTeamQuestRoles,
  teamRoleCoverage,
  teamRolesEnabled,
  withUpdatedTeamQuestRole,
} from "@/lib/teams/quest-roles";

const ROUTE = "/api/v1/teams/[id]/quest-role";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!teamRolesEnabled()) {
      return Response.json({ enabled: false });
    }
    const { id: teamId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    const { data: team, error } = await supabase
      .from("teams")
      .select("id, hunt_id, metadata")
      .eq("id", teamId)
      .maybeSingle();
    if (error) throw internalError(ROUTE, error);
    if (!team) throw new ApiError(404, "Team not found");

    const hunt = await loadHunt(supabase, team.hunt_id);
    const manager = Boolean(hunt && canManageHunt(user, hunt));
    const member = await isActiveMember(supabase, teamId, user.id);
    if (!member && !manager) {
      throw new ApiError(403, "Only teammates or the hunt organizer can view team roles.");
    }

    const { data: members } = await supabase
      .from("team_members")
      .select("user_id")
      .eq("team_id", teamId)
      .eq("status", "active");
    const activeIds = (members ?? []).map((m) => m.user_id as string);
    const questRoles = readTeamQuestRoles(team.metadata);
    const captain = await isActiveMember(supabase, teamId, user.id, "captain");

    return Response.json({
      enabled: true,
      quest_roles: questRoles,
      coverage: teamRoleCoverage(questRoles, activeIds),
      can_assign_others: captain || manager,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!teamRolesEnabled()) throw new ApiError(404, "Not found");
    assertTrustedOrigin(request);

    const { id: teamId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const body = (await request.json().catch(() => null)) as {
      quest_role?: unknown;
      target_user_id?: unknown;
    } | null;

    const parsed = parseTeamQuestRole(body?.quest_role);
    if (!parsed.ok) throw new ApiError(400, parsed.error);

    const targetUserId =
      typeof body?.target_user_id === "string" && body.target_user_id.trim()
        ? body.target_user_id.trim()
        : user.id;

    const supabase = await createSupabaseServiceClient();
    const { data: team, error } = await supabase
      .from("teams")
      .select("id, hunt_id, metadata")
      .eq("id", teamId)
      .maybeSingle();
    if (error) throw internalError(ROUTE, error);
    if (!team) throw new ApiError(404, "Team not found");

    const hunt = await loadHunt(supabase, team.hunt_id);
    const manager = Boolean(hunt && canManageHunt(user, hunt));
    const captain = await isActiveMember(supabase, teamId, user.id, "captain");

    if (targetUserId === user.id) {
      const selfMember = await isActiveMember(supabase, teamId, user.id);
      if (!selfMember && !manager) {
        throw new ApiError(403, "Join this team first to choose a role.");
      }
    } else if (!captain && !manager) {
      throw new ApiError(403, "Only a team captain or hunt organizer can assign another teammate's role.");
    } else {
      const targetActive = await isActiveMember(supabase, teamId, targetUserId);
      if (!targetActive) {
        throw new ApiError(400, "That player is not an active member of this team.");
      }
    }

    const nextMetadata = withUpdatedTeamQuestRole(team.metadata, targetUserId, parsed.role);
    const { error: updateErr } = await supabase
      .from("teams")
      .update({ metadata: nextMetadata })
      .eq("id", teamId);
    if (updateErr) throw internalError(ROUTE, updateErr);

    const { data: members } = await supabase
      .from("team_members")
      .select("user_id")
      .eq("team_id", teamId)
      .eq("status", "active");
    const activeIds = (members ?? []).map((m) => m.user_id as string);
    const questRoles = readTeamQuestRoles(nextMetadata);

    return Response.json({
      quest_roles: questRoles,
      coverage: teamRoleCoverage(questRoles, activeIds),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
