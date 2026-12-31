/**
 * Groups are paused for anyone in a running study: the sharing agreement would
 * show things their assigned condition may hide, and the current protocol does
 * not cover groups.
 *
 * The rule is private.in_running_study (migration 105) and only there. It
 * follows the study's own status, so access comes back by itself when the
 * study is completed, or when the person withdraws. Nothing is written: a
 * paused person keeps their memberships, roles, agreements and links, but
 * they can do nothing in groups and no group shows them.
 *
 * Anything that shows group members to each other must leave these people
 * out. loadGroupAudience already does.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { groupError } from "./errors";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Which of these people are in a running study. Never tell anyone else who they are. */
export async function pausedByStudy(supabase: ServiceClient, userIds: readonly string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await supabase.rpc("users_in_running_study", { p_user_ids: [...new Set(userIds)] });
  // Never guess "not in a study" when it can't be read.
  if (error) throw groupError("groups.study_pause", error);
  return new Set((data || []).map((r: { user_id: string }) => r.user_id));
}
