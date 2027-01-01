import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { gradeAnswer } from "@/app/api/v1/play/_lib/grading";
import { huntIdFor, planHunt, qualityInput } from "@/lib/hunts/file/plan";
import { parseHuntFile } from "@/lib/hunts/file/schema";
import { checkHunt, normalizeHunt } from "@/lib/hunts/quality";
import { VALID_CHALLENGE_TYPES } from "@/lib/utils/ai-validation";
import { EXAMPLE_PATH, exampleJson, exampleWith, parsed } from "./support/hunt-file";

type Json = Record<string, unknown>;

const errorsOf = (input: unknown): string => {
  const result = parseHuntFile(input);
  return result.ok ? "" : result.errors.join("\n");
};
const withStop = (change: Json, index = 0) => exampleWith({}, { index, change });
const challenge = (type: string, content: Json) => withStop({ type, content });

describe("the example hunt", () => {
  it("is valid and passes the quality checker", () => {
    const draft = normalizeHunt(qualityInput(parsed(exampleJson())));
    if (!draft.ok) throw new Error(draft.errors.join("\n"));
    const report = checkHunt(draft.draft);
    expect(report.findings.filter((f) => f.severity === "gate")).toEqual([]);
    expect(report.status).toBe("pass");
  });
});

describe("parseHuntFile", () => {
  it("refuses anything but a version 1 object", () => {
    expect(errorsOf([exampleJson()])).toContain("object");
    expect(errorsOf(exampleWith({ format_version: 2 }))).toContain("format_version");
  });

  it("names the path of every problem at once", () => {
    const errors = errorsOf(exampleWith({ audience: "dogs", key: "Not A Key" }, { index: 1, change: { lat: 91, radius: 5 } }));
    for (const at of ["audience", "key", "stops[1].lat", "stops[1].radius"]) expect(errors).toContain(at);
  });

  it("refuses unknown keys, so a typo is not silently dropped", () => {
    expect(errorsOf(exampleWith({ tittle: "x" }))).toContain("tittle");
    expect(errorsOf(withStop({ hint: ["x"] }))).toContain("stops[0]");
    expect(errorsOf(challenge("numeric_entry", { question: "How many?", correct_answer: 3, options: ["3"] }))).toContain("options");
  });

  it("refuses settings that would publish a hunt or enrol it in a study", () => {
    for (const change of [{ status: "published" }, { is_public: true }, { review_status: "approved" }, { meta: { study_hunt: true } }]) {
      expect(errorsOf(exampleWith(change))).not.toBe("");
    }
  });

  it("covers every challenge type the app has", () => {
    const content: Record<string, Json> = {
      multiple_choice: { question: "Which?", options: ["A", "B"], correct_answer: "A" },
      numeric_entry: { question: "How many?", correct_answer: 4 },
      sorting_ordering: { question: "Order?", items: ["b", "a", "c"], correct_order: ["a", "b", "c"] },
    };
    for (const type of VALID_CHALLENGE_TYPES) {
      expect(errorsOf(challenge(type, content[type] ?? { question: "Do it." })), type).toBe("");
    }
    expect(errorsOf(challenge("riddle", { question: "Do it." }))).toContain("type");
  });

  it("refuses answers a player could never match", () => {
    expect(errorsOf(challenge("photo_observation", { question: "Snap it.", correct_answer: "cat" }))).toContain("correct_answer");
    expect(errorsOf(challenge("numeric_entry", { question: "How many?", correct_answer: "a few" }))).toContain("correct_answer");
    const partial = { question: "Say?", correct_answer: "cat", partial_answers: { Kitten: 0.5 } };
    expect(errorsOf(challenge("short_text", partial))).toContain("lower case");
    expect(errorsOf(challenge("short_text", { ...partial, partial_answers: { kitten: 1 } }))).toContain("partial_answers");
  });

  it("takes a fact source as a web page or a dated visit, always with the fact", () => {
    const ok = [{ url: "https://example.com/a", fact: "It is red." }, { visited: "2026-12-01", fact: "It is red." }];
    expect(errorsOf(withStop({ fact_sources: ok }))).toBe("");
    for (const bad of [{ url: "https://example.com" }, { fact: "x" }, { url: "javascript:alert(1)", fact: "x" }, { visited: "last week", fact: "x" }]) {
      expect(errorsOf(withStop({ fact_sources: [bad] })), JSON.stringify(bad)).toContain("fact_sources");
    }
  });

  it("asks for a team size only on team hunts and in the right order", () => {
    expect(errorsOf(exampleWith({ play_mode: "team_self_select", min_team_size: 2, max_team_size: 5 }))).toBe("");
    expect(errorsOf(exampleWith({ play_mode: "team_self_select", min_team_size: 6, max_team_size: 5 }))).toContain("max_team_size");
    expect(errorsOf(exampleWith({ min_team_size: 2 }))).toContain("min_team_size");
  });
});

