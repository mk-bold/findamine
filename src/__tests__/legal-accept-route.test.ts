import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row } from "@/__tests__/support/supabase-double";
import {
  CREATOR_AGREEMENT_VERSION,
  PRIVACY_VERSION,
  TERMS_REACCEPT_REQUIRED_VERSION,
  TERMS_VERSION,
} from "@/lib/constants/legal";
import {
  isAcceptableDocument,
  needsCreatorAgreement,
  needsTermsReaccept,
  termsGateApplies,
} from "@/lib/legal/requirements";

/**
 * Decision D3 (re-acceptance) and the creator agreement (plan 7.1): the
 * /api/v1/legal/accept route and the rules the gate and the route share.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
}));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/hunts/builder-access", async () =>
  (await import("@/__tests__/support/builder-access")).creatorsHaveAccess()
);
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({ generalLimiter: { check: async () => {} } }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET, POST } from "@/app/api/v1/legal/accept/route";

const URL_ = "http://localhost:3000/api/v1/legal/accept";
const get = () => GET(new NextRequest(URL_));
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest(URL_, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    })
  );

const acceptance = (userId: string, document: string, version: string): Row => ({
  user_id: userId,
  document,
  version,
  method: "signup",
  accepted_at: "2026-11-20T00:00:00Z",
});

beforeEach(() => {
  h.user = { id: "u1", role: "adult" };
});
afterEach(() => {
  vi.useRealTimers();
});

describe("gate decision", () => {
  it("asks every account but a child's to accept the new terms (D3), and is off when no version is set", () => {
    // The new terms (D20) turn the gate on for their own version.
    expect(TERMS_REACCEPT_REQUIRED_VERSION).toBe(TERMS_VERSION);
    for (const role of ["adult", "teen", "parent", "teacher", "hunt_creator", "admin"]) {
      expect(termsGateApplies(role, TERMS_REACCEPT_REQUIRED_VERSION)).toBe(true);
    }
    expect(termsGateApplies("child", TERMS_REACCEPT_REQUIRED_VERSION)).toBe(false);
    for (const role of ["adult", "teen", "parent", "teacher", "hunt_creator", "admin", "child"]) {
      expect(termsGateApplies(role, null)).toBe(false);
      expect(needsTermsReaccept({ role, requiredVersion: null, latestTermsVersion: null })).toBe(false);
    }
  });

  it("asks when the latest terms acceptance is older than the required version, or missing", () => {
    const requiredVersion = "2027-01-15";
    expect(needsTermsReaccept({ role: "adult", requiredVersion, latestTermsVersion: "2026-11-14" })).toBe(true);
    expect(needsTermsReaccept({ role: "teen", requiredVersion, latestTermsVersion: null })).toBe(true);
    expect(needsTermsReaccept({ role: "adult", requiredVersion, latestTermsVersion: "2027-01-15" })).toBe(false);
    expect(needsTermsReaccept({ role: "adult", requiredVersion, latestTermsVersion: "2027-03-01" })).toBe(false);
  });

  it("never asks a child: the parent or teacher accepts for them", () => {
    expect(termsGateApplies("child", "2027-01-15")).toBe(false);
    expect(needsTermsReaccept({ role: "child", requiredVersion: "2027-01-15", latestTermsVersion: null })).toBe(false);
  });

  it("asks everyone who can hold building access for the creator agreement once, never staff or minors", () => {
    for (const role of ["adult", "parent"]) {
      expect(needsCreatorAgreement(role, null)).toBe(true);
      expect(needsCreatorAgreement(role, CREATOR_AGREEMENT_VERSION)).toBe(false);
    }
    expect(needsCreatorAgreement("teacher", null)).toBe(true);
    expect(needsCreatorAgreement("hunt_creator", "2026-01-01")).toBe(true);
    expect(needsCreatorAgreement("teacher", CREATOR_AGREEMENT_VERSION)).toBe(false);
    for (const role of ["admin", "researcher", "teen", "child"]) {
      expect(needsCreatorAgreement(role, null)).toBe(false);
    }
  });

  it("accepts only the documents this route records", () => {
    expect(isAcceptableDocument("terms")).toBe(true);
    expect(isAcceptableDocument("creator_agreement")).toBe(true);
    for (const doc of ["privacy", "child_supervision", "anything", 3, null]) {
      expect(isAcceptableDocument(doc)).toBe(false);
    }
  });
});

describe("GET /api/v1/legal/accept", () => {
  it("needs a signed-in user", async () => {
    installDouble();
    h.user = null;
    expect((await get()).status).toBe(401);
  });

  it("asks a player who accepted older terms to accept the new ones, and not once they have", async () => {
    installDouble({ legal_acceptances: [acceptance("u1", "terms", "2026-11-14")] });
    const body = await (await get()).json();
    expect(body.terms).toMatchObject({
      reaccept_required: true,
      required_version: TERMS_VERSION,
      current_version: TERMS_VERSION,
    });
    expect(body.creator_agreement.required).toBe(false);

    installDouble({ legal_acceptances: [acceptance("u1", "terms", TERMS_VERSION)] });
    expect((await (await get()).json()).terms).toMatchObject({ reaccept_required: false });
  });

  it("tells a creator whether the creator agreement is still needed", async () => {
    h.user = { id: "t1", role: "teacher" };
    installDouble();
    expect((await (await get()).json()).creator_agreement).toMatchObject({ required: true, accepted_version: null });

    installDouble({ legal_acceptances: [acceptance("t1", "creator_agreement", CREATOR_AGREEMENT_VERSION)] });
    expect((await (await get()).json()).creator_agreement).toMatchObject({
      required: false,
      accepted_version: CREATOR_AGREEMENT_VERSION,
    });
  });
});

describe("POST /api/v1/legal/accept", () => {
  it("needs a signed-in user", async () => {
    installDouble();
    h.user = null;
    expect((await post({ document: "terms", accepted: true })).status).toBe(401);
  });

  it("refuses an unknown or unlisted document and records nothing", async () => {
    const db = installDouble();
    for (const document of [undefined, "privacy", "child_supervision", "everything"]) {
      const res = await post({ document, accepted: true });
      expect(res.status).toBe(400);
    }
    expect(db.table("legal_acceptances")).toHaveLength(0);
  });

  it("refuses without an explicit accepted: true", async () => {
    const db = installDouble();
    for (const accepted of [undefined, false, "yes"]) {
      expect((await post({ document: "terms", accepted })).status).toBe(400);
    }
    expect(db.table("legal_acceptances")).toHaveLength(0);
  });

  it("refuses a request from a site that isn't allowed", async () => {
    const db = installDouble();
    const res = await post({ document: "terms", accepted: true }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(db.table("legal_acceptances")).toHaveLength(0);
  });

  it("records the terms and the privacy policy at today's versions as a re-acceptance", async () => {
    const db = installDouble();
    const res = await post({ document: "terms", accepted: true });
    expect(res.status).toBe(201);
    const rows = db.table("legal_acceptances");
    expect(rows).toEqual([
      expect.objectContaining({ user_id: "u1", document: "terms", version: TERMS_VERSION, method: "reaccept" }),
      expect.objectContaining({ user_id: "u1", document: "privacy", version: PRIVACY_VERSION, method: "reaccept" }),
    ]);
    expect(rows[0].metadata).toEqual({ role: "adult", platform: "web" });
  });

  it("never takes a child's agreement", async () => {
    const db = installDouble();
    h.user = { id: "c1", role: "child" };
    expect((await post({ document: "terms", accepted: true })).status).toBe(403);
    expect(db.table("legal_acceptances")).toHaveLength(0);
  });

  it("records whether a teen's re-acceptance can bind, from the server's age signal (D21)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-06-01T12:00:00Z"));
    h.user = { id: "teen1", role: "teen" };

    let db = installDouble();
    await post({ document: "terms", accepted: true });
    expect(db.table("legal_acceptances")[0].metadata).toMatchObject({
      minor_binding: false,
      minor_binding_reason: "teen_no_verified_parental_consent",
    });

    db = installDouble({
      account_age_signals: [
        { user_id: "teen1", source: "apple_declared_age_range", age_category: "16_17", parental_consent: "not_verified", received_at: "2027-05-10T00:00:00Z" },
        { user_id: "teen1", source: "apple_declared_age_range", age_category: "16_17", parental_consent: "verified", received_at: "2027-05-20T00:00:00Z" },
      ],
    });
    await post({ document: "terms", accepted: true });
    expect(db.table("legal_acceptances")[0].metadata).toMatchObject({
      minor_binding: true,
      minor_binding_reason: "teen_parental_consent_verified",
    });
  });

  it("records the creator agreement for a creator, and refuses a player", async () => {
    h.user = { id: "t1", role: "teacher" };
    let db = installDouble();
    expect((await post({ document: "creator_agreement", accepted: true })).status).toBe(201);
    expect(db.table("legal_acceptances")).toEqual([
      expect.objectContaining({
        user_id: "t1",
        document: "creator_agreement",
        version: CREATOR_AGREEMENT_VERSION,
        method: "creator_first_hunt",
      }),
    ]);

    h.user = { id: "p1", role: "adult" };
    db = installDouble();
    expect((await post({ document: "creator_agreement", accepted: true })).status).toBe(403);
    expect(db.table("legal_acceptances")).toHaveLength(0);
  });
});
