/**
 * Who may own an imported hunt, by role. A copy of the lists in
 * src/lib/hunts/builder-rules.ts, which PR #76 adds.
 *
 * TODO once #76 is in main: delete this file and import BUILDER_STAFF_ROLES
 * and BUILDER_GRANTABLE_ROLES from builder-rules.ts in sql.ts.
 */

/** Always allowed, no grant needed. */
export const STAFF_ROLES = ["admin", "researcher"] as const;
/** Allowed with a grant that isn't revoked (hunt_builder_grants, migration 104). Teens and children never are. */
export const GRANTABLE_ROLES = ["adult", "parent", "teacher", "hunt_creator"] as const;
