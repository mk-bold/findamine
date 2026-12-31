/**
 * What one member of a group may see of the others (issue #60). The member
 * list (read.ts) and the board (board.ts) both decide here.
 *
 * Each layer can only take something away:
 *   1. membership   only active members see anything, and only active members
 *                   are seen
 *   2. blocks       nothing passes between two people where either blocked
 *                   the other
 *   3. own settings each person's name, avatar, total score and hunt history
 *                   reach the viewer exactly as they do outside the group.
 *                   Sharing a group is not a team, a class or a follow, so it
 *                   opens nothing.
 *   4. hidden       someone hidden from the group's board shares no scores or
 *                   finished hunts with it
 *
 * Settings an account started with are treated as chosen. The app cannot tell
 * a person who never looked from one who looked and pressed Save on them,
 * because a save without changes leaves no trace.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getBlockSets, hiddenUserIds } from "@/lib/moderation/blocks";
import { ApiError } from "@/lib/utils/api-auth";
import {
  canViewField,
  filterProfileForViewer,
  type ViewerRelationship,
  type VisibilityOverrides,
} from "@/lib/utils/privacy";
import { getViewerRelationships } from "@/lib/utils/viewer";
import { hiddenFromBoard } from "./board-visibility";
import { GROUP_NOT_FOUND_MESSAGE, groupError } from "./errors";
import type { GroupRole } from "./membership";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** One active member, as far as the viewer is concerned. */
export interface AudienceMember {
  user_id: string;
  role: GroupRole;
  joined_at: string;
  /** Null when this member's own privacy settings, or a block, hide it from the viewer. */
  display_name: string | null;
  avatar_url: string | null;
  /** Either of the two blocked the other. */
  blocked: boolean;
  /** Others: their score may be shown to the viewer on this group's board. The viewer: they are listed on it. */
  onBoard: boolean;
  /** The number of hunts they finished may be shown to the viewer. */
  sharesFinishedHunts: boolean;
}

export interface GroupAudience {
  viewerId: string;
  viewerRole: GroupRole;
  /** Every active member, in the order they joined, blocked people included. */
  members: AudienceMember[];
}

interface MemberWithUser {
  user_id: string;
  role: GroupRole;
  joined_at: string;
  user: {
    display_name: string | null;
    avatar_url: string | null;
    profile_visibility: Record<string, string> | null;
    profile_visibility_overrides: VisibilityOverrides | null;
  } | null;
}

function describeMember(
  row: MemberWithUser,
  viewerId: string,
  relationship: ViewerRelationship,
  blocked: boolean,
  hidden: boolean
): AudienceMember {
  const visibility = row.user?.profile_visibility ?? undefined;
  const viewer = { viewerId, overrides: row.user?.profile_visibility_overrides };
  const isViewer = relationship === "self";
  const shares = (field: string) => !blocked && canViewField(visibility, relationship, field, viewer);
  const identity = blocked
    ? { display_name: null, avatar_url: null }
    : filterProfileForViewer({ ...row.user, profile_visibility: visibility }, relationship, viewer);
  return {
    user_id: row.user_id,
    role: row.role,
    joined_at: row.joined_at,
    ...identity,
    blocked,
    onBoard: !hidden && shares("total_score"),
    sharesFinishedHunts: isViewer || (!hidden && shares("hunt_history")),
  };
}

/**
 * The group as `viewerId` may see it. Anyone who is not an active member, and
 * any unknown group, gets the same 404.
 */
export async function loadGroupAudience(
  supabase: ServiceClient,
  groupId: string,
  viewerId: string
): Promise<GroupAudience> {
  const { data: own, error: ownError } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", viewerId)
    .eq("status", "active")
    .maybeSingle();
  if (ownError) throw groupError("groups.read", ownError);
  if (!own) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);

  const [membersResult, blocks, hidden] = await Promise.all([
    supabase
      .from("group_members")
      .select(
        "user_id, role, joined_at, user:users!user_id(display_name, avatar_url, profile_visibility, profile_visibility_overrides)"
      )
      .eq("group_id", groupId)
      .eq("status", "active")
      .order("joined_at"),
    getBlockSets(supabase, viewerId),
    hiddenFromBoard(supabase, groupId),
  ]);
  if (membersResult.error) throw groupError("groups.read", membersResult.error);

  const rows = (membersResult.data || []) as unknown as MemberWithUser[];
  const relationships = await getViewerRelationships(viewerId, rows.map((r) => r.user_id));
  const blocked = hiddenUserIds(blocks);
  return {
    viewerId,
    viewerRole: own.role as GroupRole,
    members: rows.map((r) =>
      describeMember(
        r,
        viewerId,
        relationships.get(r.user_id) ?? "public",
        blocked.has(r.user_id),
        hidden.has(r.user_id)
      )
    ),
  };
}
