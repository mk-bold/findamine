import { describe, expect, it } from "vitest";
import { addStop, duplicateStop, movePin, moveStop, removeStop, setPart } from "@/lib/hunts/workspace/edits";
import { mergeServer } from "@/lib/hunts/workspace/merge";
import { CHALLENGE_KINDS } from "@/lib/hunts/workspace/challenge-kinds";
import { partKey, partPayload, partProblem, UNNAMED_PLACE } from "@/lib/hunts/workspace/parts";
import { parseHunt, parseStop } from "@/lib/hunts/workspace/parse";
import { localProblems, pendingSteps } from "@/lib/hunts/workspace/plan-save";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";
import { VALID_CHALLENGE_TYPES } from "@/lib/utils/ai-validation";
import type { SavedHunt, Stop } from "@/lib/hunts/workspace/types";
import { draftOf, idsOf, savedHunt, stop } from "./support/workspace";

const three = () => draftOf(savedHunt([stop("a"), stop("b"), stop("c")]));

describe("release flag", () => {
  it("is off unless it is exactly 1, except for admins", () => {
    const before = process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED;
    for (const [value, on] of [[undefined, false], ["", false], ["true", false], ["1", true]] as const) {
      if (value === undefined) delete process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED;
      else process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED = value;
      expect(canUseHuntWorkspace({ role: "adult" })).toBe(on);
      expect(canUseHuntWorkspace({ role: "admin" })).toBe(true);
      expect(canUseHuntWorkspace(null)).toBe(false);
    }
    if (before === undefined) delete process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED;
    else process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED = before;
  });
});

describe("editing stops", () => {
  it("moves a stop to any place in the order, and ignores impossible moves", () => {
    expect(idsOf(moveStop(three(), "a", 2))).toEqual(["b", "c", "a"]);
    expect(idsOf(moveStop(three(), "c", 0))).toEqual(["c", "a", "b"]);
    const draft = three();
    for (const [id, to] of [["a", -1], ["c", 3], ["b", 1], ["nope", 0]] as const) expect(moveStop(draft, id, to)).toBe(draft);
  });

  it("copies a stop right after the original, a few steps away, and leaves the original alone", () => {
    const draft = setPart(three(), "a", "clue", { clue: "Look up" });
    const copied = duplicateStop(draft, "a", "a2");
    expect(idsOf(copied)).toEqual(["a", "a2", "b", "c"]);
    expect(copied.stops[1].clue.clue).toBe("Look up");
    expect(copied.stops[1].place.lat).not.toBe(copied.stops[0].place.lat);
    expect(copied.stops[0]).toBe(draft.stops[0]);
  });

  it("adds, removes, and never changes the draft it was given", () => {
    const draft = three();
    const frozen = JSON.stringify(draft);
    expect(idsOf(addStop(draft, "d", { lat: 1, lng: 2 }))).toEqual(["a", "b", "c", "d"]);
    expect(idsOf(removeStop(draft, "b"))).toEqual(["a", "c"]);
    expect(JSON.stringify(draft)).toBe(frozen);
  });

  it("drops the old spot's address when the pin moves, and keeps the rest", () => {
    const draft = draftOf(savedHunt([stop("a", { place: { extra: { address: "1 Main", place_id: "x", location_type: "park" } } })]));
    expect(movePin(draft, "a", 41, -112).stops[0].place).toMatchObject({ lat: 41, lng: -112, extra: { location_type: "park" } });
  });
});

