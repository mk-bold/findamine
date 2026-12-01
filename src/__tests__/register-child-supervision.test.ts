import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { CHILD_SUPERVISION_VERSION } from "@/lib/constants/legal";

/**
 * Decision D16: creating a child or teen account requires the adult's
 * supervision agreement, recorded as child_supervision for the adult with the
 * new account as its subject.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  inserts: [] as Array<{ table: string; row: unknown }>,
  deletes: [] as string[],
  failAcceptances: false,
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/utils/api-auth", async (orig) => {
  const real = await orig<typeof import("@/lib/utils/api-auth")>();
  return { ...real, getAuthUser: async () => h.user };
});
vi.mock("@/lib/services/email", () => ({ sendConsentVerificationEmail: h.sendEmail }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({
    auth: { admin: { createUser: h.createUser, deleteUser: h.deleteUser } },
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let failed = false;
      q.insert = vi.fn((row: unknown) => {
        h.inserts.push({ table, row });
        if (table === "legal_acceptances" && h.failAcceptances) failed = true;
        return q;
      });
      q.delete = vi.fn(() => {
        h.deletes.push(table);
        return q;
      });
      for (const m of ["select", "eq"]) q[m] = vi.fn(() => q);
      q.single = vi.fn(async () =>
        table === "users" && h.inserts.some((i) => i.table === "users")
          ? { data: { id: "child-1", display_name: "Test Kid", role: "child" }, error: null }
          : { data: { email: "adult@example.test", display_name: "Adult" }, error: null }
      );
      q.then = (resolve: (r: unknown) => unknown) =>
        Promise.resolve(failed ? { data: null, error: { message: "insert refused" } } : { data: null, error: null }).then(resolve);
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

const CHILD = { display_name: "Test Kid", date_of_birth: "2018-05-01" };
const TEEN = { display_name: "Test Teen", date_of_birth: "2011-05-01" };

beforeEach(() => {
  h.user = { id: "parent-1", role: "parent" };
  h.inserts = [];
  h.deletes = [];
  h.failAcceptances = false;
  h.createUser.mockReset().mockResolvedValue({ data: { user: { id: "auth-child" } }, error: null });
  h.deleteUser.mockReset().mockResolvedValue({ error: null });
  h.sendEmail.mockReset().mockResolvedValue({ ok: true });
});

describe("POST /api/v1/auth/register-child supervision agreement", () => {
  it("refuses without supervision_agreement === true and creates nothing", async () => {
    for (const supervision_agreement of [undefined, false, "true"]) {
      const res = await POST(req({ ...CHILD, supervision_agreement }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("supervise");
    }
    expect(h.createUser).not.toHaveBeenCalled();
    expect(h.inserts).toHaveLength(0);
  });

  it("records the adult's agreement with the child account as its subject", async () => {
    const res = await POST(req({ ...CHILD, supervision_agreement: true }));
    expect(res.status).toBe(201);
    const record = h.inserts.find((i) => i.table === "legal_acceptances");
    expect(record?.row).toEqual([
      expect.objectContaining({
        user_id: "parent-1",
        subject_user_id: "child-1",
        document: "child_supervision",
        version: CHILD_SUPERVISION_VERSION,
        method: "register_child",
        metadata: { adult_role: "parent", child_role: "child" },
      }),
    ]);
  });

  it("requires it for teen accounts made by an adult too", async () => {
    expect((await POST(req(TEEN))).status).toBe(400);
    const res = await POST(req({ ...TEEN, supervision_agreement: true }));
    expect(res.status).toBe(201);
    expect(h.inserts.some((i) => i.table === "legal_acceptances")).toBe(true);
  });

  it("undoes the account when the agreement cannot be recorded", async () => {
    h.failAcceptances = true;
    const res = await POST(req({ ...CHILD, supervision_agreement: true }));
    expect(res.status).toBe(500);
    expect(h.deletes).toContain("users");
    expect(h.deleteUser).toHaveBeenCalledWith("auth-child");
    // Nothing else was written for the account, and no consent email went out.
    expect(h.inserts.some((i) => i.table === "consent_records" || i.table === "parent_child_links")).toBe(false);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });
});
