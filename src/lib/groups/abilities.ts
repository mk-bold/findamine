/**
 * What the group screens offer each person (issue #59). It only decides what
 * is drawn: the database functions (migrations 105 and 107) check every action
 * again. No server imports.
 */

import type { GroupRole, GroupStatus } from "./membership";
import type { GroupMemberView } from "./read";

interface Viewer {
  your_role: GroupRole;
  status: GroupStatus;
}

export interface GroupAbilities {
  invite: boolean;
  manageMembers: boolean;
  /** Rename, hand over and archive. */
  own: boolean;
  /** The owner of an open group has to hand it over or archive it first. */
  leave: boolean;
}

export function groupAbilities({ your_role: role, status }: Viewer): GroupAbilities {
  const open = status === "active";
  const manages = open && role !== "member";
  const owns = open && role === "owner";
  return { invite: manages, manageMembers: manages, own: owns, leave: !owns };
}

export interface MemberActions {
  /** The role this member can be given, or null. */
  newRole: "moderator" | "member" | null;
  remove: boolean;
}

const NOTHING: MemberActions = { newRole: null, remove: false };

export function memberActions(viewer: Viewer, member: Pick<GroupMemberView, "is_you" | "role">): MemberActions {
  if (!groupAbilities(viewer).manageMembers || member.is_you || member.role === "owner") return NOTHING;
  if (viewer.your_role === "owner") {
    return { newRole: member.role === "moderator" ? "member" : "moderator", remove: true };
  }
  return { newRole: null, remove: member.role === "member" };
}

/**
 * The account a member can be reported and blocked as, or null when that is
 * not offered: for yourself, and for a row without a name. A report can be read
 * back by whoever sent it and a block is listed by name in Settings, so either
 * would tell who the row is. An owner or moderator can still remove them.
 */
export function safetyTarget(member: Pick<GroupMemberView, "is_you" | "user_id" | "display_name">): string | null {
  return member.is_you || !member.display_name?.trim() ? null : member.user_id;
}

/**
 * What blocking does between two members, by the rules in read.ts and
 * audience.ts: off each other's list and board, except that an owner or
 * moderator keeps a row without a name.
 */
export function blockConsequences(name: string, viewerRole: GroupRole, memberRole: GroupRole, weeklyBoards: boolean): string {
  const where = weeklyBoards ? "the member list or the weekly board" : "the member list";
  return [
    `You won't see each other's messages or kudos, or each other on ${where} of any group you share. Any friendship ends.`,
    viewerRole !== "member" && "Because you help run this group, you'll still see a row for them, with no name.",
    memberRole !== "member" && `${name} helps run this group and will still see a row for you, with no name.`,
    "You both stay in the group, and we don't tell them.",
  ]
    .filter(Boolean)
    .join(" ");
}

const ROLE_ORDER: Readonly<Record<GroupRole, number>> = { owner: 0, moderator: 1, member: 2 };

/** Owner first, then moderators, then members; each in the order they joined, as the API sends them. */
export function sortMembers(members: readonly GroupMemberView[]): GroupMemberView[] {
  return [...members].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
}

export const ROLE_LABEL: Readonly<Record<GroupRole, string>> = {
  owner: "Owner",
  moderator: "Moderator",
  member: "Member",
};

/** Someone whose name isn't there gets the app's usual stand-in, with no hint of why. */
export function memberName(member: Pick<GroupMemberView, "display_name">): string {
  return member.display_name?.trim() || "Explorer";
}

export function countOf(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Dec 3, 2026" in the reader's own language and time zone. Browser only. */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
