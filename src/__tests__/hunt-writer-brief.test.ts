import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { parseHuntFile } from "@/lib/hunts/file/schema";
import { checkPlacePack } from "@/lib/hunts/places/place-pack";
import { planHunts, type PlannedHunt } from "@/lib/hunts/planner";
import { blankWriting, writerBrief } from "@/lib/hunts/planner/writer-brief";
import { inventedWriting } from "./support/plan-writing";

// Each run of the script compiles the app's code.
vi.setConfig({ testTimeout: 60_000 });

const { pack } = checkPlacePack(JSON.parse(readFileSync(path.resolve("data/place-packs/byu-provo.json"), "utf8")), "2027-01-15");
const plans = Array.from({ length: 30 }, (_, seed): PlannedHunt => {
  const result = planHunts(pack!, { seed, stops: 4 + (seed % 4), minutes: 40 + (seed % 4) * 6, audience: "adults", start: null, exclude: [], include: [] }, 1);
  if (!result.ok) throw new Error(result.error);
  return result.plans[0];
});

describe("the writer's brief", () => {
  it("asks for exactly the keys that fit the plan", () => {
    const shape = (writing: Record<string, unknown>) => (writing.stops as object[]).map((s) => Object.keys(s).sort());
    for (const plan of plans) {
      const invented = inventedWriting(plan) as unknown as Record<string, unknown>;
      const blank = blankWriting(plan);
      expect(Object.keys(blank).sort()).toEqual(Object.keys(invented).sort());
      expect(shape(blank)).toEqual(shape(invented));
    }
  });

  it("gives the writer every fact, name to avoid and warning, and no notes meant for the person who walks it", () => {
    for (const plan of plans) {
      const brief = writerBrief(plan);
      for (const { facts, avoid, file, oddDetail, walkChecks } of plan.stops) {
        for (const text of [...facts.map((f) => f.text), ...avoid, ...file.aliases, file.place, oddDetail]) expect(brief).toContain(text);
        for (const check of walkChecks) expect(brief).not.toContain(check);
      }
      for (const { name } of plan.doNotMention) expect(brief).toContain(name);
      expect(brief).not.toMatch(/undefined|\[object|doNotMention/);
    }
  });

  it("warns that a primer is read before the clue", () => {
    const withPrimer = plans.filter((p) => p.stops.some((s) => s.answer.kind !== "open"));
    expect(withPrimer.length).toBeGreaterThan(0);
    for (const plan of withPrimer) expect(writerBrief(plan)).toContain("Players read this BEFORE the clue");
  });
});

describe("scripts/write-hunt.mjs", () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "write-hunt-"));
  afterAll(() => rmSync(cwd, { recursive: true }));
  const run = (...args: string[]) => spawnSync(process.execPath, [path.resolve("scripts/write-hunt.mjs"), ...args], { cwd, encoding: "utf8" });

  it("goes from a plan to a hunt file, and keeps the writing when a plan is started again", () => {
    const start = ["start", "--pack", "byu-provo", "--stops", "5", "--minutes", "45", "--seed", "7"];
    expect(run(...start)).toMatchObject({ status: 0, stderr: "" });
    const dir = path.join("hunt-runs", readdirSync(path.join(cwd, "hunt-runs"))[0]);
    const at = (file: string) => path.join(cwd, dir, file);

    expect(run("check", dir)).toMatchObject({ status: 2, stderr: expect.stringContaining("writing.json isn't there") });

    const writing = inventedWriting(JSON.parse(readFileSync(at("plan.json"), "utf8")));
    writeFileSync(at("writing.json"), JSON.stringify({ ...writing, minutes: 5 }));
    expect(run("check", dir)).toMatchObject({ status: 1, stderr: expect.stringContaining("doesn't fit the plan") });
    expect(existsSync(at("hunt.json"))).toBe(false);

    writeFileSync(at("writing.json"), JSON.stringify(writing));
    expect(run("check", dir).stdout).toContain("Before anyone plays it");
    const hunt = parseHuntFile(JSON.parse(readFileSync(at("hunt.json"), "utf8")));
    expect(hunt.ok && hunt.file.meta).toMatchObject({ navigation_help: "medium", clue_delivery: "fixed_order" });

    run(...start);
    expect(JSON.parse(readFileSync(at("writing.json"), "utf8"))).toEqual(writing);
  });

  it("explains itself when the command is wrong", () => {
    for (const args of [[], ["toString"], ["check"], ["start", "--pack", "byu-provo"]]) {
      expect(run(...args)).toMatchObject({ status: 2, stderr: expect.stringContaining("Usage:") });
    }
  });
});
