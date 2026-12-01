import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * FindBot safety rules (safety plan phase 1b): every prompt that writes clues,
 * hints, challenges or hunts carries the rules, and what FindBot hands the
 * creator says it has not seen the place. No AI API is called: the SDK is
 * mocked.
 */

const h = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: h.create } };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: async () => ({}) }));

import {
  FINDBOT_CHECK_REMINDER,
  FINDBOT_SAFETY_RULES,
  generateClueWithHints,
  generateContent,
  generateHint,
  generateModule,
  recommendHunt,
} from "@/lib/services/findbot";

const reply = (json: unknown) => ({ choices: [{ message: { content: JSON.stringify(json) } }] });

/** The user prompt of the most recent model call. */
const lastPrompt = (): string => {
  const messages = h.create.mock.calls.at(-1)![0].messages as { role: string; content: string }[];
  return messages.find((m) => m.role === "user")!.content;
};

beforeEach(() => {
  h.create.mockReset();
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("FINDBOT_SAFETY_RULES", () => {
  it("names every risk the plan rules out", () => {
    for (const word of [
      "climb", "water", "roads", "rail lines", "rooftops", "private property",
      "school", "daycare", "night", "animals", "eat or drink", "photograph", "strangers", "illegal",
    ]) {
      expect(FINDBOT_SAFETY_RULES).toContain(word);
    }
  });

  it("tells the creator FindBot has not seen the place and to check every stop", () => {
    expect(FINDBOT_CHECK_REMINDER).toMatch(/has not seen this place/);
    expect(FINDBOT_CHECK_REMINDER).toMatch(/Check every stop yourself/);
  });
});

describe("prompts carry the rules", () => {
  it("clue with hints, and the reminder comes back with the clue", async () => {
    h.create.mockResolvedValue(reply({ clue_text: "Where water sings", clue_hints: ["a"] }));
    const result = await generateClueWithHints({ primerContent: {}, taskContent: { question: "Q" }, difficultyTier: "easy" });
    expect(lastPrompt()).toContain(FINDBOT_SAFETY_RULES);
    expect(result.safety_reminder).toBe(FINDBOT_CHECK_REMINDER);
  });

  it("clue and challenge content, but not a primer", async () => {
    h.create.mockResolvedValue({ choices: [{ message: { content: "text" } }] });
    await generateContent({ contentType: "clue", ageBand: "adult" });
    expect(lastPrompt()).toContain(FINDBOT_SAFETY_RULES);
    await generateContent({ contentType: "task", ageBand: "adult" });
    expect(lastPrompt()).toContain(FINDBOT_SAFETY_RULES);
    await generateContent({ contentType: "primer", ageBand: "adult" });
    expect(lastPrompt()).not.toContain(FINDBOT_SAFETY_RULES);
  });

  it("player hints", async () => {
    h.create.mockResolvedValue({ choices: [{ message: { content: "Look up." } }] });
    await generateHint({ taskTitle: "T", taskContent: {}, clueText: null, locationName: null, hintLevel: 1, ageBand: "adult" });
    expect(lastPrompt()).toContain(FINDBOT_SAFETY_RULES);
  });

  it("a module, with the reminder", async () => {
    h.create.mockResolvedValue(reply({
      primer: { title: "Erosion", content: { text: "x" }, learning_objectives: [] },
      task: { title: "Look", content: { question: "What wore this rock?" }, learning_objectives: [] },
    }));
    const result = await generateModule({
      subject: "science_nature", gradeBand: "3-5", challengeType: "short_text",
      difficultyTier: "medium", locationType: "any", topic: "Erosion",
    });
    expect(lastPrompt()).toContain(FINDBOT_SAFETY_RULES);
    expect(result.safety_reminder).toBe(FINDBOT_CHECK_REMINDER);
  });

  it("a whole hunt, with the reminder", async () => {
    h.create.mockResolvedValue(reply({
      title: "Stream Detectives", description: "d", theme_narrative: "n",
      stops: [{ task_id: "t1", primer_id: "", sort_order: 0, suggested_clue: "c", clue_hints: [] }],
    }));
    const result = await recommendHunt({
      availableTasks: [{
        id: "t1", title: "t1", subject_domain: "science_nature", tags: [], challenge_type: "short_text",
        difficulty_rating: 3, location_type: "any", estimated_minutes: 5,
      }],
      availablePrimers: [],
      huntSpec: {
        subject_domains: ["science_nature"], grade_band: "3-5", target_audience: "kids",
        location_type: "any", target_duration_min: 40, difficulty_progression: "ascending", num_stops: 1,
      },
    });
    expect(lastPrompt()).toContain(FINDBOT_SAFETY_RULES);
    expect(result.safety_reminder).toBe(FINDBOT_CHECK_REMINDER);
  });
});
