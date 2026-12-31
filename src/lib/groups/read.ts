/** Reading groups. Only an active member gets anything back. */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { getBlockSets, hiddenUserIds } from "@/lib/moderation/blocks";
import { filterProfileForViewer, type VisibilityOverrides } from "@/lib/utils/privacy";
import { getViewerRelationships } from "@/lib/utils/viewer";
import { GROUP_NOT_FOUND_MESSAGE, groupError } from "./errors";
import type { GroupRole, GroupRow } from "./membership";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

const GROUP_COLUMNS = "id, name, status, created_at, archived_at";
/** The most groups one list returns. */
const LIST_LIMIT = 100;

export interface GroupSummary extends GroupRow {
  your_role: GroupRole;
  member_count: number;
}

export interface GroupMemberView {
  user_id: string;
  role: GroupRole;
  joined_at: string;
  /** Null when this member's own privacy settings hide it from the viewer. */
  display_name: string | null;
  avatar_url: string | null;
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

async function countMembers(supabase: ServiceClient, groupId: string): Promise<number> {
  const { count, error } = await supabase
    .from("group_members")
    .select("id", { count: "exact", head: true })
    .eq("group_id", groupId)
    .eq("status", "active");
  if (error) throw groupError("groups.count", error);
  return count ?? 0;
}

/** The viewer's current groups, newest membership first. Archived ones are left out. */
export async function listMyGroups(supabase: ServiceClient, userId: string): Promise<GroupSummary[]> {
  const { data: memberships, error } = await supabase
    .from("group_members")
    .select("group_id, role")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("joined_at", { ascending: false });
  if (error) throw groupError("groups.list", error);
  const mine = (memberships || []) as { group_id: string; role: GroupRole }[];
  if (mine.length === 0) return [];

  const { data: groups, error: groupsError } = await supabase
    .from("groups")
    .select(GROUP_COLUMNS)
    .in("id", mine.map((m) => m.group_id))
    .eq("status", "active");
  if (groupsError) throw groupError("groups.list", groupsError);
  const byId = new Map(((groups || []) as GroupRow[]).map((g) => [g.id, g]));

  const shown = mine.flatMap((m) => {
    const group = byId.get(m.group_id);
    return group ? [{ ...group, your_role: m.role }] : [];
  }).slice(0, LIST_LIMIT);
  return Promise.all(shown.map(async (g) => ({ ...g, member_count: await countMembers(supabase, g.id) })));
}

/**
 * One group with its members, for an active member. Anyone else, and any
 * unknown id, gets the same 404, so the answer never confirms a group exists.
 *
 * Names and avatars follow each person's existing privacy settings; sharing a
 * group does not move the viewer into a closer audience. Two people where
 * either blocked the other do not see each other listed, except that an owner
 * or moderator still gets the row, without name or avatar, so that blocking a
 * moderator is not a way to become impossible to remove.
 */
export async function loadGroupForMember(
  supabase: ServiceClient,
  groupId: string,
  viewerId: string
): Promise<{ group: GroupSummary; members: GroupMemberView[] }> {
  const { data: own, error: ownError } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", viewerId)
    .eq("status", "active")
    .maybeSingle();
  if (ownError) throw groupError("groups.read", ownError);
  if (!own) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);
  const yourRole = own.role as GroupRole;

  const [groupResult, membersResult, blocks] = await Promise.all([
    supabase.from("groups").select(GROUP_COLUMNS).eq("id", groupId).maybeSingle(),
    supabase
      .from("group_members")
      .select(
        "user_id, role, joined_at, user:users!user_id(display_name, avatar_url, profile_visibility, profile_visibility_overrides)"
      )
      .eq("group_id", groupId)
      .eq("status", "active")
      .order("joined_at"),
    getBlockSets(supabase, viewerId),
  ]);
  if (groupResult.error) throw groupError("groups.read", groupResult.error);
  if (membersResult.error) throw groupError("groups.read", membersResult.error);
  if (!groupResult.data) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);

  const rows = (membersResult.data || []) as unknown as MemberWithUser[];
  const relationships = await getViewerRelationships(viewerId, rows.map((r) => r.user_id));
  const hidden = hiddenUserIds(blocks);

  const members = rows
    .filter((r) => yourRole !== "member" || !hidden.has(r.user_id))
    .map((r) => ({
      user_id: r.user_id,
      role: r.role,
      joined_at: r.joined_at,
      ...(hidden.has(r.user_id)
        ? { display_name: null, avatar_url: null }
        : filterProfileForViewer(
            { ...r.user, profile_visibility: r.user?.profile_visibility ?? undefined },
            relationships.get(r.user_id) ?? "public",
            { viewerId, overrides: r.user?.profile_visibility_overrides }
          )),
    }));

  return {
    group: { ...(groupResult.data as GroupRow), your_role: yourRole, member_count: rows.length },
    members,
  };
}