describe("planHunt", () => {
  const plan = planHunt(parsed(exampleJson()));

  it("gives the same key the same hunt id, and another key another id", () => {
    expect(huntIdFor("a-key")).toBe(huntIdFor("a-key"));
    expect(huntIdFor("a-key")).not.toBe(huntIdFor("b-key"));
    expect(huntIdFor("a-key")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("keeps the order, pins and answers", () => {
    expect(plan.stops.map((s) => s.location.name)).toEqual(exampleJson().stops.map((s) => s.place));
    expect(plan.stops.map((s) => s.find.sort_order)).toEqual([0, 1, 2, 3]);
    expect(plan.stops[0].location).toMatchObject({ latitude: -48.8767, longitude: -123.3933, radius_meters: 35 });
    expect(gradeAnswer({ content: plan.stops[0].task.content }, "47").isCorrect).toBe(true);
    expect(gradeAnswer({ content: plan.stops[0].task.content }, "46").partialCredit).toBe(0.5);
    expect(plan.stops[2].task.content.correct_answer).toBeNull();
    expect(plan.stops[2].primer).toBeNull();
  });

  it("works out the map area and uses the app's defaults for new hunts", () => {
    expect(plan.hunt.center_latitude).toBeCloseTo(-48.8761, 4);
    expect(plan.hunt.search_radius_km).toBeGreaterThan(0);
    expect(plan.hunt.metadata).toMatchObject({ scoring_version: 2, clue_delivery: "fixed_order", shuffle_stops: false, navigation_help: "medium" });
  });

  it("makes players solve the clues unless the file asks for a map", () => {
    const helpFor = (meta: Record<string, unknown>) => {
      const parsed = parseHuntFile({ ...exampleJson(), meta });
      return parsed.ok ? parsed.file.meta.navigation_help : parsed.errors;
    };
    expect(helpFor({})).toBe("medium");
    expect(helpFor({ navigation_help: "easy" })).toBe("easy");
  });

  it("keeps sources, answers and the fingerprint out of the hunt's own metadata, which players can read", () => {
    expect(plan.stops[0].find.metadata.hunt_file).toMatchObject({ fact_sources: [{ fact: expect.stringContaining("1904") }] });
    const open = JSON.stringify(plan.hunt.metadata);
    for (const secret of ["1904", "fact_sources", plan.fingerprint]) expect(open).not.toContain(secret);
  });

  it("keeps sources and aliases out of the challenge and primer, which are sent to players", () => {
    const sent = JSON.stringify(plan.stops.map((s) => [s.task, s.primer]));
    expect(sent).not.toContain("example.com");
    expect(sent).not.toContain("Old Marrowby");
  });

  it("changes the fingerprint when the hunt changes, not when the JSON is laid out differently", () => {
    const { title, ...rest } = exampleJson();
    expect(planHunt(parsed({ ...rest, title })).fingerprint).toBe(plan.fingerprint);
    expect(planHunt(parsed(exampleWith({ title: "Another" }))).fingerprint).not.toBe(plan.fingerprint);
  });
});

describe("qualityInput", () => {
  it("tells the checker when players may not have seen an earlier primer", () => {
    const shuffled = (clue_delivery: string) => {
      const result = normalizeHunt(qualityInput(parsed(exampleWith({ meta: { clue_delivery } }))));
      return result.ok && result.draft.shuffled;
    };
    expect([shuffled("fixed_order"), shuffled("random_order"), shuffled("all_at_once")]).toEqual([false, true, true]);
  });
});

describe("check-hunt-quality.mjs on a hunt file", () => {
  const check = (file: string) => spawnSync(process.execPath, [path.resolve("scripts/check-hunt-quality.mjs"), file, "--json"], { encoding: "utf8" });

  it("gives the report the importer gives, fact sources included", () => {
    const { stdout, stderr, status } = check(EXAMPLE_PATH);
    expect(stderr).toBe("");
    expect(status).toBe(0);
    const draft = normalizeHunt(qualityInput(parsed(exampleJson())));
    expect(JSON.parse(stdout)).toEqual([draft.ok && checkHunt(draft.draft)]);
  }, 30_000);

  it("names what is wrong with a hunt file that doesn't match the format", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "hunt-file-"));
    try {
      const file = path.join(dir, "bad.json");
      writeFileSync(file, JSON.stringify(exampleWith({ tittle: "x" })));
      const { stderr, status } = check(file);
      expect(status).toBe(2);
      expect(stderr).toContain("tittle");
    } finally {
      rmSync(dir, { recursive: true });
    }
  }, 30_000);
});
