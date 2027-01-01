import { describe, expect, it } from "vitest";
import { draftChecks } from "@/lib/hunts/workspace/checks";
import { newHuntBody } from "@/lib/hunts/workspace/defaults";
import { CHALLENGE_KINDS } from "@/lib/hunts/workspace/challenge-kinds";
import { newStop } from "@/lib/hunts/workspace/parts";
import { routeStats } from "@/lib/hunts/workspace/route-stats";
import type { Stop } from "@/lib/hunts/workspace/types";
import { draftOf, savedHunt, stop } from "./support/workspace";

/** An invented stop with nothing wrong with it. */
const good = (id: string, parts: Parameters<typeof stop>[1] = {}): Stop =>
  stop(id, {
    place: { name: "Harbor Lantern", ...parts.place },
    clue: { clue: "Find the tall iron post where forty boats used to look for home.", hints: ["Walk toward the salt air.", "It once held a flame.", "The Harbor Lantern."], ...parts.clue },
    challenge: { type: "photo_observation", question: "Photograph the oldest date you can see.", ...parts.challenge },
    primer: { ...parts.primer },
  });
const checks = (stops: Stop[], hunt: Partial<ReturnType<typeof savedHunt>["hunt"]> = {}) => {
  const saved = savedHunt(stops);
  return draftChecks({ ...draftOf(saved), hunt: { ...saved.hunt, description: "A walk by the water.", ...hunt } }, saved);
};
const texts = (...args: Parameters<typeof checks>) => checks(...args).map((c) => c.text);

describe("the to-fix list", () => {
  it("is empty for a stop with nothing wrong", () => {
    expect(checks([good("a")])).toEqual([]);
  });

  it("asks for each missing part of a new stop in plain words", () => {
    const list = checks([newStop("a", 40, -111)]);
    expect(list.map((c) => c.text)).toEqual(expect.arrayContaining(["Name the place.", "Write the clue.", "Write the challenge.", "Write three hints."]));
    expect(list.every((c) => c.stopId === "a" && c.field)).toBe(true);
    expect(list.map((c) => c.text).join(" ")).not.toMatch(/title|_/);
  });

  it("starts with the hunt itself", () => {
    expect(texts([], { title: "", description: "" })).toEqual(["Give the hunt a title.", "Add a short description in Settings.", "Add your first stop."]);
  });

  it("points at the hint that is missing and the word that gives the place away", () => {
    expect(checks([good("a", { clue: { hints: ["one way", "", "The Harbor Lantern."] } })])).toMatchObject([{ text: "Add hint 2.", field: "hint-2" }]);
    expect(checks([good("a", { clue: { clue: "Walk down to the Harbor Lantern and look at the rust near its base." } })])).toMatchObject([
      { field: "clue", text: expect.stringMatching(/^Take "Harbor Lantern" out of the clue/) },
    ]);
  });

  it("notes a primer that names the place, unless the map already does", () => {
    const named = [good("a", { primer: { title: "The old light", text: "Keepers climbed the Harbor Lantern every night." } })];
    expect(checks(named, { navigationHelp: "medium" })).toMatchObject([{ field: "primer", note: true, text: expect.stringContaining('"Harbor Lantern" gives the place away') }]);
    expect(checks(named, { navigationHelp: "easy" })).toEqual([]);
  });

  it("starts a new hunt with clues to solve", () => {
    expect(newHuntBody(null).metadata).toMatchObject({ navigation_help: "medium" });
  });

  it("asks for a usable answer", () => {
    const answer = (challenge: Partial<Stop["challenge"]>) => checks([good("a", { challenge: { question: "Which color?", ...challenge } })]).filter((c) => c.field === "answer").map((c) => c.text);
    expect(answer({ type: "multiple_choice", options: ["Red", "", ""] })).toEqual(["Give at least two answers to choose from."]);
    expect(answer({ type: "multiple_choice", options: ["Red", "Blue"] })).toEqual(["Mark the right answer."]);
    expect(answer({ type: "sorting_ordering", items: ["", ""] })).toEqual(["List at least two things to put in order."]);
    expect(answer({ type: "numeric_entry", answer: "about ten" })[0]).toMatch(/^Make the answer a plain number/);
  });

  it("never shows a field name from the code, whatever is wrong", () => {
    for (const { value } of CHALLENGE_KINDS) {
      for (const parts of [{}, { options: ["A", "A"], correctOption: 0, items: ["A", "A"], answer: "a very long typed answer", question: "" }]) {
        expect(texts([good("a", { challenge: { type: value, ...parts } })]).join(" "), value).not.toMatch(/correct_|_/);
      }
    }
  });

  it("notes a kind of challenge nobody has played yet without counting it as a fix", () => {
    const list = checks([good("a", { challenge: { type: "team_debate", question: "Debate it." } })]);
    expect(list.filter((c) => c.field === "kind")).toMatchObject([{ note: true }]);
  });

  it("uses the fact sources an imported hunt came with", () => {
    const asked = good("a", { challenge: { type: "short_text", question: "Who built it, by surname?", answer: "Okonjo" }, place: { name: "Harbor Lantern" } });
    const saved = savedHunt([asked]);
    const withSource = { ...saved, stops: saved.stops.map((s) => ({ ...s, metadata: { hunt_file: { aliases: [], fact_sources: [{ fact: "Built by Okonjo", url: "https://example.com" }] } } })) };
    const draft = { ...draftOf(saved), hunt: { ...saved.hunt, description: "A walk." } };
    expect(draftChecks(draft, withSource).filter((c) => c.field === "primer")).toEqual([]);
  });
});

describe("walk estimate", () => {
  it("adds up the legs in the order shown, and copes with stops that aren't on the map", () => {
    const at = (id: string, lat: number | null) => stop(id, { place: { lat } });
    const near = routeStats([at("a", 40.25), at("b", 40.26)]);
    expect(near.miles).toBeGreaterThan(0.8);
    expect(near.miles).toBeLessThan(1);
    expect(routeStats([at("a", 40.25), at("b", null)]).miles).toBe(0);
    expect(routeStats([])).toEqual({ minutes: 0, miles: 0 });
  });
});
