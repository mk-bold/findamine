import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/constants/legal";
import {
  ACCEPT_TERMS_REQUIRED_MESSAGE,
  ADULT_CONFIRM_REQUIRED_MESSAGE,
  resolveSignupAgreement,
} from "@/lib/utils/registration";
import {
  NON_PARTICIPANT_DEFAULTS_KEY,
  isUntouchedNonParticipantDefault,
  nonParticipantDefaults,
} from "@/lib/utils/non-participant-defaults";

/**
 * Decision D2: the sign-up clickwrap. The server refuses a sign-up without
 * accept_terms === true (and adult_confirmed === true for parent, teacher and
 * creator roles), and records the Terms of Use and the Privacy Policy.
 */

type Result = { data: unknown; error: unknown };

function query(result: Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "insert", "delete", "upsert", "eq", "is", "ilike", "order", "limit"]) q[m] = vi.fn(() => q);
  q.single = vi.fn(async () => result);
  q.maybeSingle = vi.fn(async () => result);
  q.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return q;
}

const h = vi.hoisted(() => ({
  service: null as unknown as {
    from: ReturnType<typeof vi.fn>;
    auth: { admin: Record<string, ReturnType<typeof vi.fn>> };
  },
  sendVerificationEmail: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: async () => h.service }));
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = { check: async () => {}, checkKey: async () => {} };
  return { registerIpLimiter: limiter, registerEmailLimiter: limiter, emailRateLimitKey: (e: string) => e };
});
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/track-event", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/services/enrollment", () => ({ enrollParticipant: vi.fn() }));
vi.mock("@/lib/services/referral", () => ({ redeemReferral: vi.fn() }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: h.logError } }));
vi.mock("@/lib/services/auth-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/auth-emails")>()),
  sendVerificationEmail: h.sendVerificationEmail,
}));

import { POST as registerRoute } from "@/app/api/v1/auth/register/route";

