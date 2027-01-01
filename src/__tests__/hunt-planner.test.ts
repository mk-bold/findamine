import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseHuntFile } from "@/lib/hunts/file/schema";
import { planHunt, qualityInput } from "@/lib/hunts/file/plan";
import { describePlan, fillPlan, planHunts, type PlannedHunt, type PlanRequest } from "@/lib/hunts/planner";
import { sightFits, soleNumber, soleYear } from "@/lib/hunts/planner/candidates";
import { parsePlanArgs } from "@/lib/hunts/planner/options";
import { pickWeighted } from "@/lib/hunts/planner/route";
import { checkPlacePack, distanceM, type Place, type PlacePack } from "@/lib/hunts/places/place-pack";
import { checkHunt, normalizeHunt } from "@/lib/hunts/quality";
import { estimateMinutes } from "@/lib/hunts/quality/playability";
import { inventedWriting } from "./support/plan-writing";

// Hundreds of plans take a while when the machine is busy.
vi.setConfig({ testTimeout: 30_000 });

function loadPack(): PlacePack {
  const { pack, errors } = checkPlacePack(JSON.parse(readFileSync(path.resolve(__dirname, "../../data/place-packs/byu-provo.json"), "utf8")), "2027-01-15");
  if (!pack) throw new Error(errors.join("\n"));
  return pack;
}

const pack = loadPack();
const placeOf = (id: string) => pack.places.find((p) => p.id === id)!;
const HELD = ["arts-building", "bean-museum", "botany-pond", "knight-building", "paleontology-museum"];

const request = (change: Partial<PlanRequest> = {}): PlanRequest => ({
  seed: 7, stops: 5, minutes: 45, audience: "adults", start: null, exclude: [], include: [], ...change,
});

function plansOf(change: Partial<PlanRequest> = {}, count = 1, from: PlacePack = pack): PlannedHunt[] {
  const result = planHunts(from, request(change), count);
  if (!result.ok) throw new Error(result.error);
  return result.plans;
}
const planOf = (change: Partial<PlanRequest> = {}, from: PlacePack = pack) => plansOf(change, 1, from)[0];
function errorOf(change: Partial<PlanRequest>, count = 1, from: PlacePack = pack): string {
  const result = planHunts(from, request(change), count);
  return result.ok ? "" : result.error;
}
const withPlaces = (change: (place: Place) => Place): PlacePack => ({ ...pack, places: pack.places.map(change) });
const idsOf = (plan: PlannedHunt) => plan.stops.map((s) => s.placeId);

/** Sizes and seeds spread wide enough to meet every kind of stop. */
const SEEDS = Array.from({ length: 60 }, (_, seed) => seed);
const many = SEEDS.map((seed) => planOf({ seed, stops: 4 + (seed % 5), minutes: 36 + (seed % 5) * 7 }));
const everyStop = many.flatMap((plan) => plan.stops);

describe("the same request", () => {
  it("always gives the same plan, and leaves the pack alone", () => {
    const before = structuredClone(pack);
    expect(plansOf({}, 3)).toEqual(plansOf({}, 3));
    expect(pack).toEqual(before);
  });

  it("gives different plans for different seeds", () => {
    const sets = new Set(SEEDS.map((seed) => idsOf(planOf({ seed })).sort().join()));
    expect(sets.size).toBeGreaterThan(SEEDS.length * 0.7);
  });

  it("makes each plan of a batch again from its own seed", () => {
    const plans = plansOf({}, 6);
    expect(new Set(plans.map((p) => p.key)).size).toBe(6);
    for (const plan of plans) expect(planOf(plan.request)).toEqual(plan);
    plans.forEach((plan, i) =>
      plans.slice(0, i).forEach((other) => expect(idsOf(plan).filter((id) => !idsOf(other).includes(id)).length).toBeGreaterThanOrEqual(2))
    );
  });
});

