import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * PUT /api/v1/auth/profile and the full name (stored as metadata.real_name):
 * adults can add or clear it (accounts made before sign-up asked for one add
 * it here); a child or teen can never set one, only clear a stored one.
 */

type Result = { data: unknown; error: unknown };

function query(result: Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "update", "eq", "or"]) q[m] = vi.fn(() => q);
  q.single = vi.fn(async () => result);
  q.maybeSingle = vi.fn(async () => result);
  return q;
}

const h = vi.hoisted(() => ({
  user: { id: "u1", role: "adult" } as { id: string; role: string },
  updates: [] as Record<string, unknown>[],
  existingMeta: {} as Record<string, unknown>,
}));

vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
  requireRole: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({
    from: vi.fn(() => {
      const q = query({ data: { profile_visibility: {}, profile_visibility_overrides: {}, metadata: h.existingMeta }, error: null });
      q.update = vi.fn((u: Record<string, unknown>) => {
        h.updates.push(u);
        q.single = vi.fn(async () => ({ data: { id: "u1", metadata: u.metadata }, error: null }));
        return q;
      });
      return q;
    }),
  }),
}));
vi.mock("@/lib/services/participant-conditions", () => ({ getParticipationStatus: async () => "non_participant" }));
vi.mock("@/lib/services/privacy-snapshots", () => ({ recordPrivacyIndexSnapshot: async () => {} }));
vi.mock("@/lib/services/class-norms", () => ({ ownsNormExposure: async () => false }));

import { PUT } from "@/app/api/v1/auth/profile/route";

function put(body: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/auth/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  h.user = { id: "u1", role: "adult" };
  h.updates = [];
  h.existingMeta = { privacy_treatment: "simple" };
});

describe("PUT /api/v1/auth/profile full name", () => {
  it("lets an existing adult account add a full name, trimmed, keeping other metadata", async () => {
    const res = await PUT(put({ real_name: "  Ana   Lima " }));
    expect(res.status).toBe(200);
    expect(h.updates[0].metadata).toEqual({ privacy_treatment: "simple", real_name: "Ana Lima" });
  });

  it("lets an adult clear it", async () => {
    h.existingMeta = { real_name: "Ana Lima" };
    const res = await PUT(put({ real_name: "" }));
    expect(res.status).toBe(200);
    expect((h.updates[0].metadata as Record<string, unknown>).real_name).toBeNull();
  });

  it("treats a name made only of zero-width characters as clearing it", async () => {
    h.existingMeta = { real_name: "Ana Lima" };
    const res = await PUT(put({ real_name: "​‌‍⁠﻿" }));
    expect(res.status).toBe(200);
    expect((h.updates[0].metadata as Record<string, unknown>).real_name).toBeNull();
  });

  it("strips zero-width characters from a name it stores", async () => {
    const res = await PUT(put({ real_name: "​Ana⁠ Lima﻿" }));
    expect(res.status).toBe(200);
    expect((h.updates[0].metadata as Record<string, unknown>).real_name).toBe("Ana Lima");
  });

  it("lets a teen send a zero-width-only name, since it only clears", async () => {
    h.user = { id: "u1", role: "teen" };
    h.existingMeta = { real_name: "Tia Moss" };
    const res = await PUT(put({ real_name: "​⁠" }));
    expect(res.status).toBe(200);
    expect((h.updates[0].metadata as Record<string, unknown>).real_name).toBeNull();
  });

  it("refuses a name over 120 characters", async () => {
    const res = await PUT(put({ real_name: "x".repeat(121) }));
    expect(res.status).toBe(400);
    expect(h.updates).toHaveLength(0);
  });

  it.each(["teen", "child"])("never stores a full name for a %s, but lets one be cleared", async (role) => {
    h.user = { id: "u1", role };
    const refused = await PUT(put({ real_name: "Tia Moss" }));
    expect(refused.status).toBe(400);
    expect(h.updates).toHaveLength(0);

    h.existingMeta = { real_name: "Tia Moss" };
    const cleared = await PUT(put({ real_name: "" }));
    expect(cleared.status).toBe(200);
    expect((h.updates[0].metadata as Record<string, unknown>).real_name).toBeNull();
  });

  it("ignores a real_name smuggled in through the metadata payload", async () => {
    h.user = { id: "u1", role: "teen" };
    const res = await PUT(put({ metadata: { real_name: "Tia Moss", onboarding_step: 2 } }));
    expect(res.status).toBe(200);
    expect(h.updates[0].metadata).toEqual({ privacy_treatment: "simple", onboarding_step: 2 });
  });
});
