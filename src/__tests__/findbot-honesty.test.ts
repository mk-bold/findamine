import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The creator-facing generators must never hand back canned filler as if the
 * model had written it. No real AI API is called: both SDKs are mocked.
 */

const h = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: h.create } };
  },
}));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: vi.fn() };
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({}),
}));

import {
  generateClueWithHints,
  generateHint,
  generateModule,
  generateReadingCheck,
  recommendHunt,
  parseModelJson,
  DEFAULT_FINDBOT_MODEL,
  DEFAULT_FINDBOT_FALLBACK_MODEL,
  FINDBOT_TIMEOUT_MS,
  FINDBOT_MAX_RETRIES,
  FINDBOT_CHECK_REMINDER,
} from "@/lib/services/findbot";

const reply = (json: unknown) => ({ choices: [{ message: { content: JSON.stringify(json) } }] });

const huntSpec = {
  subject_domains: ["science_nature"], grade_band: "3-5", target_audience: "kids",
  location_type: "any", target_duration_min: 40, difficulty_progression: "ascending", num_stops: 2,
};
const task = (id: string) => ({
  id, title: id, subject_domain: "science_nature", tags: [], challenge_type: "short_text",
  difficulty_rating: 3, location_type: "any", estimated_minutes: 5,
});
const primer = (id: string) => ({
  id, title: id, subject_domain: "science_nature", tags: [], difficulty_rating: 3, location_type: "any",
});