describe("every plan, over many seeds and sizes", () => {
  it("has the stops asked for, each place once, close to the time asked for", () => {
    many.forEach((plan) => {
      expect(new Set(idsOf(plan)).size).toBe(plan.request.stops);
      expect(Math.abs(plan.minutes - plan.request.minutes)).toBeLessThanOrEqual(plan.request.minutes * 0.15);
    });
  });

  it("leaves out places on hold", () => {
    expect(pack.places.filter((p) => p.hold).map((p) => p.id).sort()).toEqual(HELD);
    expect(everyStop.filter((s) => HELD.includes(s.placeId))).toEqual([]);
  });

  it("never uses two places whose circles touch", () => {
    for (const { stops } of many) {
      stops.forEach((a, i) => stops.slice(0, i).forEach((b) => expect(distanceM(a.file, b.file)).toBeGreaterThanOrEqual(a.file.radius + b.file.radius)));
    }
  });

  it("grades only on firm facts, never on something to see", () => {
    for (const { answer, placeId, facts } of everyStop) {
      if (answer.kind === "open") continue;
      const ids = answer.kind === "order" ? answer.events.map((e) => e.factId) : [answer.factId];
      for (const id of ids) {
        expect(facts.map((f) => f.id)).toContain(id);
        const fact = placeOf(placeId).facts.find((f) => f.id === id)!;
        expect([fact.confidence, fact.note]).toEqual(["high", undefined]);
        if (answer.kind === "number") expect(fact.text.replaceAll(",", "")).toContain(String(answer.value));
      }
    }
    expect(new Set(everyStop.map((s) => s.answer.kind))).toEqual(new Set(["open", "number", "words", "order"]));
  });

  it("takes every graded answer from a fact behind the stop's odd detail", () => {
    for (const { answer, placeId, oddDetail } of everyStop) {
      if (answer.kind === "open") continue;
      const ids = answer.kind === "order" ? answer.events.map((e) => e.factId) : [answer.factId];
      const detail = placeOf(placeId).oddDetails.find((d) => d.text === oddDetail)!;
      expect(detail.basedOn.some((id) => ids.includes(id))).toBe(true);
    }
  });

  it("mostly sends players to something that belongs to the odd detail, when there is such a thing", () => {
    const fits = everyStop.filter((s) => s.onSite).flatMap(({ placeId, oddDetail, sight }) => {
      const { oddDetails, visibleThings, facts } = placeOf(placeId);
      const detail = oddDetails.find((d) => d.text === oddDetail)!;
      const possible = visibleThings.some((v) => v.action !== "hear" && sightFits(v, detail, facts));
      return possible ? [sightFits(sight!, detail, facts)] : [];
    });
    expect(fits.length).toBeGreaterThan(20);
    expect(fits.filter(Boolean).length / fits.length).toBeGreaterThan(0.7);
  });

  it("flags every sight that nobody has confirmed, and every pin nobody has stood on", () => {
    for (const { sight, walkChecks, placeId } of everyStop) {
      if (sight?.needsWalk) expect(walkChecks.join()).toContain(sight.text);
      if (placeOf(placeId).pin.status === "mapped") expect(walkChecks.join()).toContain("Stand there");
    }
  });

  it("gives each on-site challenge something to see, and has them at half the stops or more", () => {
    for (const plan of many) {
      expect(plan.onSiteStops.length).toBeGreaterThanOrEqual(plan.stops.length / 2);
      plan.stops.filter((s) => s.onSite).forEach((s) => expect(s.sight).not.toBeNull());
    }
  });

  it("ends with something the player writes", () => {
    for (const { stops } of many) expect(["short_text", "creative_writing"]).toContain(stops[stops.length - 1].file.type);
  });

  it("carries the pack's warnings", () => {
    for (const { placeId, avoid, sensitivity, facts, file } of everyStop) {
      const { access, facts: known } = placeOf(placeId);
      expect({ avoid, sensitivity, flags: file.hazard_flags }).toEqual({ avoid: access.avoid, sensitivity: access.sensitivity, flags: access.hazardFlags });
      expect(Boolean(file.safety)).toBe(access.hazardFlags.length > 0);
      facts.forEach((f) => expect(f.note).toBe(known.find((k) => k.id === f.id)!.note));
      if (sensitivity === "respectful") expect(file.type).not.toBe("creative_writing");
    }
    for (const plan of many) {
      expect(plan.stops.filter((s) => s.sensitivity === "respectful").length).toBeLessThanOrEqual(1);
      expect(plan.doNotMention.map((d) => d.name)).toEqual(pack.doNotUse.map((d) => d.name));
      expect(JSON.stringify(plan.stops)).not.toContain("Widtsoe");
      expect(plan.attribution).toEqual(pack.attribution);
    }
  });

  it("becomes a hunt file that imports, fails no rule and earns full route marks", () => {
    for (const plan of many) {
      const filled = fillPlan(plan, inventedWriting(plan));
      if (!filled.ok) throw new Error(filled.errors.join("\n"));
      const { file } = filled;
      expect(planHunt(file).stops).toHaveLength(plan.stops.length);
      expect(file.description).toContain("OpenStreetMap contributors");
      const draft = normalizeHunt(qualityInput(file));
      if (!draft.ok) throw new Error(draft.errors.join("\n"));
      expect(estimateMinutes(draft.draft)).toBe(plan.minutes);
      const report = checkHunt(draft.draft);
      expect(report.findings.filter((f) => f.severity === "gate"), plan.key).toEqual([]);
      expect(report.findings.filter((f) => /^fact-(?!computed)/.test(f.rule)), plan.key).toEqual([]);
      const routeRules = ["stop-count", "walk-distance", "longest-leg", "duration-honest", "backtracking", "challenge-variety", "on-site-share"];
      expect(report.playability.rules.filter((r) => routeRules.includes(r.rule) && r.score !== null && r.score < 1), plan.key).toEqual([]);
    }
  });
});

