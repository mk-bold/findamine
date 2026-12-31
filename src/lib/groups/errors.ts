/** Turns the errors raised by the group functions (migrations 105 and 107) into responses. */

import { ApiError } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import { isMissingTable } from "@/lib/moderation/blocks";
import { GROUPS_ADULTS_ONLY_MESSAGE } from "./eligibility";
import { GROUPS_STUDY_MESSAGE, INVITE_PROBLEMS, type InviteProblem } from "./invite-rules";

export const GROUP_NOT_FOUND_MESSAGE = "That group couldn't be found.";
export const GROUP_NOT_ALLOWED_MESSAGE = "Your role in this group doesn't allow that.";
const NOT_READY_MESSAGE = "Groups aren't available yet. Please try again later.";

/** PostgREST code for "that function does not exist" (the migration is not applied yet). */
const MISSING_FUNCTION = "PGRST202";

const RESPONSES: Readonly<Record<string, readonly [status: number, message: string]>> = {
  group_not_eligible: [403, GROUPS_ADULTS_ONLY_MESSAGE],
  group_paused_for_study: [403, GROUPS_STUDY_MESSAGE],
  group_not_found: [404, GROUP_NOT_FOUND_MESSAGE],
  group_not_allowed: [403, GROUP_NOT_ALLOWED_MESSAGE],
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
  group_invite_bad_lifetime: [400, "A link can last 1, 7 or 30 days."],
  group_invite_limit: [409, "This group has as many active invite links as it can. Cancel one to make another."],
};

const INVITE_PREFIX = "group_invite_";

export function inviteError(problem: InviteProblem): ApiError {
  const { status, message } = INVITE_PROBLEMS[problem];
  return new ApiError(status, message);
}

function isInviteProblem(value: string): value is InviteProblem {
  return Object.prototype.hasOwnProperty.call(INVITE_PROBLEMS, value);
}

interface DatabaseError {
  code?: string;
  message: string;
}

export function groupError(context: string, error: DatabaseError): ApiError {
  const known = Object.prototype.hasOwnProperty.call(RESPONSES, error.message) ? RESPONSES[error.message] : null;
  if (known) return new ApiError(known[0], known[1]);
  if (error.message.startsWith(INVITE_PREFIX)) {
    const problem = error.message.slice(INVITE_PREFIX.length);
    if (isInviteProblem(problem)) return inviteError(problem);
  }
  if (isMissingTable(error) || error.code === MISSING_FUNCTION) return new ApiError(503, NOT_READY_MESSAGE);
  return internalError(context, error);
}
