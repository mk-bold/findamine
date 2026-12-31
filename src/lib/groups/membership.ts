/**
 * Every write to groups (issue #57). Each call is one database function from
 * migration 105, which locks the group and checks the acting user's role, the
 * 50-member limit and eligibility in the same transaction, so requests that
 * race cannot break a rule. `actorId` must be the signed-in user's id.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { groupError } from "./errors";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Enforced by private.guard_group_member (migration 105). */
export const GROUP_MAX_MEMBERS = 50;

export type GroupRole = "owner" | "moderator" | "member";
export type GroupStatus = "active" | "archived";

export interface GroupRow {
  id: string;
  name: string;
  status: GroupStatus;
  created_at: string;
  archived_at: string | null;
}

export interface GroupMemberRow {
  id: string;
  group_id: string;
  user_id: string;
  role: GroupRole;
  status: "active" | "left" | "removed";
  joined_at: string;
  left_at: string | null;
}

async function callGroupFunction<T>(
  supabase: ServiceClient,
  name: string,
  args: Record<string, string | null>
): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw groupError(`groups.${name}`, error);
  return data as T;
}

/**
 * Create a group and record the owner's agreement to the sharing notice, both
 * or neither. `sharingVersion` comes from assertSharingAgreed (./sharing.ts).
 */
export function createGroup(
  supabase: ServiceClient,
  ownerId: string,
  name: string,
  sharingVersion: string
): Promise<GroupRow> {
  return callGroupFunction(supabase, "create_group_agreed", {
    p_owner_id: ownerId,
    p_name: name,
    p_sharing_version: sharingVersion,
  });
}

/**
 * Add a player to a group without an invite link. No route exposes this:
 * people join through joinWithInvite (./invites.ts), which checks the link and
 * calls the same database function in one transaction. Someone who was removed
 * from the group can only come back on an invite made after that; without
 * `invitedAt` they are always refused.
 */
export function joinGroup(
  supabase: ServiceClient,
  groupId: string,
  userId: string,
  opts: { invitedAt?: string } = {}
): Promise<GroupMemberRow> {
  return callGroupFunction(supabase, "join_group", {
    p_group_id: groupId,
    p_user_id: userId,
    p_invited_at: opts.invitedAt ?? null,
  });
}

export function renameGroup(supabase: ServiceClient, groupId: string, actorId: string, name: string): Promise<GroupRow> {
  return callGroupFunction(supabase, "rename_group", { p_group_id: groupId, p_actor_id: actorId, p_name: name });
}

export function archiveGroup(supabase: ServiceClient, groupId: string, actorId: string): Promise<GroupRow> {
  return callGroupFunction(supabase, "archive_group", { p_group_id: groupId, p_actor_id: actorId });
}

export function setMemberRole(
  supabase: ServiceClient,
  groupId: string,
  actorId: string,
  userId: string,
  role: Exclude<GroupRole, "owner">
): Promise<GroupMemberRow> {
  return callGroupFunction(supabase, "set_group_member_role", {
    p_group_id: groupId,
    p_actor_id: actorId,
    p_user_id: userId,
    p_role: role,
  });
}

export function removeMember(
  supabase: ServiceClient,
  groupId: string,
  actorId: string,
  userId: string
): Promise<GroupMemberRow> {
  return callGroupFunction(supabase, "remove_group_member", {
    p_group_id: groupId,
    p_actor_id: actorId,
    p_user_id: userId,
  });
}

export function leaveGroup(supabase: ServiceClient, groupId: string, userId: string): Promise<GroupMemberRow> {
  return callGroupFunction(supabase, "leave_group", { p_group_id: groupId, p_user_id: userId });
}

export function transferOwnership(
  supabase: ServiceClient,
  groupId: string,
  actorId: string,
  userId: string
): Promise<GroupMemberRow> {
  return callGroupFunction(supabase, "transfer_group_ownership", {
    p_group_id: groupId,
    p_actor_id: actorId,
    p_user_id: userId,
  });
}
