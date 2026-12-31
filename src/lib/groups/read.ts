/** Reading groups. Only an active member gets anything back. */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { displayAvatarUrls } from "@/lib/media/avatar-display";
import { getBlockSets, hiddenUserIds } from "@/lib/moderation/blocks";
import { loadGroupAudience, type AudienceMember } from "./audience";
import { GROUP_NOT_FOUND_MESSAGE, groupError } from "./errors";
import type { GroupRole, GroupRow } from "./membership";
import { pausedByStudy } from "./study-pause";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

const GROUP_COLUMNS = "id, name, status, created_at, archived_at";
/** The most groups one list returns. */
const LIST_LIMIT = 100;

export interface GroupSummary extends GroupRow {
  your_role: GroupRole;
  /** The members the viewer can see listed, so it never gives away a block or a study. */
  member_count: number;
}

export interface GroupMemberView {
  /** This stay in this group. Names the member to the group's own routes, and says nothing about who it is. */
  member_id: string;
  /** Null without a name to show: an id says who somebody is as well as a name does. */
  user_id: string | null;
  is_you: boolean;
  role: GroupRole;
  joined_at: string;
  /** Null when the viewer may not see it (audience.ts). */
  display_name: string | null;
  /** A short-lived link to the photo. Null when there is none, or the viewer may not see it or the name. */
  avatar_url: string | null;
  /**
   * Different hunts finished. Null when there is nothing to show: none yet, or
   * kept private. The two look alike so that nobody's choice stands out. The
   * viewer's own row always has the number.
   */
  finished_hunts: number | null;
}

export interface GroupDetail {
  group: GroupSummary;
  /** The viewer agreed to the current sharing notice. Until then their own profile settings apply. */
  sharing_agreed: boolean;
  members: GroupMemberView[];
}

/** Blocked pairs are not listed to each other, except to those who may have to remove someone. */
export function isListed(viewerRole: GroupRole, blocked: boolean): boolean {
  return viewerRole !== "member" || !blocked;
}

/** A photo gives away who it is, and so does its link: the path has their id. So no photo without a name. */
function withoutTraces(member: AudienceMember): AudienceMember {
  return member.display_name?.trim() ? member : { ...member, display_name: null, avatar_url: null };
}

async function activeMemberIds(supabase: ServiceClient, groupId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId)
    .eq("status", "active");
  if (error) throw groupError("groups.count", error);
  return (data || []).map((m: { user_id: string }) => m.user_id);
}

/** Finished hunts for the members who share them with the viewer; nobody else is asked about. */
async function loadFinishedHunts(supabase: ServiceClient, members: AudienceMember[]): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc("get_finished_hunt_counts", {
    p_user_ids: members.filter((m) => m.sharesFinishedHunts).map((m) => m.user_id),
  });
  if (error) throw groupError("groups.finished_hunts", error);
  const rows = (data || []) as { user_id: string; finished_hunts: number }[];
  return new Map(rows.map((r) => [r.user_id, r.finished_hunts]));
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
  const [blocks, memberIds] = await Promise.all([
    getBlockSets(supabase, userId),
    Promise.all(shown.map((g) => activeMemberIds(supabase, g.id))),
  ]);
  const blocked = hiddenUserIds(blocks);
  const paused = await pausedByStudy(supabase, memberIds.flat());
  return shown.map((g, i) => ({
    ...g,
    member_count: memberIds[i].filter((id) => !paused.has(id) && isListed(g.your_role, blocked.has(id))).length,
  }));
}

/**
 * One group with its members, for an active member. Anyone else, and any
 * unknown id, gets the same 404, so the answer never confirms a group exists.
 *
 * What the viewer sees of each person is decided in audience.ts. Two people
 * where either blocked the other do not see each other listed, except that an
 * owner or moderator still gets the row, without name, avatar or account id,
 * so that blocking a moderator is not a way to become impossible to remove.
 * They act on it by member_id. The row is the same whatever the reason there
 * is no name, so it does not say that there is a block.
 *
 * Someone hidden from the board stays in this list, since the group knows who
 * is in it, and their row is the same as if they were shown.
 */
export async function loadGroupForMember(
  supabase: ServiceClient,
  groupId: string,
  viewerId: string
): Promise<GroupDetail> {
  const { viewerRole, viewerAgreed, members } = await loadGroupAudience(supabase, groupId, viewerId);
  const listed = members.filter((m) => isListed(viewerRole, m.blocked)).map((m) => (m.user_id === viewerId ? m : withoutTraces(m)));
  const [groupResult, finished, avatars] = await Promise.all([
    supabase.from("groups").select(GROUP_COLUMNS).eq("id", groupId).maybeSingle(),
    loadFinishedHunts(supabase, listed),
    displayAvatarUrls(supabase, listed.map((m) => m.avatar_url)),
  ]);
  if (groupResult.error) throw groupError("groups.read", groupResult.error);
  if (!groupResult.data) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);

  return {
    group: { ...(groupResult.data as GroupRow), your_role: viewerRole, member_count: listed.length },
    sharing_agreed: viewerAgreed,
    members: listed.map((m) => ({
      member_id: m.member_id,
      user_id: m.display_name === null && m.user_id !== viewerId ? null : m.user_id,
      is_you: m.user_id === viewerId,
      role: m.role,
      joined_at: m.joined_at,
      display_name: m.display_name,
      avatar_url: (m.avatar_url && avatars.get(m.avatar_url)) || null,
      finished_hunts: finished.get(m.user_id) ?? (m.user_id === viewerId ? 0 : null),
    })),
  };
}
