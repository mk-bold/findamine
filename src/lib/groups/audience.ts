/**
 * What one member of a group may see of the others (issue #60). The member
 * list (read.ts) and the board (board.ts) both decide here.
 *
 * In order:
 *   1. membership   only active members see anything, and only active members
 *                   are seen. Someone in a running study neither sees nor is
 *                   seen (study-pause.ts), as if they were not a member.
 *   2. blocks       nothing passes between two people where either blocked
 *                   the other
 *   3. exceptions   a rule someone set for this one viewer decides that field
 *   4. agreement    whoever agreed to the current sharing notice, in this group
 *                   and this stay, shows its members their name, avatar, total
 *                   score and hunt history, whatever their profile settings
 *   5. own settings without an agreement, those four reach the viewer exactly
 *                   as they do outside the group. Being in a group together is
 *                   not a team, a class or a follow.
 *   6. hidden       takes someone off the board, and changes nothing else:
 *                   anything else that changed would give them away
 *
 * The agreement is read only here. It must never be used for another field, or
 * outside the group: the notice promises neither.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getBlockSets, hiddenUserIds } from "@/lib/moderation/blocks";
import { ApiError } from "@/lib/utils/api-auth";
import {
  canViewField,
  isVisibilityLevel,
  type ViewerRelationship,
  type VisibilityOverrides,
} from "@/lib/utils/privacy";
import { getViewerRelationships } from "@/lib/utils/viewer";
import { hiddenFromBoard } from "./board-visibility";
import { GROUP_NOT_FOUND_MESSAGE, groupError } from "./errors";
import type { GroupRole } from "./membership";
import { GROUP_SHARING_VERSION } from "./sharing-notice";
import { pausedByStudy } from "./study-pause";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** One active member, as far as the viewer is concerned. */
export interface AudienceMember {
  /** The membership: this person's current stay in this group. */
  member_id: string;
  user_id: string;
  role: GroupRole;
  joined_at: string;
  /** Null when the viewer may not see it. */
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
  /** The viewer's own agreement is to the current notice. Nobody may be told this about someone else. */
  viewerAgreed: boolean;
  /** Active members in the order they joined: blocked people included, anyone in a running study not. */
  members: AudienceMember[];
}

/** The profile fields the sharing notice covers. */
type SharedField = "display_name" | "avatar" | "total_score" | "hunt_history";

interface MemberWithUser {
  id: string;
  user_id: string;
  role: GroupRole;
  joined_at: string;
  user: {
    display_name: string | null;
    avatar_url: string | null;
    profile_visibility: Record<string, string> | null;
    profile_visibility_overrides: VisibilityOverrides | null;
  } | null;
  group_sharing_agreements: { version: string }[] | null;
}

/** An agreement to an earlier wording was to something else, so it doesn't count. */
function hasCurrentAgreement(row: MemberWithUser): boolean {
  return (row.group_sharing_agreements ?? []).some((a) => a.version === GROUP_SHARING_VERSION);
}

function describeMember(
  row: MemberWithUser,
  viewerId: string,
  relationship: ViewerRelationship,
  blocked: boolean,
  hidden: boolean
): AudienceMember {
  const visibility = row.user?.profile_visibility ?? undefined;
  const overrides = row.user?.profile_visibility_overrides;
  const agreed = hasCurrentAgreement(row);
  const shares = (field: SharedField): boolean => {
    if (blocked) return false;
    if (agreed && !isVisibilityLevel(overrides?.[viewerId]?.[field])) return true;
    return canViewField(visibility, relationship, field, { viewerId, overrides });
  };
  return {
    member_id: row.id,
    user_id: row.user_id,
    role: row.role,
    joined_at: row.joined_at,
    display_name: shares("display_name") ? (row.user?.display_name ?? null) : null,
    avatar_url: shares("avatar") ? (row.user?.avatar_url ?? null) : null,
    blocked,
    onBoard: !hidden && shares("total_score"),
    sharesFinishedHunts: shares("hunt_history"),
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
        "id, user_id, role, joined_at, user:users!user_id(display_name, avatar_url, profile_visibility, profile_visibility_overrides), group_sharing_agreements(version)"
      )
      .eq("group_id", groupId)
      .eq("status", "active")
      .order("joined_at"),
    getBlockSets(supabase, viewerId),
    hiddenFromBoard(supabase, groupId),
  ]);
  if (membersResult.error) throw groupError("groups.read", membersResult.error);

  const rows = (membersResult.data || []) as unknown as MemberWithUser[];
  const ids = rows.map((r) => r.user_id);
  const [relationships, paused] = await Promise.all([
    getViewerRelationships(viewerId, ids),
    pausedByStudy(supabase, ids),
  ]);
  // openGroupRequest turned them away already; this holds for any other caller.
  if (paused.has(viewerId)) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);
  const blocked = hiddenUserIds(blocks);
  return {
    viewerId,
    viewerRole: own.role as GroupRole,
    viewerAgreed: rows.some((r) => r.user_id === viewerId && hasCurrentAgreement(r)),
    members: rows.filter((r) => !paused.has(r.user_id)).map((r) =>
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
