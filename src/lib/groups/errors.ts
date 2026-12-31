/** Turns the errors raised by the group functions (migration 105) into responses. */

import { ApiError } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { isMissingTable } from "@/lib/moderation/blocks";
import { GROUPS_ADULTS_ONLY_MESSAGE } from "./eligibility";

export const GROUP_NOT_FOUND_MESSAGE = "That group couldn't be found.";
const NOT_READY_MESSAGE = "Groups aren't available yet. Please try again later.";

/** PostgREST code for "that function does not exist" (105 not applied yet). */
const MISSING_FUNCTION = "PGRST202";

const RESPONSES: Readonly<Record<string, readonly [status: number, message: string]>> = {
  group_not_eligible: [403, GROUPS_ADULTS_ONLY_MESSAGE],
  group_not_found: [404, GROUP_NOT_FOUND_MESSAGE],
  group_not_allowed: [403, "Your role in this group doesn't allow that."],
  group_archived: [409, "This group is archived, so it can't be changed."],
  group_full: [409, "This group is full."],
  group_already_member: [409, "You're already in this group."],
  group_member_was_removed: [403, "You were removed from this group, so this invite doesn't work for you."],
  group_member_not_found: [404, "That player isn't in this group."],
  group_member_not_eligible: [409, "That player can't own a group right now."],
  group_invalid_role: [400, "A member's role can be moderator or member."],
  group_owner_must_transfer: [409, "Hand the group to someone else or archive it first."],
  group_already_owner: [409, "You already own this group."],
  group_remove_self: [400, "To take yourself out of the group, leave it instead."],
};

interface DatabaseError {
  code?: string;
  message: string;
}

export function groupError(context: string, error: DatabaseError): ApiError {
  const known = Object.prototype.hasOwnProperty.call(RESPONSES, error.message) ? RESPONSES[error.message] : null;
  if (known) return new ApiError(known[0], known[1]);
  if (isMissingTable(error) || error.code === MISSING_FUNCTION) return new ApiError(503, NOT_READY_MESSAGE);
  return internalError(context, error);
}
