/**
 * Opt-in friendly leagues (off by default via FINDAMINE_LEAGUES_ENABLED=1).
 *
 * Players opt in via `users.metadata.league_opt_in` (no DB migration required).
 * Child accounts are excluded from open leagues. Standings respect each
 * member's profile_visibility settings and never alter hunt scoring.
 */

export const LEAGUE_TIERS = [
  { id: "trailhead", label: "Trailhead", minPoints: 0 },
  { id: "ridge", label: "Ridge", minPoints: 250 },
  { id: "summit", label: "Summit", minPoints: 750 },
  { id: "skyline", label: "Skyline", minPoints: 1500 },
] as const;

export type LeagueTierId = (typeof LEAGUE_TIERS)[number]["id"];

export function leaguesEnabled(): boolean {
  return process.env.FINDAMINE_LEAGUES_ENABLED === "1";
}

export function mayJoinLeague(role: string | null | undefined): boolean {
  return Boolean(role) && role !== "child";
}

export function readLeagueOptIn(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  return (metadata as Record<string, unknown>).league_opt_in === true;
}

export function withLeagueOptIn(
  metadata: unknown,
  optedIn: boolean,
  nowIso = new Date().toISOString()
): Record<string, unknown> {
  const base =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? { ...(metadata as Record<string, unknown>) }
      : {};
  return {
    ...base,
    league_opt_in: optedIn,
    ...(optedIn ? { league_opted_at: nowIso } : {}),
  };
}

export function leagueTierForPoints(points: number): (typeof LEAGUE_TIERS)[number] {
  const clean = Number.isFinite(points) ? Math.max(0, points) : 0;
  let chosen: (typeof LEAGUE_TIERS)[number] = LEAGUE_TIERS[0];
  for (const tier of LEAGUE_TIERS) {
    if (clean >= tier.minPoints) chosen = tier;
  }
  return chosen;
}
