import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row } from "@/__tests__/support/supabase-double";
import { CREATOR_AGREEMENT_VERSION } from "@/lib/constants/legal";

/**
 * Plan 7.1: POST /api/v1/hunts and POST /api/v1/hunts/[id]/clone refuse to
 * make a hunt until the creator agreement is on record at the current
 * version. Admins and researchers are exempt.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
}));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});
vi.mock("@/lib/hunts/builder-access", async () =>
  (await import("@/__tests__/support/builder-access")).creatorsHaveAccess()
);
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({ generalLimiter: { check: async () => {} } }));
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { POST as createHunt } from "@/app/api/v1/hunts/route";
import { POST as cloneHunt } from "@/app/api/v1/hunts/[id]/clone/route";

const create = () =>
  createHunt(
    new NextRequest("http://localhost:3000/api/v1/hunts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Campus loop" }),
    })
  );

const agreement = (userId: string, version: string): Row => ({
  user_id: userId,
  document: "creator_agreement",
  version,
  method: "creator_first_hunt",
  accepted_at: "2026-12-01T10:00:00Z",
});

beforeEach(() => {
  h.user = { id: "t1", role: "teacher" };
});

describe("POST /api/v1/hunts and the creator agreement", () => {
  it("refuses a creator with no agreement, with a machine-readable code, and creates nothing", async () => {
    for (const role of ["teacher", "hunt_creator"]) {
      h.user = { id: "t1", role };
      const db = installDouble({ hunts: [] });
      const res = await create();
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toMatchObject({ code: "needs_creator_agreement", version: CREATOR_AGREEMENT_VERSION });
      expect(typeof body.error).toBe("string");
      expect(db.table("hunts")).toHaveLength(0);
    }
  });

  it("refuses an agreement at an older version", async () => {
    const db = installDouble({ hunts: [], legal_acceptances: [agreement("t1", "2026-01-01")] });
    expect((await create()).status).toBe(409);
    expect(db.table("hunts")).toHaveLength(0);
  });

  it("does not count another person's agreement or a different document", async () => {
    installDouble({
      hunts: [],
      legal_acceptances: [
        agreement("someone-else", CREATOR_AGREEMENT_VERSION),
        { ...agreement("t1", CREATOR_AGREEMENT_VERSION), document: "terms" },
      ],
    });
    expect((await create()).status).toBe(409);
  });

  it("creates the hunt once the agreement is on record", async () => {
    const db = installDouble({ hunts: [], legal_acceptances: [agreement("t1", CREATOR_AGREEMENT_VERSION)] });
    const res = await create();
    expect(res.status).toBe(201);
    expect(db.table("hunts")).toHaveLength(1);
  });

  it("lets admins and researchers create without one", async () => {
    for (const role of ["admin", "researcher"]) {
      h.user = { id: "staff", role };
      const db = installDouble({ hunts: [] });
      expect((await create()).status).toBe(201);
      expect(db.table("hunts")).toHaveLength(1);
      expect(db.log.some((entry) => entry.table === "legal_acceptances")).toBe(false);
    }
  });

  it("still refuses players before any agreement check", async () => {
    h.user = { id: "p1", role: "adult" };
    installDouble({ hunts: [] });
    expect((await create()).status).toBe(403);
  });
});

describe("POST /api/v1/hunts/[id]/clone and the creator agreement", () => {
  const clone = () =>
    cloneHunt(new NextRequest("http://localhost:3000/api/v1/hunts/h1/clone", { method: "POST" }), {
      params: Promise.resolve({ id: "h1" }),
    });

  it("refuses a copy before the agreement is on record, and copies nothing", async () => {
    const db = installDouble({ hunts: [{ id: "h1", title: "Source", created_by: "t1", deleted_at: null }] });
    const res = await clone();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("needs_creator_agreement");
    expect(db.table("hunts")).toHaveLength(1);
  });

  it("checks the agreement before it reads the source hunt", async () => {
    const db = installDouble({ hunts: [] });
    expect((await clone()).status).toBe(409);
    expect(db.log.some((entry) => entry.table === "hunts")).toBe(false);
  });
});
