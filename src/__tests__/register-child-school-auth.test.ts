import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  createUser: vi.fn(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/utils/api-auth", async (orig) => {
  const real = await orig<typeof import("@/lib/utils/api-auth")>();
  return { ...real, getAuthUser: async () => h.user };
});
vi.mock("@/lib/services/email", () => ({ sendConsentVerificationEmail: h.sendEmail }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({
    auth: { admin: { createUser: h.createUser, deleteUser: vi.fn() } },
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.insert = vi.fn((row: Record<string, unknown>) => {
        h.inserts.push({ table, row });
        return q;
      });
      for (const m of ["select", "eq"]) q[m] = vi.fn(() => q);
      q.single = vi.fn(async () =>
        table === "users" && h.inserts.some((i) => i.table === "users")
          ? { data: { id: "child-1", display_name: "Test Kid", role: "child" }, error: null }
          : { data: { email: "creator@example.test", display_name: "Creator" }, error: null }
      );
      q.then = (resolve: (r: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve);
      return q;
    },
  }),
}));

import { POST } from "@/app/api/v1/auth/register-child/route";

function req(body: Record<string, unknown>) {
  return new NextRequest("https://findamine.test/api/v1/auth/register-child", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

const UNDER_13 = { display_name: "Test Kid", date_of_birth: "2018-05-01", supervision_agreement: true };

beforeEach(() => {
  h.inserts = [];
  h.createUser.mockReset().mockResolvedValue({ data: { user: { id: "auth-1" } }, error: null });
  h.sendEmail.mockReset().mockResolvedValue({ ok: true });
});

describe("POST /api/v1/auth/register-child school authorization", () => {
  it("refuses a teacher without the school attestation and creates nothing", async () => {
    h.user = { id: "teacher-1", role: "teacher" };
    const res = await POST(req(UNDER_13));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("my school has authorized it");
    expect(h.createUser).not.toHaveBeenCalled();
    expect(h.inserts).toHaveLength(0);
  });

  it("accepts a teacher with school_authorized true and records the attestation", async () => {
    h.user = { id: "teacher-1", role: "teacher" };
    const res = await POST(req({ ...UNDER_13, school_authorized: true }));
    expect(res.status).toBe(201);
    const consent = h.inserts.find((i) => i.table === "consent_records");
    expect(consent?.row.metadata).toMatchObject({ school_authorized: true, parent_role: "teacher" });
  });

  it("leaves parent-created accounts unchanged", async () => {
    h.user = { id: "parent-1", role: "parent" };
    const res = await POST(req(UNDER_13));
    expect(res.status).toBe(201);
    const consent = h.inserts.find((i) => i.table === "consent_records");
    expect(consent?.row.metadata).not.toHaveProperty("school_authorized");
  });
});
