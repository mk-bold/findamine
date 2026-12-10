import { describe, expect, it } from "vitest";
import {
  availableNextStops,
  branchingHuntsEnabled,
  readBranchingConfig,
  validateBranchingGraph,
} from "@/lib/play/branching-paths";

const FINDS = [
  { id: "s1", sort_order: 1 },
  { id: "s2a", sort_order: 2 },
  { id: "s2b", sort_order: 3 },
  { id: "s3a", sort_order: 4 },
];

describe("branching-paths", () => {
  it("is off unless FINDAMINE_BRANCHING_HUNTS_ENABLED=1", () => {
    const prev = process.env.FINDAMINE_BRANCHING_HUNTS_ENABLED;
    delete process.env.FINDAMINE_BRANCHING_HUNTS_ENABLED;
    expect(branchingHuntsEnabled()).toBe(false);
    process.env.FINDAMINE_BRANCHING_HUNTS_ENABLED = "1";
    expect(branchingHuntsEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_BRANCHING_HUNTS_ENABLED;
    else process.env.FINDAMINE_BRANCHING_HUNTS_ENABLED = prev;
  });

  it("returns null for hunts without branching metadata", () => {
    expect(readBranchingConfig(null)).toBeNull();
    expect(readBranchingConfig({ shuffle_stops: true })).toBeNull();
  });

  it("unlocks entry stop, then branch choices, then locks in chosen branch and ends at terminal stop", () => {
    const config = readBranchingConfig({
      branching_paths: {
        entry_stop_id: "s1",
        edges: {
          s1: ["s2a", "s2b"],
          s2a: ["s3a"],
        },
      },
    })!;
    expect(validateBranchingGraph(FINDS, config)).toEqual({ ok: true });

    // Start: only s1 is unlocked.
    expect(availableNextStops({ finds: FINDS, config, completedStopIds: [] })).toEqual({
      unlockedIds: ["s1"],
      pathComplete: false,
    });

    // After s1: both s2a and s2b are offered.
    expect(availableNextStops({ finds: FINDS, config, completedStopIds: ["s1"] })).toEqual({
      unlockedIds: ["s2a", "s2b"],
      pathComplete: false,
    });

    // Once s2a is chosen, only s2a stays unlocked until completed.
    expect(
      availableNextStops({ finds: FINDS, config, completedStopIds: ["s1"], chosenPathIds: ["s2a"] })
    ).toEqual({
      unlockedIds: ["s2a"],
      pathComplete: false,
    });

    // After s2a: s3a is unlocked.
    expect(availableNextStops({ finds: FINDS, config, completedStopIds: ["s1", "s2a"] })).toEqual({
      unlockedIds: ["s3a"],
      pathComplete: false,
    });

    // After s3a (terminal): path is complete.
    expect(availableNextStops({ finds: FINDS, config, completedStopIds: ["s1", "s2a", "s3a"] })).toEqual({
      unlockedIds: [],
      pathComplete: true,
    });
  });

  it("rejects unknown stops and direct self-loops in graph validation", () => {
    expect(
      validateBranchingGraph(FINDS, { entry_stop_id: "missing", edges: { s1: ["s2a"] } }).ok
    ).toBe(false);
    expect(
      validateBranchingGraph(FINDS, { entry_stop_id: "s1", edges: { s1: ["s1"] } }).ok
    ).toBe(false);
  });
});