beforeEach(() => {
  h.create.mockReset();
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("FINDBOT_MODEL", "");
  vi.stubEnv("FINDBOT_FALLBACK_MODEL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("when the AI call fails", () => {
  beforeEach(() => {
    h.create.mockRejectedValue(new Error("no api key"));
  });

  it("recommendHunt rejects instead of returning an empty 'Custom Hunt'", async () => {
    await expect(
      recommendHunt({ availableTasks: [task("t1")], availablePrimers: [], huntSpec })
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("generateClueWithHints rejects instead of 'Head to the next location!'", async () => {
    await expect(
      generateClueWithHints({ primerContent: {}, taskContent: { question: "Q" }, difficultyTier: "medium" })
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("generateModule rejects instead of 'Learn about <topic>.'", async () => {
    await expect(
      generateModule({
        subject: "science_nature", gradeBand: "3-5", challengeType: "short_text",
        difficultyTier: "medium", locationType: "any", topic: "Erosion",
      })
    ).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe("when the AI answers", () => {
  it("recommendHunt drops stops whose task was never offered, and renumbers", async () => {
    h.create.mockResolvedValue(reply({
      title: "Stream Detectives", description: "d", theme_narrative: "n",
      stops: [
        { task_id: "invented", primer_id: "p1", sort_order: 0, suggested_clue: "c0", clue_hints: [] },
        { task_id: "t2", primer_id: "invented", sort_order: 7, suggested_clue: "c1", clue_hints: ["a", "", "b"] },
        { task_id: "t1", primer_id: "p1", sort_order: 7, suggested_clue: "c2", clue_hints: [] },
      ],
    }));

    const result = await recommendHunt({
      availableTasks: [task("t1"), task("t2")], availablePrimers: [primer("p1")], huntSpec,
    });

    expect(result.title).toBe("Stream Detectives");
    expect(result.stops).toEqual([
      { task_id: "t2", primer_id: "", sort_order: 0, suggested_clue: "c1", clue_hints: ["a", "b"] },
      { task_id: "t1", primer_id: "p1", sort_order: 1, suggested_clue: "c2", clue_hints: [] },
    ]);
  });

  it("recommendHunt rejects a reply with no usable stops", async () => {
    h.create.mockResolvedValue(reply({ title: "Empty", description: "", theme_narrative: "", stops: [] }));
    await expect(
      recommendHunt({ availableTasks: [task("t1")], availablePrimers: [], huntSpec })
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("generateClueWithHints returns the model's clue, and rejects an empty one", async () => {
    h.create.mockResolvedValueOnce(reply({ clue_text: "Where water sings", clue_hints: ["h1", "h2", "h3", "h4"] }));
    await expect(
      generateClueWithHints({ primerContent: {}, taskContent: { question: "Q" }, difficultyTier: "easy" })
    ).resolves.toEqual({
      clue_text: "Where water sings",
      clue_hints: ["h1", "h2", "h3"],
      safety_reminder: FINDBOT_CHECK_REMINDER,
    });

    h.create.mockResolvedValueOnce(reply({ clue_hints: ["h1"] }));
    await expect(
      generateClueWithHints({ primerContent: {}, taskContent: { question: "Q" }, difficultyTier: "easy" })
    ).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe("OpenRouter routing", () => {
  it("asks only for zero-retention, no-training providers and names a fallback model", async () => {
    h.create.mockResolvedValue({ choices: [{ message: { content: "Look near the fountain." } }] });
    await generateHint({ taskTitle: "T", taskContent: { question: "C" }, clueText: null, locationName: null, hintLevel: 1, ageBand: "adult" });
    const body = h.create.mock.calls[0][0];
    expect(body.provider).toEqual({ data_collection: "deny", zdr: true });
    expect(body.model).toBe(DEFAULT_FINDBOT_MODEL);
    expect(body.models).toEqual([DEFAULT_FINDBOT_MODEL, DEFAULT_FINDBOT_FALLBACK_MODEL]);
  });

  it("FINDBOT_MODEL overrides the model and FINDBOT_FALLBACK_MODEL=none drops the fallback", async () => {
    vi.stubEnv("FINDBOT_MODEL", "some/other-model");
    vi.stubEnv("FINDBOT_FALLBACK_MODEL", "none");
    h.create.mockResolvedValue({ choices: [{ message: { content: "Hint" } }] });
    await generateHint({ taskTitle: "T", taskContent: { question: "C" }, clueText: null, locationName: null, hintLevel: 1, ageBand: "adult" });
    const body = h.create.mock.calls[0][0];
    expect(body.model).toBe("some/other-model");
    expect(body.models).toEqual(["some/other-model"]);
  });

  it("makes no call and reports AI unavailable when the key is missing", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    await expect(
      generateClueWithHints({ primerContent: {}, taskContent: { question: "Q" }, difficultyTier: "easy" })
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(h.create).not.toHaveBeenCalled();
  });

  it("reading check drops questions whose answer key is not one of the options", async () => {
    h.create.mockResolvedValue(reply({ questions: [
      { question: "Good?", options: ["Yes", "No", "Maybe", "Later"], correct_answer: "Yes" },
      { question: "Letter key?", options: ["Red", "Blue", "Green", "Gold"], correct_answer: "A" },
      { question: "", options: ["a", "b"], correct_answer: "a" },
    ] }));
    const qs = await generateReadingCheck({ primerContent: { text: "x" }, numQuestions: 3 });
    expect(qs).toEqual([{ question: "Good?", options: ["Yes", "No", "Maybe", "Later"], correct_answer: "Yes" }]);
  });

  it("parseModelJson reads fenced or wrapped JSON", () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('Here you go: {"a":2} Enjoy!')).toEqual({ a: 2 });
    expect(() => parseModelJson("no json here")).toThrow();
  });

  // 2026-12-01: GPT-6 Luna spent 885 of 1,071 output tokens on hidden
  // reasoning, so Build with AI ran past the route's 30 s limit and Vercel
  // returned a 504. Low effort keeps the reply fast.
  it("asks for low reasoning effort", async () => {
    h.create.mockResolvedValue({ choices: [{ message: { content: "Hint" } }] });
    await generateHint({ taskTitle: "T", taskContent: { question: "C" }, clueText: null, locationName: null, hintLevel: 1, ageBand: "adult" });
    expect(h.create.mock.calls[0][0].reasoning).toEqual({ effort: "low" });
  });

  it("gives long generators the long timeout and short ones the short timeout", async () => {
    h.create.mockResolvedValue(reply({
      title: "Stream Detectives", description: "d", theme_narrative: "n",
      stops: [{ task_id: "t1", primer_id: "p1", sort_order: 0, suggested_clue: "c", clue_hints: [] }],
    }));
    await recommendHunt({ availableTasks: [task("t1")], availablePrimers: [primer("p1")], huntSpec });
    expect(h.create.mock.calls[0][1]).toEqual({ timeout: FINDBOT_TIMEOUT_MS.long, maxRetries: FINDBOT_MAX_RETRIES });

    h.create.mockReset();
    h.create.mockRejectedValue(new Error("stop after the call"));
    await generateModule({
      subject: "science_nature", gradeBand: "3-5", challengeType: "short_text",
      difficultyTier: "medium", locationType: "any", topic: "Erosion",
    }).catch(() => undefined);
    expect(h.create.mock.calls[0][1]).toEqual({ timeout: FINDBOT_TIMEOUT_MS.long, maxRetries: FINDBOT_MAX_RETRIES });

    h.create.mockReset();
    h.create.mockResolvedValue({ choices: [{ message: { content: "Hint" } }] });
    await generateHint({ taskTitle: "T", taskContent: { question: "C" }, clueText: null, locationName: null, hintLevel: 1, ageBand: "adult" });
    expect(h.create.mock.calls[0][1]).toEqual({ timeout: FINDBOT_TIMEOUT_MS.short, maxRetries: FINDBOT_MAX_RETRIES });
  });

  it("every AI route allows more time than FindBot's timeout and retries can use", () => {
    const routes: Record<string, keyof typeof FINDBOT_TIMEOUT_MS> = {
      "recommend-hunt": "long",
      "generate-module": "long",
      content: "short",
      feedback: "short",
      "generate-clue": "short",
      hints: "short",
      "suggest-pairings": "short",
    };
    for (const [route, budget] of Object.entries(routes)) {
      const src = readFileSync(join(process.cwd(), "src/app/api/v1/ai", route, "route.ts"), "utf8");
      const match = src.match(/export const maxDuration = (\d+)/);
      expect(match, `${route} must export maxDuration`).not.toBeNull();
      const worstCaseMs = FINDBOT_TIMEOUT_MS[budget] * (FINDBOT_MAX_RETRIES + 1);
      expect(Number(match![1]) * 1000, `${route} maxDuration vs ${worstCaseMs} ms`).toBeGreaterThan(worstCaseMs);
    }
  });
});
