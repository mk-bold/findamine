import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChallengeScreen, ClueScreen, PrimerScreen } from "@/components/hunts/workspace/preview-screens";
import { PlayerPreview } from "@/components/hunts/workspace/player-preview";
import { CHALLENGE_KINDS } from "@/lib/hunts/workspace/challenge-kinds";
import { clueHintsOf, previewFind, previewSteps, tryAnswer } from "@/lib/hunts/workspace/preview";
import { savedHunt, stop } from "./support/workspace";

const { hunt } = savedHunt([]);
const html = (element: ReactElement) => renderToStaticMarkup(element).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const noop = () => {};
const SECRET = "zebrawood";

/** An invented challenge of every kind, each with an answer where its kind has one. */
const challengeOf = (type: (typeof CHALLENGE_KINDS)[number]["value"]) =>
  stop("a", {
    clue: { clue: "Follow the gulls.", hints: ["North a bit.", "", "By the crane."] },
    challenge: { type, title: "Dock log", question: "What is the rail made of?", options: ["Iron", "Rope"], correctOption: 1, items: ["Cast", "Anchor", "Board"], answer: SECRET },
  });

afterEach(() => vi.unstubAllGlobals());

describe("what the preview may know", () => {
  it.each(CHALLENGE_KINDS)("holds no answer for $label", ({ value }) => {
    const find = previewFind(challengeOf(value), 0, hunt);
    expect(find.tasks?.challenge_type).toBe(value);
    expect(JSON.stringify(find)).not.toContain(SECRET);
    for (const key of ["correct_answer", "correct_order", "partial_answers"]) expect(find.tasks?.content).not.toHaveProperty(key);
  });

  it("doesn't give a put-in-order answer away by listing it in order", () => {
    expect(previewFind(challengeOf("sorting_ordering"), 0, hunt).tasks?.content.items).toEqual(["Anchor", "Board", "Cast"]);
  });

  it("names the place only where the hunt's map help does", () => {
    expect(previewFind(challengeOf("short_text"), 0, hunt).locations?.name).toBe("Place a");
    for (const navigationHelp of ["medium", "hard"] as const) {
      expect(JSON.stringify(previewFind(challengeOf("short_text"), 0, { ...hunt, navigationHelp }))).not.toContain("Place a");
    }
  });

  it("starts with the primer only when there is one, as the game does", () => {
    expect(previewSteps(previewFind(challengeOf("short_text"), 0, hunt))).toEqual(["clue", "walk", "challenge"]);
    const withPrimer = stop("a", { primer: { text: "Boats came here." } });
    expect(previewSteps(previewFind(withPrimer, 0, hunt))).toEqual(["primer", "clue", "walk", "challenge"]);
  });

  it("skips empty hint boxes", () => {
    expect(clueHintsOf(challengeOf("short_text"))).toEqual(["North a bit.", "By the crane."]);
  });
});

describe("trying an answer", () => {
  it("uses the game's own grading", () => {
    expect(tryAnswer(challengeOf("short_text"), ` ${SECRET.toUpperCase()} `)).toBe("right");
    expect(tryAnswer(challengeOf("short_text"), "pine")).toBe("wrong");
    expect(tryAnswer(challengeOf("multiple_choice"), "Rope")).toBe("right");
    expect(tryAnswer(challengeOf("sorting_ordering"), "Cast,Anchor,Board")).toBe("right");
    expect(tryAnswer(challengeOf("sorting_ordering"), "Cast,Board,Anchor")).toBe("partly");
    expect(tryAnswer(challengeOf("photo_observation"), "a gull")).toBe("any");
  });

  it("doesn't call an unmarked multiple choice right", () => {
    expect(tryAnswer(stop("a", { challenge: { type: "multiple_choice", question: "Which?", options: ["Iron", "Rope"] } }), "Iron")).toBe("no-key");
  });
});

describe("the preview on screen", () => {
  it.each(CHALLENGE_KINDS)("draws $label with no answer and no request", ({ value }) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const source = challengeOf(value);
    const out = html(createElement(ChallengeScreen, { stop: source, find: previewFind(source, 0, hunt), stopNumber: 1 }));
    expect(out).toContain("What is the rail made of?");
    expect(out).toContain("Dock log");
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain("Report");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the clue first and no hint until one is asked for", () => {
    const source = challengeOf("short_text");
    const clue = html(createElement(ClueScreen, { stop: source, find: previewFind(source, 0, hunt), hunt, walking: false, onNext: noop, hintLevel: 0, hintsUnavailable: false }));
    expect(clue).toContain("Follow the gulls.");
    expect(clue).not.toContain("North a bit.");
    const one = html(createElement(ClueScreen, { stop: source, find: previewFind(source, 0, hunt), hunt, walking: false, onNext: noop, hintLevel: 1, hintsUnavailable: false }));
    expect(one).toContain("North a bit.");
    expect(one).not.toContain("By the crane.");
  });

  it("shows the primer the way the game's own reader lays it out", () => {
    const source = stop("a", { primer: { title: "Before the boats", text: "Salt.", extra: { items: ["Tar", "Hemp"] } } });
    const out = html(createElement(PrimerScreen, { find: previewFind(source, 0, hunt), stopNumber: 1, onNext: noop }));
    for (const text of ["Before the boats", "Salt.", "Hemp", "I'm ready"]) expect(out).toContain(text);
  });

  it("says when a challenge hasn't been written", () => {
    const blank = stop("a");
    expect(html(createElement(ChallengeScreen, { stop: blank, find: previewFind(blank, 0, hunt), stopNumber: 1 }))).toContain("no challenge yet");
  });

  it("has previous and next, and stops at the ends", () => {
    const stops = [challengeOf("short_text"), { ...challengeOf("short_text"), id: "b" }];
    const out = html(createElement(PlayerPreview, { stops, index: 0, hunt, metadata: {}, onGo: noop, onClose: noop }));
    expect(out).toMatch(/aria-disabled="true"[^>]*>Previous stop/);
    expect(out).toMatch(/aria-disabled="false"[^>]*>Next stop/);
    expect(out).toContain("What a player sees at stop 1");
  });
});