describe("options", () => {
  it("starts where it is told to", () => {
    for (const seed of SEEDS.slice(0, 10)) expect(idsOf(planOf({ seed, start: "victory-bell" }))[0]).toBe("victory-bell");
  });

  it("leaves out excluded places, and lets a held one in only when asked", () => {
    const exclude = ["lee-library", "tree-of-wisdom", "museum-of-art"];
    expect(SEEDS.slice(0, 20).flatMap((seed) => idsOf(planOf({ seed, exclude }))).filter((id) => exclude.includes(id))).toEqual([]);
    expect(errorOf({ start: "bean-museum" })).toContain("on hold");
    expect(idsOf(planOf({ start: "bean-museum", include: ["bean-museum"] }))[0]).toBe("bean-museum");
  });

  it.each([
    ["an unknown place", { exclude: ["narnia"] }, "no place called narnia"],
    ["an excluded start", { start: "victory-bell", exclude: ["victory-bell"] }, "also excluded"],
    ["a place both in and out", { include: ["bean-museum"], exclude: ["bean-museum"] }, "both included and excluded"],
    ["too few stops", { stops: 3 }, "from 4 to 8"],
    ["part of a stop", { stops: 4.5 }, "whole number"],
    ["no time", { minutes: 0 }, "minutes must be"],
    ["a seed below zero", { seed: -1 }, "seed must be"],
    ["more time than any route takes", { minutes: 200 }, "you asked for 200"],
    ["less time than any route takes", { minutes: 12 }, "you asked for 12"],
    ["too few places", { exclude: pack.places.slice(3).map((p) => p.id) }, "Only 3 places"],
  ])("explains %s", (_label, change, message) => {
    expect(errorOf(change)).toContain(message);
  });

  it("says when there aren't enough different plans", () => {
    const keep = ["museum-of-art", "moa-sculpture-garden", "wilkinson-center", "lee-library", "carillon-tower"];
    const exclude = pack.places.map((p) => p.id).filter((id) => !keep.includes(id));
    expect(errorOf({ stops: 4, minutes: 32, exclude }, 5)).toMatch(/^Only \d plans/);
    expect(errorOf({}, 21)).toContain("count must be");
  });
});

describe("a pack's warnings", () => {
  it("rule out places of worship and places that are gone", () => {
    const worship = withPlaces((p) => (p.id === "victory-bell" ? { ...p, access: { ...p.access, sensitivity: "worship" } } : p));
    expect(errorOf({ start: "victory-bell" }, 1, worship)).toContain("rule out");
    const gone = { ...pack, doNotUse: [{ ...pack.doNotUse[0], name: "Victory Bell" }] };
    expect(errorOf({ start: "victory-bell" }, 1, gone)).toContain("rule out");
  });

  it("rule out details that rest on hearsay", () => {
    const hearsay = withPlaces((p) => ({ ...p, facts: p.facts.map((f) => ({ ...f, confidence: "low" as const })) }));
    expect(errorOf({}, 1, hearsay)).toContain("Only 0 places");
  });

  it("make places with firm odd details come up more often", () => {
    const weak = new Set(pack.places.filter((_, i) => i % 2 === 0).map((p) => p.id));
    const shaky = withPlaces((p) => (weak.has(p.id) ? { ...p, facts: p.facts.map((f) => ({ ...f, confidence: "medium" as const, note: "Old." })) } : p));
    const share = (from: PlacePack) => {
      const ids = SEEDS.slice(0, 30).flatMap((seed) => idsOf(planOf({ seed }, from)));
      return ids.filter((id) => weak.has(id)).length / ids.length;
    };
    expect(share(shaky)).toBeLessThan(share(pack) * 0.8);
  });
});

describe("numbers and years a fact can be graded on", () => {
  it.each([
    ["The bronze weighs 4,900 pounds.", 4900],
    ["The most tests in one day, as of 2001, was 10,123, on June 16, 1999.", 10123],
    ["The original cost $21,766.", 21766],
    ["It is about 161 feet tall.", null],
    ["More than 34,000 people came.", null],
    ["A 9-by-12-foot model for his 96th birthday in the 1980s.", null],
    ["38 jacks lifted it 8 feet a day.", null],
    ["It weighs 3 million pounds.", null],
    ["It opened in 1925.", null],
  ])("%s", (text, value) => expect(soleNumber(text)).toBe(value));

  it.each([
    ["In March 1956 the bells rang.", 1956],
    ["By 2006 it had moved.", null],
    ["In 1918 it opened, and in 1935 it grew.", null],
    ["They came over in the 1940s.", null],
    ["A list dated 2055 B.C.", null],
  ])("%s", (text, year) => expect(soleYear(text)).toBe(year));
});

