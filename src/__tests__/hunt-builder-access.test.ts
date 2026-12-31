import { describe, it, expect, vi, beforeEach } from "vitest";
import { installDouble } from "@/__tests__/support/supabase-double";

/** Who may build hunts (migration 104): the rule, and the live lookup behind it. */

const h = vi.hoisted(() => ({ failure: null as null | "error" | "throw", logError: vi.fn() }));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => {
      if (h.failure === "throw") throw new Error("no connection");
      if (h.failure === "error") {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { message: "relation does not exist" } }) };
        return { from: () => q };
      }
      return m.current().client;
    },
  };
});
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: h.logError } }));

import { getHuntBuilderAccess, requireHuntBuilder } from "@/lib/hunts/builder-access";
import { decideBuilderAccess, homeInvitePrompt, mayHoldBuilderAccess, showsMyHunts } from "@/lib/hunts/builder-rules";

const STAFF = ["admin", "researcher"];
const GRANTABLE = ["adult", "parent", "teacher", "hunt_creator"];
const NEVER = ["teen", "child", "", "ADMIN", "game_master", null, undefined];
const ACTIVE = { revoked_at: null };
const REVOKED = { revoked_at: "2026-12-30T00:00:00Z" };

const user = (role: string) => ({ id: "u1", role });
const status = (promise: Promise<unknown>) => promise.then(() => 200, (e: { statusCode?: number }) => e.statusCode);

beforeEach(() => {
  h.failure = null;
  h.logError.mockClear();
  installDouble();
});

describe("decideBuilderAccess", () => {
  it("always lets admins and researchers build, whatever the grant says", () => {
    for (const role of STAFF) {
      for (const grant of [null, ACTIVE, REVOKED]) {
        expect(decideBuilderAccess(role, grant)).toEqual({ canBuild: true, reason: "staff" });
      }
    }
  });

  it("needs an active grant for adults, parents, teachers and hunt creators", () => {
    for (const role of GRANTABLE) {
      expect(decideBuilderAccess(role, null)).toEqual({ canBuild: false, reason: "no_grant" });
      expect(decideBuilderAccess(role, ACTIVE)).toEqual({ canBuild: true, reason: "granted" });
      expect(decideBuilderAccess(role, REVOKED)).toEqual({ canBuild: false, reason: "revoked" });
    }
  });

  it("never lets a teen, a child or an unknown role build, even with a grant", () => {
    for (const role of NEVER) {
      for (const grant of [null, ACTIVE, REVOKED]) {
        expect(decideBuilderAccess(role, grant)).toEqual({ canBuild: false, reason: "ineligible" });
      }
      expect(mayHoldBuilderAccess(role)).toBe(false);
    }
  });

  it("keeps My Hunts for people who can build or could before", () => {
    expect(showsMyHunts({ canBuild: true, reason: "granted" })).toBe(true);
    expect(showsMyHunts({ canBuild: true, reason: "staff" })).toBe(true);
    expect(showsMyHunts({ canBuild: false, reason: "revoked" })).toBe(true);
    expect(showsMyHunts({ canBuild: false, reason: "unavailable" })).toBe(true);
    expect(showsMyHunts({ canBuild: false, reason: "no_grant" })).toBe(false);
    expect(showsMyHunts({ canBuild: false, reason: "ineligible" })).toBe(false);
  });

  it("prompts for an invite on Home: a card for teachers and creators, a link for adults and parents", () => {
    for (const role of ["teacher", "hunt_creator"]) expect(homeInvitePrompt(role, decideBuilderAccess(role, null))).toBe("card");
    for (const role of ["adult", "parent"]) expect(homeInvitePrompt(role, decideBuilderAccess(role, null))).toBe("link");
  });

  it("prompts nobody else: staff, minors, people with or without revoked access, or a failed lookup", () => {
    for (const role of [...STAFF, ...NEVER]) {
      for (const grant of [null, ACTIVE, REVOKED]) expect(homeInvitePrompt(role, decideBuilderAccess(role, grant))).toBeNull();
    }
    for (const role of GRANTABLE) {
      expect(homeInvitePrompt(role, decideBuilderAccess(role, ACTIVE))).toBeNull();
      expect(homeInvitePrompt(role, decideBuilderAccess(role, REVOKED))).toBeNull();
      expect(homeInvitePrompt(role, { canBuild: false, reason: "unavailable" })).toBeNull();
    }
  });
});

describe("requireHuntBuilder", () => {
  it("returns the user when they have access", async () => {
    installDouble({ hunt_builder_grants: [{ user_id: "u1", ...ACTIVE }] });
    for (const role of [...GRANTABLE, ...STAFF]) {
      const caller = user(role);
      expect(await requireHuntBuilder(caller)).toBe(caller);
    }
  });

  it("answers 401 signed out and 403 without a grant, with someone else's, or with a revoked one", async () => {
    expect(await status(requireHuntBuilder(null))).toBe(401);
    installDouble({ hunt_builder_grants: [{ user_id: "someone-else", ...ACTIVE }] });
    for (const role of GRANTABLE) expect(await status(requireHuntBuilder(user(role)))).toBe(403);
    installDouble({ hunt_builder_grants: [{ user_id: "u1", ...REVOKED }] });
    for (const role of GRANTABLE) expect(await status(requireHuntBuilder(user(role)))).toBe(403);
  });

  it("refuses teens and children who somehow hold a grant", async () => {
    installDouble({ hunt_builder_grants: [{ user_id: "u1", ...ACTIVE }] });
    for (const role of ["teen", "child"]) expect(await status(requireHuntBuilder(user(role)))).toBe(403);
  });

  it("reads the grant on every call, so a revocation counts from the next request", async () => {
    const db = installDouble({ hunt_builder_grants: [{ user_id: "u1", ...ACTIVE }] });
    expect(await status(requireHuntBuilder(user("teacher")))).toBe(200);
    db.table("hunt_builder_grants")[0].revoked_at = REVOKED.revoked_at;
    expect(await status(requireHuntBuilder(user("teacher")))).toBe(403);
    db.table("hunt_builder_grants")[0].revoked_at = null;
    expect(await status(requireHuntBuilder(user("teacher")))).toBe(200);
  });

  it("denies and logs when the lookup fails, except for staff", async () => {
    for (const failure of ["error", "throw"] as const) {
      h.failure = failure;
      h.logError.mockClear();
      for (const role of GRANTABLE) {
        expect(await status(requireHuntBuilder(user(role)))).toBe(503);
        expect(await getHuntBuilderAccess(user(role))).toEqual({ canBuild: false, reason: "unavailable" });
      }
      expect(h.logError).toHaveBeenCalledWith("hunt_builder.access_lookup_failed", expect.objectContaining({ userId: "u1" }));
      for (const role of STAFF) expect(await status(requireHuntBuilder(user(role)))).toBe(200);
    }
  });
});
