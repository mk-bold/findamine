import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QualityPanel } from "@/components/hunts/workspace/quality-panel";
import { draftReport } from "@/lib/hunts/workspace/checks";
import { UNTITLED } from "@/lib/hunts/workspace/defaults";
import { MAX_SUGGESTIONS } from "@/lib/hunts/workspace/suggestions";
import type { HuntFields, Stop } from "@/lib/hunts/workspace/types";
import { draftOf, savedHunt, stop } from "./support/workspace";

const CLUES = [
  "Captain Moth hid her lantern where forty iron boats once waited for the tide to turn.",
  "Her lantern smells of fish here, beside a red door that nobody has opened since spring.",
  "Count the gulls. Moth swore one of them stole the lantern and sold it for bread.",
  "You met a captain, a red door and a gull. One of them is carved above your head now.",
];
const TYPES = ["photo_observation", "numeric_entry", "multiple_choice", "photo_observation"] as const;
const stops = (change: (s: Stop, i: number) => Stop = (s) => s): Stop[] =>
  CLUES.map((clue, i) =>
    change(stop(`s${i}`, {
      place: { lat: 40.25 + i * 0.002, name: `Harbor ${i}` },
      clue: { clue, hints: ["Walk to the salt air.", "Near the crane.", `Harbor ${i}`] },
      challenge: { type: TYPES[i], question: "Count the rivets you can see on the lantern.", options: ["4", "9"], correctOption: 0 },
    }), i)
  );
const report = (list: Stop[], hunt: Partial<HuntFields> = {}) => {
  const saved = savedHunt(list);
  return draftReport({ ...draftOf(saved), hunt: { ...saved.hunt, title: "Captain Moth's Lantern", description: "A walk.", minutes: 25, ...hunt } }, saved);
};
const quality = (...args: Parameters<typeof report>) => report(...args).quality!;

describe("live quality", () => {
  it("has little to say about a hunt that plays well and has a voice", () => {
    expect(quality(stops())).toMatchObject({ playability: { level: "good" }, personality: { level: "good" } });
  });

  it("waits until there is something to judge", () => {
    expect(quality([]).playability.level).toBe("waiting");
    expect(quality([stop("a"), stop("b")]).personality.level).toBe("waiting");
    expect(quality([stop("a"), stop("b")]).suggestions.filter((s) => s.kind === "personality")).toEqual([]);
  });

  it("points a stock phrase at the box it is in", () => {
    const found = quality(stops((s, i) => (i === 1 ? { ...s, clue: { ...s.clue, hints: ["A hidden gem.", ...s.clue.hints.slice(1)] } } : s)));
    expect(found.suggestions).toContainEqual(expect.objectContaining({ kind: "personality", stopId: "s1", field: "hint-1", text: expect.stringContaining("hidden gem") }));
  });

  it("gives a few suggestions, never two for one rule, each with somewhere to go", () => {
    const flat = quality(stops((s) => ({ ...s, clue: { clue: "Go there.", hints: ["x", "y", "z"] }, challenge: { ...s.challenge, type: "short_text", question: "Why?" } })), { title: "City Walk", minutes: 300 });
    expect(flat.suggestions).toHaveLength(MAX_SUGGESTIONS);
    expect(new Set(flat.suggestions.map((s) => s.key)).size).toBe(MAX_SUGGESTIONS);
    for (const s of flat.suggestions) expect(s.stopId !== null || s.field !== null, s.text).toBe(true);
  });

  it("sends the hunt's length to Settings", () => {
    expect(quality(stops(), { minutes: 300 }).suggestions).toContainEqual(expect.objectContaining({ field: "minutes", stopId: null }));
  });

  it("asks an untitled hunt for a title, not for more of the word untitled", () => {
    const texts = quality(stops(), { title: UNTITLED }).suggestions.filter((s) => s.kind === "personality").map((s) => s.field);
    expect(texts).toEqual(["title"]);
  });

  it("doesn't repeat what the to-fix list already says", () => {
    const { checks, quality: q } = report(stops((s, i) => (i === 0 ? { ...s, clue: { ...s.clue, clue: "" } } : s)));
    const fixes = new Set(checks.map((c) => `${c.stopId}:${c.field}`));
    expect(fixes).toContain("s0:clue");
    for (const s of q!.suggestions) expect(fixes).not.toContain(`${s.stopId}:${s.field}`);
  });

  it("never asks for challenge hints, which this builder can't write", () => {
    expect(JSON.stringify(quality(stops()).suggestions)).not.toMatch(/challenge hint/i);
  });

  it("adds nothing to the to-fix list", () => {
    expect(report(stops(), { title: "City Walk", minutes: 300 }).checks).toEqual([]);
  });

  it("calls personality a check for flat writing and gives no score", () => {
    const out = renderToStaticMarkup(createElement(QualityPanel, { stops: stops(), quality: quality(stops()), onGo: () => {} }));
    expect(out).toContain("catches flat writing");
    expect(out.replace(/<[^>]+>/g, " ")).not.toMatch(/\d+\s*(%|\/|out of|points)/);
  });
});
