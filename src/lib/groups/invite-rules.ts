/** Invite links (issue #58): the parts that pages and tests share. No server imports. */

/** Days a link can last. Also in create_group_invite (migration 107). */
export const INVITE_LIFETIMES_DAYS: readonly number[] = [1, 7, 30];
export const INVITE_DEFAULT_DAYS = 7;

/** What a link does for one visitor; private.group_invite_state (107) decides. */
export type InviteState = "open" | InviteProblem;
export type InviteProblem =
  | "not_found"
  | "expired"
  | "cancelled"
  | "archived"
  | "full"
  | "already_member"
  | "removed"
  | "not_eligible"
  | "in_study";

export interface InvitePreview {
  state: InviteState;
  /** Set only when this visitor may know which group it is. */
  group: { name: string; member_count: number | null } | null;
  /** The inviter's name, when this visitor may see it. */
  invited_by: string | null;
}

/** Here, not in eligibility.ts, which errors.ts must not import: it would be a cycle. */
export const GROUPS_ADULTS_ONLY_MESSAGE = "Groups are only available to adult accounts.";

/** Says why, and nothing about the study beyond what a participant knows. */
export const GROUPS_STUDY_MESSAGE =
  "Groups aren't available while you're taking part in a research study. You can use them once the study ends.";

export const INVITE_PROBLEMS: Readonly<
  Record<InviteProblem, { status: number; title: string; message: string }>
> = {
  not_found: {
    status: 404,
    title: "This link doesn't work",
    message: "We couldn't find that invite. Check that you have the whole link, or ask for a new one.",
  },
  expired: {
    status: 410,
    title: "This invite has expired",
    message: "This link has passed its end date. Ask the person who sent it for a new one.",
  },
  cancelled: {
    status: 410,
    title: "This invite was cancelled",
    message: "This link has been turned off. Ask someone in the group for a new one.",
  },
  archived: {
    status: 410,
    title: "This group has closed",
    message: "The group was archived, so nobody new can join.",
  },
  full: {
    status: 409,
    title: "This group is full",
    message: "This group has no room for another member right now. Ask the person who invited you to let you know if a place opens up.",
  },
  already_member: {
    status: 409,
    title: "You're already in",
    message: "You're already a member of this group.",
  },
  removed: {
    status: 403,
    title: "You can't use this invite",
    message: "You were removed from this group, so this invite doesn't work for you.",
  },
  not_eligible: {
    status: 403,
    title: "Groups are for adults",
    message: "Groups are only available to adult accounts (18 and older).",
  },
  in_study: {
    status: 403,
    title: "Groups aren't available right now",
    message: GROUPS_STUDY_MESSAGE,
  },
};

/** The code in a pasted invite link, or in a bare code. Null when there is none. */
export function inviteCodeFrom(text: string): string | null {
  const match = /^(?:\S*\/join\/)?([0-9a-f]{32})(?:[/?#]\S*)?$/i.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

export function invitePath(code: string): string {
  return `/join/${code}`;
}