const register = (body: unknown) =>
  registerRoute(
    new NextRequest("http://localhost:3000/api/v1/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

function install(tables: Record<string, Result | Result[]> = {}) {
  const queries: Record<string, ReturnType<typeof query>[]> = {};
  h.service = {
    from: vi.fn((table: string) => {
      const configured = tables[table] ?? { data: null, error: null };
      const index = queries[table]?.length ?? 0;
      const result = Array.isArray(configured) ? configured[Math.min(index, configured.length - 1)] : configured;
      const q = query(result);
      (queries[table] ||= []).push(q);
      return q;
    }),
    auth: { admin: { generateLink: vi.fn(), deleteUser: vi.fn(async () => ({ error: null })) } },
  };
  return queries;
}

function freshLink() {
  return {
    data: {
      user: { id: "auth-1", created_at: new Date().toISOString() },
      properties: { hashed_token: "tok", email_otp: "135790" },
    },
    error: null,
  };
}

const NO_PROFILE: Result = { data: null, error: null };
const CREATED = (role: string): Result => ({
  data: { id: "u-1", email: "a@example.test", display_name: "Ana", role },
  error: null,
});

const BASE = {
  email: "a@example.test",
  password: "long-enough-1",
  display_name: "Ana",
  full_name: "Ana Lima",
  age_confirmed: true,
};

/** Rows passed to the legal_acceptances insert. */
function recorded(queries: Record<string, ReturnType<typeof query>[]>): Record<string, unknown>[] {
  return (queries.legal_acceptances ?? []).flatMap(
    (q) => ((q.insert as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as Record<string, unknown>[]) ?? []
  );
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://findamine.test");
  h.sendVerificationEmail.mockReset().mockResolvedValue({ success: true, id: "em_1" });
  h.logError.mockReset();
});

describe("resolveSignupAgreement", () => {
  it("needs an explicit true for the terms box", () => {
    for (const acceptTerms of [undefined, false, "true", 1, null]) {
      expect(resolveSignupAgreement("adult", { acceptTerms, adultConfirmed: true })).toEqual({
        ok: false,
        message: ACCEPT_TERMS_REQUIRED_MESSAGE,
      });
    }
  });

  it("needs the 18-or-older confirmation for parent, teacher and creator roles only", () => {
    for (const role of ["parent", "teacher", "hunt_creator"] as const) {
      expect(resolveSignupAgreement(role, { acceptTerms: true, adultConfirmed: undefined })).toEqual({
        ok: false,
        message: ADULT_CONFIRM_REQUIRED_MESSAGE,
      });
      expect(resolveSignupAgreement(role, { acceptTerms: true, adultConfirmed: true })).toEqual({
        ok: true,
        ageConfirmedAdult: true,
      });
    }
    expect(resolveSignupAgreement("adult", { acceptTerms: true, adultConfirmed: undefined })).toEqual({
      ok: true,
      ageConfirmedAdult: false,
    });
    // A teen never records an adult confirmation, whatever a client sends.
    expect(resolveSignupAgreement("teen", { acceptTerms: true, adultConfirmed: true })).toEqual({
      ok: true,
      ageConfirmedAdult: false,
    });
  });
});

describe("POST /api/v1/auth/register clickwrap", () => {
  it("refuses a sign-up without accept_terms and creates nothing", async () => {
    const queries = install();
    for (const accept_terms of [undefined, false, "true"]) {
      const res = await register({ ...BASE, role: "adult", adult_confirmed: true, accept_terms });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(ACCEPT_TERMS_REQUIRED_MESSAGE);
    }
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(queries.users).toBeUndefined();
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("refuses parent, teacher and creator sign-ups without adult_confirmed", async () => {
    install();
    for (const role of ["parent", "teacher", "hunt_creator"]) {
      const res = await register({ ...BASE, role, accept_terms: true });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(ADULT_CONFIRM_REQUIRED_MESSAGE);
    }
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("records the terms and the privacy policy at today's versions, before the email goes out", async () => {
    const queries = install({ users: [NO_PROFILE, CREATED("teacher")] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink());
    const res = await register({ ...BASE, role: "teacher", accept_terms: true, adult_confirmed: true });
    expect(res.status).toBe(201);

    const rows = recorded(queries);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual([
      expect.objectContaining({ user_id: "u-1", document: "terms", version: TERMS_VERSION, method: "signup", age_confirmed_adult: true }),
      expect.objectContaining({ user_id: "u-1", document: "privacy", version: PRIVACY_VERSION, method: "signup", age_confirmed_adult: true }),
    ]);
    expect(rows[0].metadata).toEqual({ role: "teacher", platform: "web" });
    expect(h.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it("stores whether a teen's agreement can bind (D21)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
      const queries = install({ users: [NO_PROFILE, CREATED("teen")] });
      h.service.auth.admin.generateLink.mockResolvedValue(freshLink());
      const res = await register({ ...BASE, role: "teen", accept_terms: true });
      expect(res.status).toBe(201);
      const rows = recorded(queries);
      expect(rows.map((r) => r.age_confirmed_adult)).toEqual([false, false]);
      expect(rows[0].metadata).toEqual({
        role: "teen",
        platform: "web",
        minor_binding: true,
        minor_binding_reason: "teen_before_app_store_law",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rolls the account back and says so when the record cannot be written", async () => {
    const queries = install({
      users: [NO_PROFILE, CREATED("adult")],
      legal_acceptances: { data: null, error: { message: "relation does not exist" } },
    });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink());
    const res = await register({ ...BASE, role: "adult", accept_terms: true, adult_confirmed: true });

    expect(res.status).toBe(500);
    expect(h.logError).toHaveBeenCalledWith(
      "legal.acceptance_record_failed",
      expect.objectContaining({ flow: "signup", rolledBack: true })
    );
    expect(queries.users.some((q) => (q.delete as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(true);
    expect(h.service.auth.admin.deleteUser).toHaveBeenCalledWith("auth-1");
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("records the agreement again on a re-send, and a failure there is logged without blocking the link", async () => {
    const existing: Result = {
      data: { id: "u-old", display_name: "Ana", role: "adult", deleted_at: null },
      error: null,
    };
    const queries = install({
      users: existing,
      legal_acceptances: { data: null, error: { message: "timeout" } },
    });
    h.service.auth.admin.generateLink.mockResolvedValue({
      data: {
        user: { id: "auth-1", created_at: "2026-09-01T00:00:00Z" },
        properties: { hashed_token: "tok", email_otp: "246801" },
      },
      error: null,
    });
    const res = await register({ ...BASE, role: "adult", accept_terms: true, adult_confirmed: true });

    expect(res.status).toBe(200);
    expect((await res.json()).resent).toBe(true);
    expect(recorded(queries).map((r) => r.user_id)).toEqual(["u-old", "u-old"]);
    expect(h.logError).toHaveBeenCalledWith(
      "legal.acceptance_record_failed",
      expect.objectContaining({ flow: "signup_resend", userId: "u-old" })
    );
    expect(h.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/v1/auth/register starting privacy map", () => {
  /** The row passed to the users insert. */
  function usersRow(queries: Record<string, ReturnType<typeof query>[]>): Record<string, unknown> {
    const q = (queries.users ?? []).find((x) => (x.insert as ReturnType<typeof vi.fn>).mock.calls.length > 0);
    return (q?.insert as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
  }

  it("writes the stamped private-leaning map at sign-up, never an empty one, and keeps the full name", async () => {
    const queries = install({ users: [NO_PROFILE, CREATED("adult")] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink());
    const res = await register({ ...BASE, role: "adult", accept_terms: true });
    expect(res.status).toBe(201);

    const row = usersRow(queries);
    expect(row.profile_visibility).toEqual(nonParticipantDefaults("adult"));
    expect(Object.values(row.profile_visibility as object)).not.toContain("everyone");
    const metadata = row.metadata as Record<string, unknown>;
    expect(metadata.real_name).toBe("Ana Lima");
    expect(typeof metadata[NON_PARTICIPANT_DEFAULTS_KEY]).toBe("string");
    // Enrollment may still replace it with an assigned condition.
    expect(isUntouchedNonParticipantDefault(row.profile_visibility as Record<string, unknown>, metadata)).toBe(true);
  });
});

describe("POST /api/v1/auth/register field types", () => {
  const form = { ...BASE, role: "adult", accept_terms: true };

  it.each([
    [["fuck"], 400],
    [{ toString: "x" }, 400],
    [7, 400],
    [true, 400],
    [false, 400],
    ["x".repeat(61), 400],
    ["  fuck  ", 422],
  ])("refuses the player name %j before creating anything", async (display_name, status) => {
    install();
    expect((await register({ ...form, display_name })).status).toBe(status);
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it.each([
    ["  Ana  ", "Ana"],
    ["x".repeat(60), "x".repeat(60)],
    ["   ", null],
    [null, null],
    [undefined, null],
  ])("stores the checked text for %j", async (display_name, stored) => {
    const queries = install({ users: [NO_PROFILE, CREATED("adult")] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink());
    expect((await register({ ...form, display_name })).status).toBe(201);
    const insert = queries.users.map((q) => q.insert as ReturnType<typeof vi.fn>).find((i) => i.mock.calls.length > 0);
    expect(insert?.mock.calls[0][0]).toMatchObject({ display_name: stored });
  });

  it.each([946684800000, ["2000-01-01"], { year: 2000 }, true])("refuses the date of birth %j", async (date_of_birth) => {
    install();
    const res = await register({ ...form, date_of_birth });
    expect(res.status).toBe(400);
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });
});
