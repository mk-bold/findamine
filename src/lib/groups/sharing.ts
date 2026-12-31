/**
 * Agreeing to what a group's members see (issue #60, migration 108). What the
 * agreement opens is decided in audience.ts; the wording is in sharing-notice.ts.
 *
 * Creating a group (createGroup) and joining one (joinWithInvite) record it in
 * the same transaction. agreeToGroupSharing is for a member who is already in: one from before agreements were stored, or
 * after GROUP_SHARING_VERSION changes, when earlier agreements stop counting.
 */

import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { groupError } from "./errors";
import { GROUP_SHARING_VERSION } from "./sharing-notice";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

export const SHARING_NOT_AGREED_MESSAGE =
  "Please agree to what the group will see about you. Reload the page to read the latest version.";

/** The version the person agreed to, or a 400 unless it is the current one. */
export function assertSharingAgreed(version: unknown): string {
  if (version !== GROUP_SHARING_VERSION) throw new ApiError(400, SHARING_NOT_AGREED_MESSAGE);
  return GROUP_SHARING_VERSION;
}

/** Record your own agreement for your current stay in the group. `userId` must be the signed-in user's id. */
export async function agreeToGroupSharing(
  supabase: ServiceClient,
  groupId: string,
  userId: string,
  version: unknown
): Promise<void> {
  const { error } = await supabase.rpc("agree_to_group_sharing", {
    p_group_id: groupId,
    p_actor_id: userId,
    p_version: assertSharingAgreed(version),
  });
  if (error) throw groupError("groups.agree_to_group_sharing", error);
}
