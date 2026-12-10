/**
 * Pure logic for Choose-Your-Path (branching) hunts.
 *
 * Off by default (`FINDAMINE_BRANCHING_HUNTS_ENABLED=1`).
 * Hunts store an optional `metadata.branching_paths` object:
 *   {
 *     entry_stop_id?: string,
 *     edges: Record<string, string[]>   // completed stopId -> unlocked next stopIds
 *   }
 *
 * Linear hunts (no branching_paths) and current game rules are untouched.
 */

export const BRANCHING_PATHS_KEY = "branching_paths";

export interface BranchingStopLike {
  id: string;
  sort_order: number | null;
}

export interface BranchingConfig {
  entry_stop_id: string | null;
  edges: Record<string, string[]>;
}

export function branchingHuntsEnabled(): boolean {
  return process.env.FINDAMINE_BRANCHING_HUNTS_ENABLED === "1";
}

export function readBranchingConfig(
  huntMetadata: Readonly<Record<string, unknown>> | null | undefined
): BranchingConfig | null {
  const raw = huntMetadata?.[BRANCHING_PATHS_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawEdges = obj.edges;
  if (!rawEdges || typeof rawEdges !== "object" || Array.isArray(rawEdges)) return null;

  const edges: Record<string, string[]> = {};
  for (const [fromId, targets] of Object.entries(rawEdges as Record<string, unknown>)) {
    if (typeof fromId !== "string" || !fromId || !Array.isArray(targets)) continue;
    const cleanTargets = targets.filter((t): t is string => typeof t === "string" && t.length > 0 && t !== fromId);
    edges[fromId] = Array.from(new Set(cleanTargets));
  }
  if (Object.keys(edges).length === 0) return null;

  const entry = typeof obj.entry_stop_id === "string" && obj.entry_stop_id ? obj.entry_stop_id : null;
  return { entry_stop_id: entry, edges };
}

export function entryStopId(finds: ReadonlyArray<BranchingStopLike>, config: BranchingConfig): string | null {
  const ids = new Set(finds.map((f) => f.id));
  if (config.entry_stop_id && ids.has(config.entry_stop_id)) return config.entry_stop_id;
  const sorted = [...finds].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  return sorted[0]?.id ?? null;
}

/**
 * Returns the stop IDs currently unlocked for the player to choose next,
 * and whether the player has reached a terminal stop on their chosen path.
 */
export function availableNextStops(input: {
  finds: ReadonlyArray<BranchingStopLike>;
  config: BranchingConfig;
  completedStopIds: ReadonlyArray<string>;
  chosenPathIds?: ReadonlyArray<string>;
}): { unlockedIds: string[]; pathComplete: boolean } {
  const validIds = new Set(input.finds.map((f) => f.id));
  const completedSet = new Set(input.completedStopIds.filter((id) => validIds.has(id)));
  const entry = entryStopId(input.finds, input.config);
  if (!entry) return { unlockedIds: [], pathComplete: true };

  if (!completedSet.has(entry)) {
    return { unlockedIds: [entry], pathComplete: false };
  }

  // Walk from the most recently completed stop (or latest chosen stop if completed)
  // to find the active frontier.
  const orderedCompleted = input.completedStopIds.filter((id) => validIds.has(id));
  const lastCompleted = orderedCompleted[orderedCompleted.length - 1];
  const nextEdges = (input.config.edges[lastCompleted] ?? []).filter(
    (id) => validIds.has(id) && !completedSet.has(id)
  );

  if (nextEdges.length === 0) {
    return { unlockedIds: [], pathComplete: true };
  }

  // If the player already picked one branch from this node, keep that choice locked in.
  const chosenSet = new Set(input.chosenPathIds ?? []);
  const alreadyPicked = nextEdges.find((id) => chosenSet.has(id));
  if (alreadyPicked) {
    return { unlockedIds: [alreadyPicked], pathComplete: false };
  }

  return { unlockedIds: nextEdges, pathComplete: false };
}

/** Validate a creator's branching graph against the hunt's stops. */
export function validateBranchingGraph(
  finds: ReadonlyArray<BranchingStopLike>,
  config: BranchingConfig
): { ok: true } | { ok: false; error: string } {
  const validIds = new Set(finds.map((f) => f.id));
  if (config.entry_stop_id && !validIds.has(config.entry_stop_id)) {
    return { ok: false, error: "Entry stop does not belong to this hunt." };
  }
  for (const [fromId, targets] of Object.entries(config.edges)) {
    if (!validIds.has(fromId)) {
      return { ok: false, error: `Unknown stop in branching edges: ${fromId}` };
    }
    for (const t of targets) {
      if (!validIds.has(t)) {
        return { ok: false, error: `Unknown destination stop in branching edges: ${t}` };
      }
      if (t === fromId) {
        return { ok: false, error: "A stop cannot branch directly to itself." };
      }
    }
  }
  return { ok: true };
}
