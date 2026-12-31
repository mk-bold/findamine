/**
 * Hiding yourself from one group's board (issue #60, migration 108).
 *
 * The setting takes you off the board and changes nothing else, so nobody can
 * learn of it by comparing screens. It is never shown to anyone else, owners and
 * moderators included, and it outlasts leaving: someone who hid and comes back
 * is still hidden.
 *
 * Changes are deliberately not written to privacy_events. The study's exports
 * and dashboard count every row there, so a new kind of row would change the
 * measures already in use.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { GROUP_NOT_FOUND_MESSAGE, groupError } from "./errors";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

export type BoardVisibility = "shown" | "hidden";

export function isBoardVisibility(value: unknown): value is BoardVisibility {
  return value === "shown" || value === "hidden";
}

/** The people in the group who hid themselves. For the server only: never send it to a client. */
export async function hiddenFromBoard(supabase: ServiceClient, groupId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("group_board_settings")
    .select("user_id")
    .eq("group_id", groupId)
    .eq("board_visibility", "hidden");
  // Never guess "shown" when the settings can't be read.
  if (error) throw groupError("groups.board_visibility", error);
  return new Set((data || []).map((r: { user_id: string }) => r.user_id));
}

/** The signed-in member's own setting. 404 unless they are in the group. */
export async function getBoardVisibility(
  supabase: ServiceClient,
  groupId: string,
  userId: string
): Promise<BoardVisibility> {
  const [membership, setting] = await Promise.all([
    supabase
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle(),
    supabase
      .from("group_board_settings")
      .select("board_visibility")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  const error = membership.error ?? setting.error;
  if (error) throw groupError("groups.board_visibility", error);
  if (!membership.data) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);
  return (setting.data?.board_visibility as BoardVisibility | undefined) ?? "shown";
}

/** Change your own setting. `userId` must be the signed-in user's id. */
export async function setBoardVisibility(
  supabase: ServiceClient,
  groupId: string,
  userId: string,
  visibility: BoardVisibility
): Promise<BoardVisibility> {
  const { data, error } = await supabase.rpc("set_group_board_visibility", {
    p_group_id: groupId,
    p_actor_id: userId,
    p_visibility: visibility,
  });
  if (error) throw groupError("groups.set_group_board_visibility", error);
  return data as BoardVisibility;
}