describe("what a part stores", () => {
  const challenge = (over: Partial<Stop["challenge"]>) => partPayload("challenge", stop("a", { challenge: over }).challenge);

  it("offers every kind of challenge the database allows", () => {
    expect(CHALLENGE_KINDS.map((k) => k.value).sort()).toEqual([...VALID_CHALLENGE_TYPES].sort());
  });

  it("writes each kind of answer the way the grader reads it", () => {
    expect(challenge({ type: "multiple_choice", question: "Q", options: ["A ", "", "B"], correctOption: 2 })).toMatchObject({
      content: { question: "Q", options: ["A", "B"], correct_answer: "B" },
    });
    expect(challenge({ type: "sorting_ordering", question: "Q", items: ["one", " ", "two"] })).toMatchObject({
      content: { items: ["one", "two"], correct_order: ["one", "two"] },
    });
    expect(challenge({ type: "numeric_entry", question: "Q", answer: " 12 " })).toMatchObject({ content: { correct_answer: "12" } });
    expect(challenge({ type: "short_text", question: "Q", answer: "" })).toMatchObject({ content: { correct_answer: null } });
    // An answer typed before switching to a photo can't be matched by a photo.
    expect(challenge({ type: "photo_observation", question: "Q", answer: "12" })).toMatchObject({ content: { correct_answer: null } });
  });

  it("uses the question as the title when none was given, so players don't see it twice", () => {
    expect(challenge({ question: "How many steps?" })).toMatchObject({ title: "How many steps?" });
  });

  it("stores no challenge or primer row for a stop nobody has written one for", () => {
    expect(challenge({})).toBeNull();
    expect(partPayload("primer", stop("a").primer)).toBeNull();
  });

  it("keeps stored content the editor doesn't show, until the kind of challenge changes", () => {
    const kept = { question: "Q", extra: { hints: ["h"] }, extraType: "short_text", type: "short_text", carried: { subject_domain: "math_real_world" } } as const;
    const parts = { ...kept, extra: { hints: ["h"] } };
    expect(challenge(parts)).toMatchObject({ subject_domain: "math_real_world", content: { hints: ["h"] } });
    const changed = challenge({ ...parts, type: "numeric_entry" });
    expect(changed).not.toHaveProperty("subject_domain");
    expect(changed?.content).not.toHaveProperty("hints");
  });

  it("treats spaces and blank boxes as no change", () => {
    const a = stop("a", { clue: { clue: "Up", hints: ["one", "", ""] } });
    expect(partKey("clue", { clue: { clue: "Up ", hints: ["one", " ", ""] } })).toBe(partKey("clue", a));
  });

  it("explains a place that can't be saved yet", () => {
    expect(partProblem("place", stop("a", { place: { lat: null } }))).toMatch(/on the map/);
    expect(partProblem("place", stop("a", { place: { radius: 3 } }))).toMatch(/between 15 and 1000/);
    expect(partProblem("place", stop("a", { place: { hazardFlags: ["near_water"] } }))).toMatch(/safety note.*Near water/);
    expect(partProblem("place", stop("a"))).toBeNull();
  });
});

describe("reading a hunt from the API", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "s1", updated_at: "2026-01-01T00:00:00Z", clue_text: "Go", clue_hints: ["one"], task_id: "t1", metadata: {},
    locations: { name: UNNAMED_PLACE, latitude: 1, longitude: 2, radius_meters: 25, safety_notes: null, hazard_flags: null },
    tasks: { title: "Q", challenge_type: "multiple_choice", is_library: false, content: { question: "Q", options: ["Red", "Blue"], correct_answer: "blue", hints: ["x"] } },
    primers: null, ...over,
  });

  it("shows an unnamed place as an empty box and finds the right option as the grader would", () => {
    const { value } = parseStop(row())!;
    expect(value.place.name).toBe("");
    expect(value.clue.hints).toEqual(["one", "", ""]);
    expect(value.challenge).toMatchObject({ title: "", correctOption: 1, extra: { hints: ["x"] }, libraryTaskId: null });
  });

  it("marks a library challenge, which is pointed at and never copied over", () => {
    const { value } = parseStop(row({ tasks: { ...row().tasks, is_library: true } }))!;
    expect(value.challenge.libraryTaskId).toBe("t1");
    expect(partPayload("challenge", value.challenge)).toEqual({ library: "t1" });
  });

  it("refuses a hunt whose stops came back without their content", () => {
    expect(parseHunt({ id: "h", updated_at: "x", finds: [{ id: "s1", sort_order: 0 }] })).toBeNull();
  });
});

