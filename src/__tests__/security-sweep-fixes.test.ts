import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble } from "@/__tests__/support/supabase-double";

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});

vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));

vi.mock("@/lib/utils/rate-limit", () => ({
  generalLimiter: { check: async () => {} },
}));

vi.mock("@/lib/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { GET as getAnalytics } from "@/app/api/v1/hunts/[id]/analytics/route";
import { POST as postAccommodation, DELETE as deleteAccommodation } from "@/app/api/v1/accommodations/route";
import { POST as postGdpr } from "@/app/api/v1/gdpr/route";
import { GET as getCurriculum } from "@/app/api/v1/curriculum/route";

const HUNT_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  h.user = null;
});

describe("security sweep fixes", () => {
  it("blocks non-owners from draft or unapproved hunt analytics", async () => {
    installDouble({
      hunts: [
        {
          id: HUNT_ID,
          title: "Secret Draft",
          created_by: "teacher-1",
          status: "draft",
          review_status: "not_submitted",
          deleted_at: null,
          metadata: {},
        },
      ],
      play_sessions: [
        { id: "s1", hunt_id: HUNT_ID, total_score: 100, status: "completed" },
      ],
    });

    const req = new NextRequest(`http://localhost:3000/api/v1/hunts/${HUNT_ID}/analytics`);
    const res = await getAnalytics(req, { params: Promise.resolve({ id: HUNT_ID }) });
    expect(res.status).toBe(404);
  });

  it("rejects parent accommodation POST/DELETE for a child that is not theirs", async () => {
    h.user = { id: "parent-1", role: "parent" };
    installDouble({
      users: [{ id: "other-child", parent_id: "parent-2" }],
      accommodations: [{ id: "acc-1", user_id: "other-child", created_by: "teacher-1", active: true }],
    });

    const postReq = new NextRequest("http://localhost:3000/api/v1/accommodations", {
      method: "POST",
      body: JSON.stringify({ user_id: "other-child", accommodation_type: "extra_time" }),
      headers: { "Content-Type": "application/json" },
    });
    const postRes = await postAccommodation(postReq);
    expect(postRes.status).toBe(403);

    const delReq = new NextRequest("http://localhost:3000/api/v1/accommodations?id=acc-1", {
      method: "DELETE",
    });
    const delRes = await deleteAccommodation(delReq);
    expect(delRes.status).toBe(403);
  });

  it("enforces trusted origin on /api/v1/gdpr POST", async () => {
    h.user = { id: "u1", role: "adult" };
    installDouble({});

    const req = new NextRequest("http://localhost:3000/api/v1/gdpr", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "https://evil.example",
      },
      body: JSON.stringify({ type: "export" }),
    });
    const res = await postGdpr(req);
    expect(res.status).toBe(403);
  });

  it("sanitizes PostgREST filter metacharacters in /api/v1/curriculum ?q=", async () => {
    const double = installDouble({
      tasks: [
        { id: "t1", title: "Fraction Trail", description: "Math", is_library: true, deleted_at: null },
      ],
    });
    // Capture the exact `.or(...)` filter string before supabase-double parses it (`ilike` in `.or` isn't implemented in supabase-double).
    const orCalls: string[] = [];
    const origFrom = double.client.from.bind(double.client);
    double.client.from = ((table: string) => {
      const q = origFrom(table);
      q.or = ((expr: string) => {
        orCalls.push(expr);
        return q;
      }) as typeof q.or;
      return q;
    }) as typeof double.client.from;

    const req = new NextRequest(
      `http://localhost:3000/api/v1/curriculum?q=${encodeURIComponent("math,id.eq.1)")}`
    );
    const res = await getCurriculum(req);
    expect(res.status).toBe(200);
    expect(orCalls).toHaveLength(1);
    expect(orCalls[0]).not.toMatch(/[^\\],id\.eq\.1/);
  });
});
