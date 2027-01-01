import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkPlacePack, PIN_HAZARD_FLAGS } from "@/lib/hunts/places/place-pack";
import { HAZARD_FLAGS } from "@/lib/safety/hazards";

const TODAY = "2027-01-15";
const PACKS_DIR = path.resolve(__dirname, "../../data/place-packs");

function makePlace(overrides: Record<string, unknown> = {}) {
  return {
    id: "old-mill",
    name: "Old Mill",
    aliases: ["The Mill"],
    namedFor: null,
    kind: "building",
    cluster: "riverside",
    pin: {
      lat: 40.001,
      lng: -111.001,
      radiusM: 30,
      status: "mapped",
      standAt: "On the walk by the front door",
      source: { name: "OpenStreetMap", ref: "node/1", url: "https://www.openstreetmap.org/node/1" },
      crossChecks: [
        { source: "City map", url: "https://example.com/map", method: "coordinates", compared: "Front door", disagreementM: 2.5 },
      ],
    },
    access: { setting: "outdoors", hours: null, sensitivity: "none", avoid: [], hazardFlags: [], notes: "Open walk." },
    facts: [
      { id: "wheel", text: "The wheel was sold for scrap.", sources: ["https://example.com/a"], checked: "2026-12-31", confidence: "high" },
    ],
    oddDetails: [{ text: "The wheel was sold for scrap.", basedOn: ["wheel"] }],
    visibleThings: [
      { text: "A date stone over the door", action: "read", sources: ["https://example.com/a"], checked: "2026-12-31", needsWalk: true },
    ],
    ...overrides,
  };
}

function makePack(places: unknown[] = [makePlace()], overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: "test-town",
    name: "Test Town",
    audience: "adults",
    updated: "2026-12-31",
    bounds: { south: 40, west: -111.01, north: 40.01, east: -111 },
    attribution: [
      { source: "OpenStreetMap", text: "© OpenStreetMap contributors", license: "ODbL 1.0", url: "https://www.openstreetmap.org/copyright" },
    ],
    doNotUse: [{ name: "Old Bridge", reason: "Demolished.", sources: ["https://example.com/b"], checked: "2026-12-31" }],
    places,
    ...overrides,
  };
}

const check = (pack: unknown) => checkPlacePack(pack, TODAY);
const withPin = (pin: Record<string, unknown>) => makePlace({ pin: { ...makePlace().pin, ...pin } });
const withCrossCheck = (crossCheck: Record<string, unknown>) =>
  withPin({ crossChecks: [{ ...makePlace().pin.crossChecks[0], ...crossCheck }] });

