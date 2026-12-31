/**
 * Who may build hunts: the rule itself, with no I/O, so pages, components and
 * the server share one copy. The server-side check that every hunt-building
 * route calls is src/lib/hunts/builder-access.ts.
 *
 * Access is a grant on the account (hunt_builder_grants, migration 104), not a
 * role:
 *   - admins and researchers always have it
 *   - adult, parent, teacher and hunt_creator accounts have it while they hold
 *     an active grant
 *   - teens and children never do, whatever the table says
 */

/** Always allowed, no grant needed. */
export const BUILDER_STAFF_ROLES = ["admin", "researcher"] as const;
/** Allowed with an active grant. */
export const BUILDER_GRANTABLE_ROLES = ["adult", "parent", "teacher", "hunt_creator"] as const;

/** Where a grant came from. "plan" is reserved for a paid plan; nothing writes it yet. */
export const BUILDER_GRANT_SOURCES = ["existing_creator", "invite", "admin", "plan"] as const;
export type BuilderGrantSource = (typeof BUILDER_GRANT_SOURCES)[number];

export type BuilderAccessReason =
  | "staff"
  | "granted"
  /** The role could hold access, but there is no grant. */
  | "no_grant"
  | "revoked"
  /** Signed out, teen, child, or a role we don't know. */
  | "ineligible"
  /** The grant could not be read. Treated as no access. */
  | "unavailable";

export interface BuilderAccess {
  canBuild: boolean;
  reason: BuilderAccessReason;
}

export function isBuilderStaff(role: string | null | undefined): boolean {
  return !!role && (BUILDER_STAFF_ROLES as readonly string[]).includes(role);
}

export function isBuilderGrantable(role: string | null | undefined): boolean {
  return !!role && (BUILDER_GRANTABLE_ROLES as readonly string[]).includes(role);
}

/**
 * Whether this role could have access at all. Necessary, not sufficient: use
 * it only behind requireHuntBuilder, never instead of it.
 */
export function mayHoldBuilderAccess(role: string | null | undefined): boolean {
  return isBuilderStaff(role) || isBuilderGrantable(role);
}

/** The decision, from a role and the person's grant row (null when they have none). */
export function decideBuilderAccess(
  role: string | null | undefined,
  grant: { revoked_at: string | null } | null
): BuilderAccess {
  if (isBuilderStaff(role)) return { canBuild: true, reason: "staff" };
  if (!isBuilderGrantable(role)) return { canBuild: false, reason: "ineligible" };
  if (!grant) return { canBuild: false, reason: "no_grant" };
  if (grant.revoked_at !== null) return { canBuild: false, reason: "revoked" };
  return { canBuild: true, reason: "granted" };
}

/**
 * Whether "My Hunts" belongs in this person's navigation: they can build, or
 * they could before and may still have hunts to view, unpublish or delete. An
 * unreadable grant keeps it too, so a brief outage doesn't hide their hunts.
 */
export function showsMyHunts(access: BuilderAccess): boolean {
  return access.canBuild || access.reason === "revoked" || access.reason === "unavailable";
}

/**
 * How Home mentions invites to someone who could have access but never has:
 * a card for people who signed up to make hunts, a quiet text link for adults
 * and parents, who are mostly here to play. Nobody else is prompted.
 */
export function homeInvitePrompt(role: string | null | undefined, access: BuilderAccess): "card" | "link" | null {
  if (access.reason !== "no_grant") return null;
  return role === "teacher" || role === "hunt_creator" ? "card" : "link";
}

/** Query parameter that carries a code on /dashboard/hunts/new. */
export const BUILDER_INVITE_PARAM = "invite";
