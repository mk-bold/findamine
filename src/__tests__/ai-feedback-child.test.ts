import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * A child's answer never goes to the AI model. The feedback route answers
 * children from a fixed template and logs it as "template". All data invented.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  generateFeedback: vi.fn(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));

vi.mock("@/lib/utils/api-auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/utils/rate-limit")>()),
  aiLimiter: { check: async () => {} },
}));
vi.mock("@/lib/services/findbot", () => ({
  generateFeedback: h.generateFeedback,
  findbotModel: () => "test/model",
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.insert = vi.fn(async (row: Record<string, unknown>) => {
        h.inserts.push({ table, row });
        return { error: null };
      });
      for (const m of ["select", "eq"]) q[m] = vi.fn(() => q);
      q.maybeSingle = vi.fn(async () => ({ data: { effective_band: "upper_elem" }, error: null }));
      return q;
    },
  }),
}));

import { POST } from "@/app/api/v1/ai/feedback/route";

function req(body: Record<string, unknown>) {
  return new NextRequest("https://findamine.test/api/v1/ai/feedback", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

const BODY = { is_correct: false, answer: "my own words about the fountain", task_title: "Fountain" };

beforeEach(() => {
  h.inserts = [];
  h.generateFeedback.mockReset().mockResolvedValue({ main: "AI says hi", explanation: "x", nextSteps: "y" });
});

describe("POST /api/v1/ai/feedback for child accounts", () => {
  it("never calls the AI model and returns template feedback", async () => {
    h.user = { id: "kid-1", role: "child" };
    const res = await POST(req(BODY));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.source).toBe("template");
    expect(json.feedback.main).toBe("Good effort! Keep trying.");
    expect(h.generateFeedback).not.toHaveBeenCalled();
    const log = h.inserts.find((i) => i.table === "feedback_log");
    expect(log?.row).toMatchObject({ generated_by: "template", ai_model: null });
    expect(JSON.stringify(h.inserts)).not.toContain("my own words");
  });

  it("still uses the AI model for older players", async () => {
    h.user = { id: "teen-1", role: "student" };
    const res = await POST(req(BODY));
    expect((await res.json()).source).toBe("ai");
    expect(h.generateFeedback).toHaveBeenCalledTimes(1);
  });
});