describe("fillPlan", () => {
  const plan = many.find((p) => p.stops.some((s) => s.answer.kind === "words"))!;
  const at = plan.stops.findIndex((s) => s.answer.kind === "words");
  const openAt = plan.stops.findIndex((s) => s.answer.kind === "open");
  const writing = inventedWriting(plan);
  const errorsWith = (i: number, change: Record<string, unknown>) => {
    const result = fillPlan(plan, { ...writing, stops: writing.stops.map((s, k) => (k === i ? { ...s, ...change } : s)) });
    return result.ok ? "" : result.errors.join();
  };

  it("names what is missing or doesn't belong", () => {
    expect(errorsWith(at, { correct_answer: undefined })).toContain(`stops[${at}].correct_answer: this stop needs it`);
    expect(errorsWith(openAt, { correct_answer: "x" })).toContain("has no use for it");
    expect(errorsWith(at, { hints: ["one"] })).toContain("hints");
    expect(errorsWith(at, { lat: 1 })).toContain("lat");
    const short = fillPlan(plan, { ...writing, stops: writing.stops.slice(1) });
    expect(short.ok).toBe(false);
  });

  it("wants a label for exactly the events in an order, without commas", () => {
    const ordered = many.find((p) => p.stops.some((s) => s.answer.kind === "order"))!;
    const words = inventedWriting(ordered);
    const errors = (labels: Record<string, string>) => {
      const result = fillPlan(ordered, { ...words, stops: words.stops.map((s) => (s.labels ? { ...s, labels } : s)) });
      return result.ok ? "" : result.errors.join();
    };
    expect(errors({ other: "Red kite" })).toContain("needs exactly these");
    expect(errors({ other: "Red, kite" })).toContain("comma");
  });

  it("never shows an order already solved", () => {
    const orders = everyStop.flatMap((s) => (s.answer.kind === "order" ? [s.answer] : []));
    for (const { shown } of orders) expect(shown.every((n, i) => n === i)).toBe(false);
  });
});

describe("pickWeighted", () => {
  it("skips weightless items and gives up when nothing has weight", () => {
    expect(pickWeighted(() => 0, ["a", "b"], (x) => (x === "a" ? 0 : 1))).toBe("b");
    expect(pickWeighted(() => 0.999999, ["a", "b", "c"], (x) => (x === "c" ? 0 : 1))).toBe("b");
    expect(pickWeighted(() => 0.5, ["a"], () => 0)).toBeNull();
    expect(pickWeighted(() => 0.5, [], () => 1)).toBeNull();
  });
});

describe("plan-hunt.mjs", () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [path.resolve("scripts/plan-hunt.mjs"), ...args], { encoding: "utf8" });
  const basic = ["--pack", "byu-provo", "--stops", "5", "--minutes", "45", "--seed", "7"];

  it("prints what the module plans", () => {
    const json = run(...basic, "--count", "2", "--json");
    expect(json.status, json.stderr).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual({ plans: plansOf({}, 2) });
    const text = run(...basic);
    expect(text.stdout.trim()).toBe(describePlan(planOf()).join("\n"));
    expect(text.stdout).toContain("OpenStreetMap contributors");
  });

  it("exits 1 when no plan fits and 2 when the command is wrong", () => {
    const none = run("--pack", "byu-provo", "--stops", "5", "--minutes", "200", "--seed", "7");
    expect([none.status, none.stdout]).toEqual([1, ""]);
    expect(none.stderr).toContain("No plan fits");
    expect(run("--pack", "../secrets", ...basic.slice(2)).status).toBe(2);
  });

  it("reads its options, and refuses bad ones", () => {
    const parsed = parsePlanArgs([...basic, "--start", "victory-bell", "--exclude", "a, b", "--exclude", "b,c", "--audience", "teens"]);
    expect(parsed.ok && parsed.options.request).toEqual(request({ start: "victory-bell", exclude: ["a", "b", "c"], audience: "teens" }));
    const error = (...args: string[]) => {
      const result = parsePlanArgs(args);
      return result.ok ? "" : result.error;
    };
    expect(error(...basic.slice(2))).toContain("--pack");
    expect(error(...basic.slice(0, 6))).toContain("--seed");
    expect(error(...basic, "--audience", "toString")).toContain("--audience");
    expect(error(...basic, "--sedd", "1")).toContain("--sedd");
  });
});

it("still fills in after a trip through JSON", () => {
  const plan = JSON.parse(JSON.stringify(planOf()));
  const filled = fillPlan(plan, inventedWriting(plan));
  expect(filled.ok && parseHuntFile(JSON.parse(JSON.stringify(filled.file))).ok).toBe(true);
});