describe("what still has to be saved", () => {
  it("is nothing when the draft matches the server", () => {
    const saved = savedHunt([stop("a"), stop("b")]);
    expect(pendingSteps(saved, draftOf(saved))).toEqual([]);
  });

  it("lists only the parts that changed, and leaves the order until both sides hold the same stops", () => {
    const saved = savedHunt([stop("a"), stop("b")]);
    const draft = addStop(moveStop(setPart(draftOf(saved), "a", "clue", { clue: "Up" }), "a", 1), "c", { lat: 1, lng: 1 });
    expect(pendingSteps(saved, draft).map((s) => s.key)).toEqual(["a:clue", "c:create"]);
    expect(pendingSteps(saved, moveStop(draftOf(saved), "a", 1)).map((s) => s.key)).toEqual(["order"]);
  });

  it("won't send an empty title", () => {
    const saved = savedHunt([]);
    const steps = pendingSteps(saved, { hunt: { ...saved.hunt, title: " " }, stops: [] });
    expect(localProblems(steps)[0].message).toMatch(/title/);
  });
});

describe("bringing in the server's version", () => {
  const base = savedHunt([stop("a"), stop("b")]);
  const serverWith = (change: (d: ReturnType<typeof draftOf>) => ReturnType<typeof draftOf>): SavedHunt => {
    const next = change(draftOf(base));
    return { ...savedHunt(next.stops), hunt: next.hunt };
  };

  it("keeps edits to different parts from both sides", () => {
    const mine = setPart(draftOf(base), "a", "clue", { clue: "Mine" });
    const server = serverWith((d) => setPart(d, "a", "place", { name: "Theirs" }));
    const { draft, conflicts, tookTheirs } = mergeServer(base, mine, server);
    expect(draft.stops[0]).toMatchObject({ clue: { clue: "Mine" }, place: { name: "Theirs" } });
    expect(conflicts).toEqual([]);
    expect(tookTheirs).toBe(true);
  });

  it("asks when both changed the same part, keeps the writer's on screen, and doesn't save it", () => {
    const mine = setPart(draftOf(base), "a", "clue", { clue: "Mine" });
    const server = serverWith((d) => setPart(d, "a", "clue", { clue: "Theirs" }));
    const { draft, conflicts } = mergeServer(base, mine, server);
    expect(draft.stops[0].clue.clue).toBe("Mine");
    expect(conflicts).toMatchObject([{ key: "a:clue", theirs: { clue: "Theirs" } }]);
    expect(pendingSteps(server, draft, conflicts)).toEqual([]);
    // Merging again must not mistake the undecided part for a plain local edit.
    expect(mergeServer(server, draft, server, conflicts).conflicts).toHaveLength(1);
  });

  it("is quiet when both made the same change", () => {
    const same = (d: ReturnType<typeof draftOf>) => setPart(d, "a", "clue", { clue: "Same" });
    expect(mergeServer(base, same(draftOf(base)), serverWith(same)).conflicts).toEqual([]);
  });

  it("adds stops made elsewhere, drops stops removed elsewhere, and keeps new ones made here", () => {
    const mine = addStop(draftOf(base), "mine", { lat: 1, lng: 1 });
    const server = serverWith((d) => addStop(removeStop(d, "a"), "theirs", { lat: 2, lng: 2 }));
    const { draft } = mergeServer(base, mine, server);
    expect([...idsOf(draft)].sort()).toEqual(["b", "mine", "theirs"]);
  });

  it("keeps a stop removed elsewhere if it was being edited here", () => {
    const mine = setPart(draftOf(base), "a", "clue", { clue: "Still writing" });
    expect(idsOf(mergeServer(base, mine, serverWith((d) => removeStop(d, "a"))).draft)).toContain("a");
  });

  it("brings back a stop removed here if it was changed elsewhere since", () => {
    const mine = removeStop(draftOf(base), "a");
    expect(idsOf(mergeServer(base, mine, serverWith((d) => d)).draft)).toEqual(["b"]);
    const changed = serverWith((d) => setPart(d, "a", "clue", { clue: "New" }));
    expect(idsOf(mergeServer(base, mine, changed).draft)).toEqual(["a", "b"]);
  });

  it("takes the other side's order unless this side reordered too", () => {
    const server = serverWith((d) => moveStop(d, "a", 1));
    expect(idsOf(mergeServer(base, draftOf(base), server).draft)).toEqual(["b", "a"]);
    const four = savedHunt([stop("a"), stop("b"), stop("c")]);
    const mine = moveStop(draftOf(four), "c", 0);
    const other = moveStop(draftOf(four), "a", 1);
    expect(idsOf(mergeServer(four, mine, savedHunt(other.stops)).draft)).toEqual(["c", "a", "b"]);
  });
});
