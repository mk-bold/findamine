/**
 * PUT /api/v1/admin/users/[id]: moving an account to a minor role (teen or
 * child) drops any stored full name (metadata.real_name), since minors are never
 * asked for or shown one. Other metadata keys survive; adult role changes and
 * status-only changes leave metadata alone.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type SupabaseDouble } from "@/__tests__/support/supabase-double";

const h = vi.hoisted(() => ({ user: { id: "admin1", auth_id: "a1", role: "admin" } }));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));

import { PUT } from "@/app/api/v1/admin/users/[id]/route";

const META = { real_name: "Tia Moss", privacy_treatment: "simple", onboarding_step: 2 };

function seed(metadata: Record<string, unknown> = META): SupabaseDouble {
  return installDouble({
    users: [{ id: "u1", display_name: "Tia", email: "t@example.com", role: "adult", status: "active", deleted_at: null, metadata }],
  });
}

const put = (body: unknown) =>
  PUT(
    new NextRequest("http://localhost:3000/api/v1/admin/users/u1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "u1" }) }
  );

const stored = (db: SupabaseDouble) => db.table("users")[0];

beforeEach(() => {
  h.user = { id: "admin1", auth_id: "a1", role: "admin" };
});

describe("PUT /api/v1/admin/users/[id] real name on a minor role", () => {
  it.each(["teen", "child"])("clears metadata.real_name when the role becomes %s, keeping other keys", async (role) => {
    const db = seed();
    const res = await put({ role });
    expect(res.status).toBe(200);
    expect(stored(db).role).toBe(role);
    expect(stored(db).metadata).toEqual({ privacy_treatment: "simple", onboarding_step: 2 });
  });

  it("clears it when role and status change together", async () => {
    const db = seed();
    expect((await put({ role: "teen", status: "inactive" })).status).toBe(200);
    expect(stored(db).status).toBe("inactive");
    expect(stored(db).metadata).not.toHaveProperty("real_name");
  });

  it("leaves metadata untouched when a minor has no stored name", async () => {
    const db = seed({ privacy_treatment: "simple" });
    expect((await put({ role: "teen" })).status).toBe(200);
    expect(stored(db).metadata).toEqual({ privacy_treatment: "simple" });
  });

  it.each(["adult", "teacher", "parent"])("keeps the full name when the role becomes %s", async (role) => {
    const db = seed();
    expect((await put({ role })).status).toBe(200);
    expect(stored(db).metadata).toEqual(META);
  });

  it("keeps the full name on a status-only change", async () => {
    const db = seed();
    expect((await put({ status: "suspended" })).status).toBe(200);
    expect(stored(db).metadata).toEqual(META);
  });

  it("is admin-only: a researcher cannot change the role or touch metadata", async () => {
    h.user = { id: "r1", auth_id: "a2", role: "researcher" };
    const db = seed();
    expect((await put({ role: "teen" })).status).toBe(403);
    expect(stored(db).metadata).toEqual(META);
    expect(stored(db).role).toBe("adult");
  });
});
