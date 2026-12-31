import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  DEFAULT_LEARNING_RULES,
  assertLearningRuleActionAllowed,
  learningRulesEnabled,
  parseLearningRules,
  readLearningRules,
} from "@/lib/hunts/learning-rules";

const { getAuthUser, huntRow, updateHunt } = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  huntRow: vi.fn(),
  updateHunt: vi.fn(),
}));

vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: vi.fn() }));
vi.mock("@/lib/hunts/builder-access", async () =>
  (await import("@/__tests__/support/builder-access")).creatorsHaveAccess()
);
vi.mock("@/lib/utils/api-auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/utils/api-auth")>("@/lib/utils/api-auth");
  return { ...actual, getAuthUser };
});
vi.mock("@/lib/hunts/review", () => ({ canAccessHunt: vi.fn(async () => true) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ is: () => ({ maybeSingle: huntRow }) }) }),
      update: (payload: unknown) => ({ eq: () => updateHunt(payload) }),
    }),
  })),
}));

import { GET, PUT } from "@/app/api/v1/hunts/[id]/learning-rules/route";

describe("learning-rules pure logic", () => {
  it("falls back to safe defaults when metadata is absent", () => {
    expect(readLearningRules(null)).toEqual(DEFAULT_LEARNING_RULES);
  });

  it("rejects invalid rules strictly without silent coercion", () => {
    expect(parseLearningRules({ reflection_mode: "bogus", ai_assistance: "off", require_own_words_first: true }).ok).toBe(false);
    expect(parseLearningRules({ reflection_mode: "required", ai_assistance: "magic", require_own_words_first: true }).ok).toBe(false);
    expect(parseLearningRules({ reflection_mode: "required", ai_assistance: "off", require_own_words_first: "yes" }).ok).toBe(false);
  });

  it("enforces organizer rules against bypass attempts", () => {
    expect(
      assertLearningRuleActionAllowed(
        { reflection_mode: "required", ai_assistance: "off", require_own_words_first: true },
        { kind: "clarifying_question", hasPlayerDraft: true }
      )
    ).toMatchObject({ allowed: false, status: 403 });

    expect(
      assertLearningRuleActionAllowed(
        { reflection_mode: "optional", ai_assistance: "clarifying_only", require_own_words_first: true },
        { kind: "suggestion", hasPlayerDraft: true }
      )
    ).toMatchObject({ allowed: false, status: 403 });

    expect(
      assertLearningRuleActionAllowed(
        { reflection_mode: "optional", ai_assistance: "suggestions", require_own_words_first: true },
        { kind: "clarifying_question", hasPlayerDraft: false }
      )
    ).toMatchObject({ allowed: false, status: 400 });

    expect(
      assertLearningRuleActionAllowed(
        { reflection_mode: "optional", ai_assistance: "suggestions", require_own_words_first: true },
        { kind: "suggestion", hasPlayerDraft: true }
      )
    ).toEqual({ allowed: true });
  });

  it("is off unless FINDAMINE_LEARNING_RULES_ENABLED=1", () => {
    const prev = process.env.FINDAMINE_LEARNING_RULES_ENABLED;
    delete process.env.FINDAMINE_LEARNING_RULES_ENABLED;
    expect(learningRulesEnabled()).toBe(false);
    process.env.FINDAMINE_LEARNING_RULES_ENABLED = "1";
    expect(learningRulesEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_LEARNING_RULES_ENABLED;
    else process.env.FINDAMINE_LEARNING_RULES_ENABLED = prev;
  });
});

describe("GET/PUT /api/v1/hunts/[id]/learning-rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("FINDAMINE_LEARNING_RULES_ENABLED", "1");
  });

  it("returns enabled: false on GET and 404 on PUT when off", async () => {
    vi.stubEnv("FINDAMINE_LEARNING_RULES_ENABLED", "");
    const getRes = await GET(new NextRequest("https://findamine.app/api/v1/hunts/h1/learning-rules"), {
      params: Promise.resolve({ id: "h1" }),
    });
    expect(await getRes.json()).toEqual({ enabled: false });

    const putRes = await PUT(
      new NextRequest("https://findamine.app/api/v1/hunts/h1/learning-rules", {
        method: "PUT",
        body: JSON.stringify(DEFAULT_LEARNING_RULES),
      }),
      { params: Promise.resolve({ id: "h1" }) }
    );
    expect(putRes.status).toBe(404);
  });

  it("blocks non-owners from modifying hunt learning rules", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "p1", role: "teacher" });
    huntRow.mockResolvedValueOnce({ data: { id: "h1", created_by: "teacher1", metadata: {} }, error: null });

    const res = await PUT(
      new NextRequest("https://findamine.app/api/v1/hunts/h1/learning-rules", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reflection_mode: "none", ai_assistance: "off", require_own_words_first: false }),
      }),
      { params: Promise.resolve({ id: "h1" }) }
    );
    expect(res.status).toBe(403);
    expect(updateHunt).not.toHaveBeenCalled();
  });

  it("lets the hunt organizer save valid rules", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "teacher1", role: "teacher" });
    huntRow.mockResolvedValueOnce({ data: { id: "h1", created_by: "teacher1", metadata: { shuffle_stops: true } }, error: null });
    updateHunt.mockResolvedValueOnce({ error: null });

    const nextRules = { reflection_mode: "required", ai_assistance: "clarifying_only", require_own_words_first: true };
    const res = await PUT(
      new NextRequest("https://findamine.app/api/v1/hunts/h1/learning-rules", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(nextRules),
      }),
      { params: Promise.resolve({ id: "h1" }) }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rules: nextRules });
    expect(updateHunt).toHaveBeenCalledWith({
      metadata: { shuffle_stops: true, learning_rules: nextRules },
    });
  });
});
