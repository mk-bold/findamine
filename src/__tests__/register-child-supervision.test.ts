import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { CHILD_SUPERVISION_VERSION } from "@/lib/constants/legal";
import { NON_PARTICIPANT_DEFAULTS_KEY, nonParticipantDefaults } from "@/lib/utils/non-participant-defaults";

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
  failTable: null as null | string,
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
        if (table === h.failTable) failed = true;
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
  h.failTable = null;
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

  it("refuses a chosen password under 10 characters and creates nothing", async () => {
    const res = await POST(req({ ...CHILD, supervision_agreement: true, password: "nine-char" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Password must be at least 10 characters");
    expect(h.createUser).not.toHaveBeenCalled();
    expect(h.inserts).toHaveLength(0);
  });

  it("keeps a chosen password of 10 characters, and sets a long random one when none is sent", async () => {
    expect((await POST(req({ ...CHILD, supervision_agreement: true, password: "ten-chars!" }))).status).toBe(201);
    expect(h.createUser.mock.calls[0][0]).toMatchObject({ password: "ten-chars!" });

    expect((await POST(req({ ...CHILD, supervision_agreement: true }))).status).toBe(201);
    const random = (h.createUser.mock.calls[1][0] as { password: string }).password;
    expect(random.length).toBeGreaterThanOrEqual(30);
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

describe("POST /api/v1/auth/register-child parent link and consent record", () => {
  it("writes the link with the table's relationship column", async () => {
    expect((await POST(req({ ...CHILD, supervision_agreement: true }))).status).toBe(201);
    const link = h.inserts.find((i) => i.table === "parent_child_links");
    expect(link?.row).toEqual({ parent_id: "parent-1", child_id: "child-1", relationship: "parent", verified: false });
  });

  it("marks a teacher's link as a teacher link", async () => {
    h.user = { id: "teacher-1", role: "teacher" };
    const res = await POST(req({ ...CHILD, supervision_agreement: true, school_authorized: true }));
    expect(res.status).toBe(201);
    expect(h.inserts.find((i) => i.table === "parent_child_links")?.row).toMatchObject({ relationship: "teacher" });
  });

  it.each(["parent_child_links", "consent_records"])(
    "undoes the whole account when the %s insert fails",
    async (table) => {
      h.failTable = table;
      const res = await POST(req({ ...CHILD, supervision_agreement: true }));
      expect(res.status).toBe(500);
      expect(h.deletes).toEqual(
        expect.arrayContaining(["consent_records", "parent_child_links", "legal_acceptances", "users"])
      );
      expect(h.deleteUser).toHaveBeenCalledWith("auth-child");
      expect(h.sendEmail).not.toHaveBeenCalled();
    }
  );
});

describe("POST /api/v1/auth/register-child starting privacy map", () => {
  const usersRow = () => h.inserts.find((i) => i.table === "users")?.row as Record<string, unknown>;

  it("gives a child the kids defaults, stamped, never an empty map", async () => {
    expect((await POST(req({ ...CHILD, supervision_agreement: true }))).status).toBe(201);
    const row = usersRow();
    expect(row.profile_visibility).toEqual(nonParticipantDefaults("intermediate"));
    expect(Object.values(row.profile_visibility as object)).not.toContain("everyone");
    expect(typeof (row.metadata as Record<string, unknown>)[NON_PARTICIPANT_DEFAULTS_KEY]).toBe("string");
  });

  it("gives a teen the teen defaults", async () => {
    expect((await POST(req({ ...TEEN, supervision_agreement: true }))).status).toBe(201);
    expect(usersRow().profile_visibility).toEqual(nonParticipantDefaults("teen"));
  });
});