describe("checkPlacePack", () => {
  it("accepts a complete pack", () => {
    const result = check(makePack());
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.pack?.places).toHaveLength(1);
  });

  it("does not change its input", () => {
    const pack = makePack();
    const before = structuredClone(pack);
    check(pack);
    expect(pack).toEqual(before);
  });

  it("names the field that is wrong", () => {
    const { errors, pack } = check(makePack([makePlace({ kind: "castle" })]));
    expect(pack).toBeNull();
    expect(errors.join()).toContain("places.0.kind");
  });

  it("refuses unknown fields, so a typo cannot hide", () => {
    expect(check(makePack([makePlace({ odDetails: [] })])).errors.join()).toContain("odDetails");
  });

  it.each([
    ["a radius phones can't detect", withPin({ radiusM: 5 })],
    ["a source that is not https", makePlace({ facts: [{ ...makePlace().facts[0], sources: ["http://example.com"] }] })],
    ["a fact with no source", makePlace({ facts: [{ ...makePlace().facts[0], sources: [] }] })],
    ["an impossible date", makePlace({ facts: [{ ...makePlace().facts[0], checked: "2026-02-31" }] })],
    ["no cross-check", withPin({ crossChecks: [] })],
    ["a place that is null", null],
  ])("refuses %s", (_label, place) => {
    expect(check(makePack([place])).errors.length).toBeGreaterThan(0);
  });

  it("refuses repeated place ids and repeated fact ids", () => {
    const fact = makePlace().facts[0];
    const { errors } = check(makePack([makePlace({ facts: [fact, fact] }), makePlace({ pin: { ...makePlace().pin, lat: 40.005 } })]));
    expect(errors.join()).toContain('place id "old-mill" is used twice');
    expect(errors.join()).toContain('fact id "wheel" is used twice');
  });

  it("refuses an odd detail that rests on a missing fact", () => {
    const { errors } = check(makePack([makePlace({ oddDetails: [{ text: "Haunted.", basedOn: ["ghost"] }] })]));
    expect(errors.join()).toContain('"ghost"');
  });

  it("refuses a pin outside the pack's area", () => {
    expect(check(makePack([withPin({ lat: 41 })])).errors.join()).toContain("outside the pack");
  });

  it("refuses dates in the future", () => {
    const place = makePlace({ facts: [{ ...makePlace().facts[0], checked: "2027-02-01" }] });
    expect(check(makePack([place])).errors.join()).toContain("in the future");
  });

  it("needs a walk date exactly when a pin is walked", () => {
    expect(check(makePack([withPin({ status: "walked" })])).errors.join()).toContain("walkedOn");
    expect(check(makePack([withPin({ walkedOn: "2027-01-02" })])).errors.join()).toContain("walkedOn");
    expect(check(makePack([withPin({ status: "walked", walkedOn: "2027-01-02" })])).errors).toEqual([]);
  });

  it("needs a distance unless the check only compared a description", () => {
    expect(check(makePack([withCrossCheck({ disagreementM: null })])).errors.join()).toContain("disagreementM");
    expect(check(makePack([withCrossCheck({ method: "description", disagreementM: null })])).errors).toEqual([]);
    expect(check(makePack([withCrossCheck({ method: "description", disagreementM: 4 })])).errors.join()).toContain("disagreementM");
  });

  it("needs an explanation when two sources differ by more than the radius", () => {
    expect(check(makePack([withCrossCheck({ disagreementM: 80 })])).errors.join()).toContain("note");
    const explained = check(makePack([withCrossCheck({ disagreementM: 80, note: "The other map marks the middle of the park." })]));
    expect(explained.errors).toEqual([]);
    expect(explained.warnings.join()).toContain("80 m");
  });

  it("lets a visible thing skip the walk only with two sources", () => {
    const thing = { ...makePlace().visibleThings[0], needsWalk: false };
    expect(check(makePack([makePlace({ visibleThings: [thing] })])).errors.join()).toContain("needsWalk");
    const twice = { ...thing, sources: ["https://example.com/a", "https://example.com/b"] };
    expect(check(makePack([makePlace({ visibleThings: [twice] })])).errors).toEqual([]);
  });

  it("needs OpenStreetMap's credit when a pin comes from it", () => {
    const attribution = [{ source: "City map", text: "City", license: "Public", url: "https://example.com" }];
    expect(check(makePack([makePlace()], { attribution })).errors.join()).toContain("ODbL");
  });

  it("warns about pins too close to be separate stops", () => {
    const { errors, warnings } = check(makePack([makePlace(), makePlace({ id: "mill-pond" })]));
    expect(errors).toEqual([]);
    expect(warnings.join()).toContain("old-mill and mill-pond");
  });

  it("lets a place be put on hold, with a reason and a real date", () => {
    expect(check(makePack([makePlace({ hold: { reason: "Under repair.", since: "2026-12-31" } })])).errors).toEqual([]);
    expect(check(makePack([makePlace({ hold: { since: "2026-12-31" } })])).errors.join()).toContain("hold.reason");
    expect(check(makePack([makePlace({ hold: { reason: "Under repair.", since: "2027-02-01" } })])).errors.join()).toContain("in the future");
  });

  it("uses the app's own hazard flags", () => {
    expect(PIN_HAZARD_FLAGS).toEqual(HAZARD_FLAGS);
  });
});

describe("packs in data/place-packs", () => {
  const files = readdirSync(PACKS_DIR).filter((f) => f.endsWith(".json"));

  it.each(files)("%s is valid and is named after its id", (file) => {
    const { errors, pack } = checkPlacePack(JSON.parse(readFileSync(path.join(PACKS_DIR, file), "utf8")), new Date().toISOString().slice(0, 10));
    expect(errors).toEqual([]);
    expect(`${pack?.id}.json`).toBe(file);
  });
});
