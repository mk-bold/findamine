/**
 * Invite links to groups (issue #58). Every write, and the decision whether a
 * link works for someone, is a database function from migration 107, made under
 * the same group lock as joining. `actorId` / `userId` must be the signed-in
 * user's id.
 */

import { randomBytes } from "crypto";
import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { getBlockSets, hiddenUserIds } from "@/lib/moderation/blocks";
import { filterProfileForViewer, type VisibilityOverrides } from "@/lib/utils/privacy";
import { getViewerRelationships } from "@/lib/utils/viewer";
import { GROUP_NOT_ALLOWED_MESSAGE, GROUP_NOT_FOUND_MESSAGE, groupError, inviteError } from "./errors";
import { invitePath, type InvitePreview, type InviteState } from "./invite-rules";
import type { GroupRow } from "./membership";
import { GROUP_SHARING_VERSION } from "./sharing-notice";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

const CODE_BYTES = 16;
const CODE_RE = /^[0-9a-f]{32}$/;
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://findamine.app").replace(/\/+$/, "");

const SHARING_NOT_AGREED_MESSAGE =
  "To join, agree to what the group will see about you. Reload the page to read the latest version.";

interface InviteRow {
  id: string;
  code: string;
  created_by: string | null;
  created_at: string;
  expires_at: string;
}

export interface InviteView {
  id: string;
  url: string;
  created_at: string;
  expires_at: string;
}

export interface ListedInvite extends InviteView {
  /** `name` is null when that person's own settings hide it from the viewer. */
  created_by: { name: string | null; is_you: boolean };
}

function toView(row: InviteRow): InviteView {
  return {
    id: row.id,
    url: `${SITE_URL}${invitePath(row.code)}`,
    created_at: row.created_at,
    expires_at: row.expires_at,
  };
}

/** The display names the viewer may see, by user id. A hidden or blocked person is absent. */
async function visibleNames(
  supabase: ServiceClient,
  viewerId: string,
  userIds: string[]
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const [users, relationships, blocks] = await Promise.all([
    supabase
      .from("users")
      .select("id, display_name, profile_visibility, profile_visibility_overrides")
      .in("id", ids),
    getViewerRelationships(viewerId, ids),
    getBlockSets(supabase, viewerId),
  ]);
  if (users.error) throw groupError("groups.invite_names", users.error);
  const hidden = hiddenUserIds(blocks);
  const rows = (users.data || []) as {
    id: string;
    display_name: string | null;
    profile_visibility: Record<string, string> | null;
    profile_visibility_overrides: VisibilityOverrides | null;
  }[];
  return new Map(
    rows.flatMap((u): [string, string][] => {
      if (hidden.has(u.id)) return [];
      const { display_name: name } = filterProfileForViewer(
        { display_name: u.display_name, profile_visibility: u.profile_visibility ?? undefined },
        relationships.get(u.id) ?? "public",
        { viewerId, overrides: u.profile_visibility_overrides }
      );
      return name ? [[u.id, name]] : [];
    })
  );
}

export async function createInvite(
  supabase: ServiceClient,
  groupId: string,
  actorId: string,
  days: number
): Promise<InviteView> {
  const { data, error } = await supabase.rpc("create_group_invite", {
    p_group_id: groupId,
    p_actor_id: actorId,
    p_code: randomBytes(CODE_BYTES).toString("hex"),
    p_days: days,
  });
  if (error) throw groupError("groups.create_group_invite", error);
  return toView(data as InviteRow);
}

export async function cancelInvite(
  supabase: ServiceClient,
  groupId: string,
  actorId: string,
  inviteId: string
): Promise<void> {
  const { error } = await supabase.rpc("cancel_group_invite", {
    p_group_id: groupId,
    p_actor_id: actorId,
    p_invite_id: inviteId,
  });
  if (error) throw groupError("groups.cancel_group_invite", error);
}

/** The group's live links, newest first, for an owner or moderator. */
export async function listInvites(
  supabase: ServiceClient,
  groupId: string,
  viewerId: string
): Promise<ListedInvite[]> {
  const { data: own, error: ownError } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", viewerId)
    .eq("status", "active")
    .maybeSingle();
  if (ownError) throw groupError("groups.invites", ownError);
  if (!own) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);
  if (own.role !== "owner" && own.role !== "moderator") throw new ApiError(403, GROUP_NOT_ALLOWED_MESSAGE);

  const { data, error } = await supabase
    .from("group_invites")
    .select("id, code, created_by, created_at, expires_at")
    .eq("group_id", groupId)
    .is("cancelled_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw groupError("groups.invites", error);

  const rows = (data || []) as InviteRow[];
  const names = await visibleNames(supabase, viewerId, rows.flatMap((r) => r.created_by ?? []));
  return rows.map((row) => ({
    ...toView(row),
    created_by: { name: names.get(row.created_by ?? "") ?? null, is_you: row.created_by === viewerId },
  }));
}

/**
 * What a link shows one visitor (`viewerId` null: signed out). Never joins.
 *
 * A signed-out visitor learns the group's name and nothing else: enough to
 * recognise the invite, while anyone the link was forwarded to, and any link
 * preview bot, learns nothing about people. The database function already
 * leaves the rest out.
 */
export async function previewInvite(
  supabase: ServiceClient,
  code: string,
  viewerId: string | null
): Promise<InvitePreview> {
  if (!CODE_RE.test(code)) return { state: "not_found", group: null, invited_by: null };
  const { data, error } = await supabase.rpc("preview_group_invite", { p_code: code, p_user_id: viewerId });
  if (error) throw groupError("groups.preview_group_invite", error);
  const [row] = data as {
    state: InviteState;
    group_name: string | null;
    member_count: number | null;
    invited_by: string | null;
  }[];
  const names =
    viewerId && row.invited_by ? await visibleNames(supabase, viewerId, [row.invited_by]) : new Map<string, string>();
  return {
    state: row.state,
    group: row.group_name === null ? null : { name: row.group_name, member_count: row.member_count },
    invited_by: names.get(row.invited_by ?? "") ?? null,
  };
}

/**
 * Join through a link. The use is recorded with the membership, in one
 * transaction.
 *
 * `sharingVersion` is the version of the sharing notice the person agreed to.
 * It must be the current one. It is only checked here, not stored: storing it
 * belongs to the group privacy work (issue #60), which connects at the call to
 * join_group_with_invite below, so that nobody is in without their agreement
 * on record.
 */
export async function joinWithInvite(
  supabase: ServiceClient,
  code: string,
  userId: string,
  sharingVersion: unknown
): Promise<{ id: string; name: string }> {
  if (sharingVersion !== GROUP_SHARING_VERSION) throw new ApiError(400, SHARING_NOT_AGREED_MESSAGE);
  if (!CODE_RE.test(code)) throw inviteError("not_found");
  const { data, error } = await supabase.rpc("join_group_with_invite", { p_code: code, p_user_id: userId });
  if (error) throw groupError("groups.join_group_with_invite", error);
  const group = data as GroupRow;
  return { id: group.id, name: group.name };
}
