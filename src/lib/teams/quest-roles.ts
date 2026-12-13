/**
 * Collaborative team roles for team-mode hunts.
 *
 * Roles help teammates divide outdoor navigation, clue-spotting, solving, and
 * journaling without changing scoring, timing, or who may submit an answer.
 * Stored in `teams.metadata.quest_roles` so no schema migration is needed, and
 * gated behind `FINDAMINE_TEAM_ROLES_ENABLED=1` (off by default).
 */

export const TEAM_QUEST_ROLES = [
  {
    id: "navigator",
    label: "Navigator",
    description: "Reads the map, watches crossings, and keeps the group together.",
  },
  {
    id: "spotter",
    label: "Spotter",
    description: "Scans landmarks and surroundings when you arrive at a stop.",
  },
  {
    id: "solver",
    label: "Solver",
    description: "Talks through clues and double-checks the team's answer.",
  },
  {
    id: "chronicler",
    label: "Chronicler",
    description: "Captures notes and observations for the discovery journal.",
  },
] as const;

export type TeamQuestRole = (typeof TEAM_QUEST_ROLES)[number]["id"];

const ROLE_IDS = new Set<string>(TEAM_QUEST_ROLES.map((r) => r.id));

export function teamRolesEnabled(): boolean {
  return process.env.FINDAMINE_TEAM_ROLES_ENABLED === "1";
}

export function isValidTeamQuestRole(raw: unknown): raw is TeamQuestRole {
  return typeof raw === "string" && ROLE_IDS.has(raw);
}

/**
 * Parse a quest_role input. Returns `{ ok: true, role }` (null clears it)
 * or `{ ok: false, error }`.
 */
export function parseTeamQuestRole(
  raw: unknown
): { ok: true; role: TeamQuestRole | null } | { ok: false; error: string } {
  if (raw === null || raw === "") return { ok: true, role: null };
  if (isValidTeamQuestRole(raw)) return { ok: true, role: raw };
  return { ok: false, error: "Choose one of: navigator, spotter, solver, or chronicler." };
}

/** Read `metadata.quest_roles` defensively, dropping any unknown keys/values. */
export function readTeamQuestRoles(metadata: unknown): Record<string, TeamQuestRole> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};
  const rawMap = (metadata as Record<string, unknown>).quest_roles;
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) return {};
  const out: Record<string, TeamQuestRole> = {};
  for (const [userId, role] of Object.entries(rawMap as Record<string, unknown>)) {
    if (typeof userId === "string" && userId && isValidTeamQuestRole(role)) {
      out[userId] = role;
    }
  }
  return out;
}

/** Return a shallow-copied metadata object with `userId`'s role updated or cleared. */
export function withUpdatedTeamQuestRole(
  metadata: unknown,
  userId: string,
  role: TeamQuestRole | null
): Record<string, unknown> {
  const base =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? { ...(metadata as Record<string, unknown>) }
      : {};
  const nextRoles = readTeamQuestRoles(base);
  if (role === null) {
    delete nextRoles[userId];
  } else {
    nextRoles[userId] = role;
  }
  return { ...base, quest_roles: nextRoles };
}

/** Summary of which roles are currently covered by active teammates. */
export function teamRoleCoverage(
  rolesByUserId: Record<string, TeamQuestRole>,
  activeMemberIds: string[]
): { covered: TeamQuestRole[]; open: TeamQuestRole[] } {
  const activeSet = new Set(activeMemberIds);
  const coveredSet = new Set<TeamQuestRole>();
  for (const [uid, role] of Object.entries(rolesByUserId)) {
    if (activeSet.has(uid)) coveredSet.add(role);
  }
  const covered = TEAM_QUEST_ROLES.map((r) => r.id).filter((id) => coveredSet.has(id));
  const open = TEAM_QUEST_ROLES.map((r) => r.id).filter((id) => !coveredSet.has(id));
  return { covered, open };
}
