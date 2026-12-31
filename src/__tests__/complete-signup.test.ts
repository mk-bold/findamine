import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/constants/legal";
import { ACCEPT_TERMS_REQUIRED_MESSAGE, UNDER_13_REFUSAL } from "@/lib/utils/registration";
import { nonParticipantDefaults } from "@/lib/utils/non-participant-defaults";
import { createFakeDb, type FakeAuthUser } from "./helpers/fake-db";

/** "Finish setting up your account": what it asks, what it stores, and that nothing works before it. */

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("./helpers/fake-db").createFakeDb>,
  user: null as unknown as { id: string } | null,
  cookies: new Map<string, string>(),
  enroll: vi.fn(),
  redeem: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...h.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => h.cookies.set(name, value),
    delete: (name: string) => h.cookies.delete(name),
  }),
}));
const sessionAuth = {
  getUser: async () => ({ data: { user: h.user } }),
  getClaims: async () => ({ data: h.user ? { claims: { sub: h.user.id, role: "authenticated" } } : null }),
  signOut: async () => ({ error: null }),
};
vi.mock("@supabase/ssr", () => ({
  // The proxy reads the profile through this client too.
  createServerClient: () => ({ auth: sessionAuth, from: h.db.client.from }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({ ...h.db.client, auth: { ...sessionAuth, ...h.db.client.auth } }),
  createSupabaseServerClient: async () => ({ auth: sessionAuth }),
}));
vi.mock("@/lib/utils/rate-limit", () => ({
  registerIpLimiter: { check: async () => {} },
  authLimiter: { check: async () => {} },
}));
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/track-event", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/utils/run-after", () => ({ runAfter: () => {} }));
vi.mock("@/lib/services/enrollment", () => ({ enrollParticipant: h.enroll }));
vi.mock("@/lib/services/referral", () => ({ redeemReferral: h.redeem }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { DELETE, POST } from "@/app/api/v1/auth/complete-signup/route";
import { finishSignupPath, needsSignupCompletion } from "@/lib/auth/signup-completion";
import { getAuthUser } from "@/lib/utils/api-auth";
import proxy from "@/proxy";

const EMAIL = "ana@example.test";
const USER: FakeAuthUser = {
  id: "auth-1",
  email: EMAIL,
  email_confirmed_at: "2026-12-01T00:00:00Z",
  identities: [{ provider: "google", identity_data: { email: EMAIL, email_verified: true } }],
};
const LEGACY = {
  id: "u1",
  auth_id: "auth-1",
  email: EMAIL,
  display_name: "Ana Lima",
  role: "adult",
  status: "active",
  deleted_at: null,
  date_of_birth: null,
  profile_visibility: { real_name: "everyone" },
  metadata: { real_name: "Ana Lima", oauth_provider: "google", tour_seen: true },
};
const ADULT = {
  role: "adult",
  display_name: "Trailblazer",
  full_name: "Ana Lima",
  age_confirmed: true,
  adult_confirmed: true,
  accept_terms: true,
};
/** A date of birth that many years (and half a year) ago. */
const bornYearsAgo = (years: number) =>
  new Date(Date.now() - (years + 0.5) * 365.25 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const TEEN = { ...ADULT, role: "teen", adult_confirmed: false };

function arrive(users: Record<string, unknown>[] = [], user: FakeAuthUser | null = USER) {
  h.user = user as { id: string } | null;
  h.db = createFakeDb({ users }, user ? [user] : []);
  h.cookies.set("sb-ref-auth-token", "session");
}

const URL_ = "https://findamine.test/api/v1/auth/complete-signup";
const ctx = { params: Promise.resolve({}) };
const submit = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest(URL_, { method: "POST", headers, body: JSON.stringify(body) }), ctx);
const profile = () => h.db.tables.users[0] as Record<string, unknown>;
const meta = () => profile().metadata as Record<string, unknown>;
/** What every API route sees for this session. */
const apiUser = () => getAuthUser(new NextRequest("https://findamine.test/api/v1/auth/me"));
async function visit(path: string) {
  const res = await proxy(new NextRequest(`https://findamine.test${path}`));
  const to = res.headers.get("location");
  return to ? new URL(to).pathname + new URL(to).search : null;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", "1");
  h.cookies.clear();
  h.enroll.mockReset();
  h.redeem.mockReset();
});

describe("a new person", () => {
  it("has no account anywhere until the step succeeds, then has one", async () => {
    arrive();
    expect(await apiUser()).toBeNull();
    expect(h.db.tables.users).toEqual([]);

    expect((await submit(ADULT)).status).toBe(200);
    expect(profile()).toMatchObject({ auth_id: "auth-1", email: EMAIL, role: "adult", display_name: "Trailblazer" });
    expect(profile().profile_visibility).toEqual(nonParticipantDefaults("adult"));
    expect(meta()).toMatchObject({ real_name: "Ana Lima", oauth_provider: "google" });
    expect(needsSignupCompletion(meta())).toBe(false);
    expect(await apiUser()).toMatchObject({ id: profile().id, role: "adult" });
    expect(await visit("/dashboard")).toBeNull();
    expect(h.enroll).toHaveBeenCalledWith(profile().id);
  });

  it("stores the same two agreement records as an email sign-up", async () => {
    arrive();
    await submit({ ...ADULT, role: "teacher" });
    expect(h.db.tables.legal_acceptances).toEqual([
      expect.objectContaining({ user_id: profile().id, document: "terms", version: TERMS_VERSION, method: "signup", age_confirmed_adult: true, metadata: { role: "teacher", platform: "web" } }),
      expect.objectContaining({ user_id: profile().id, document: "privacy", version: PRIVACY_VERSION, method: "signup", age_confirmed_adult: true }),
    ]);
  });

  it("takes a teen down the teen path and never stores a full name", async () => {
    arrive();
    expect((await submit(TEEN)).status).toBe(200);
    expect(profile().role).toBe("teen");
    expect(meta().real_name).toBeUndefined();
    expect(h.db.tables.legal_acceptances[0]).toMatchObject({ age_confirmed_adult: false });
    expect(h.db.tables.legal_acceptances[0].metadata).toHaveProperty("minor_binding");
  });

  it("refuses someone under 13, stores nothing and removes the sign-in", async () => {
    arrive();
    const res = await submit({ ...TEEN, date_of_birth: "2018-01-01" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(UNDER_13_REFUSAL);
    expect(h.db.tables.users).toEqual([]);
    expect(h.db.auth.has("auth-1")).toBe(false);
    expect(h.cookies.size).toBe(0);
  });

  it.each([
    ["no terms", { accept_terms: undefined }, 400, ACCEPT_TERMS_REQUIRED_MESSAGE],
    ["terms as a string", { accept_terms: "true" }, 400, ACCEPT_TERMS_REQUIRED_MESSAGE],
    ["no age confirmation", { age_confirmed: false }, 400, "Please confirm you are 18 or older"],
    ["a teacher without the adult confirmation", { role: "teacher", adult_confirmed: false }, 400, "Please confirm you are 18 or older."],
    ["no full name", { full_name: " " }, 400, "Please enter your full name"],
    ["no player name", { display_name: " " }, 400, "Please enter a player name"],
    ["a player name that isn't text", { display_name: ["fuck"] }, 400, "Please enter a player name"],
    ["a foul player name", { display_name: "fuck" }, 422, expect.stringContaining("That display name")],
  ])("refuses %s and creates nothing", async (_what, change, status, message) => {
    arrive();
    const res = await submit({ ...ADULT, ...change });
    expect(res.status).toBe(status);
    expect((await res.json()).error).toEqual(message);
    expect(h.db.tables.users).toEqual([]);
    // They can fix the answer and send it again.
    expect(h.db.auth.has("auth-1")).toBe(true);
  });

  it("can't choose a staff role, another person's id or another email", async () => {
    arrive();
    await submit({ ...ADULT, role: "admin", auth_id: "auth-9", email: "boss@example.test" });
    expect(profile()).toMatchObject({ role: "parent", auth_id: "auth-1", email: EMAIL });
  });

  it("leaves no account when the agreement can't be stored", async () => {
    arrive();
    h.db.failures["legal_acceptances.insert"] = "timeout";
    expect((await submit(ADULT)).status).toBe(500);
    expect(h.db.tables.users).toEqual([]);
  });

  it("stays locked out if the last write fails, and can finish on a second try", async () => {
    arrive();
    h.db.failures["users.update"] = "timeout";
    expect((await submit(ADULT)).status).toBe(500);
    expect(await apiUser()).toBeNull();
    expect(await visit("/dashboard")).toBe("/finish-signup?next=%2Fdashboard");
    delete h.db.failures["users.update"];
    expect((await submit(ADULT)).status).toBe(200);
    expect(await apiUser()).not.toBeNull();
  });

  it("can't become an adult by starting again after a teen answer was stored", async () => {
    arrive();
    h.db.failures["users.update"] = "timeout";
    expect((await submit({ ...TEEN, date_of_birth: bornYearsAgo(15) })).status).toBe(500);
    delete h.db.failures["users.update"];
    expect((await submit(ADULT)).status).toBe(403);
    expect((await submit({ ...ADULT, date_of_birth: bornYearsAgo(30) })).status).toBe(403);
    expect(await apiUser()).toBeNull();
    expect((await submit(TEEN)).status).toBe(200);
    expect(profile()).toMatchObject({ role: "teen", date_of_birth: bornYearsAgo(15) });
  });

  it("sending the form twice changes nothing the second time", async () => {
    arrive();
    await submit(ADULT);
    expect((await submit({ ...ADULT, role: "teacher" })).status).toBe(200);
    expect(profile().role).toBe("adult");
    expect(h.db.tables.legal_acceptances).toHaveLength(2);
  });

  it("says when an invite code did not apply", async () => {
    arrive();
    h.redeem.mockResolvedValue({ ok: false });
    expect(await (await submit({ ...ADULT, referral_code: "NOPE" })).json()).toEqual({ ok: true, referral_applied: false });
  });

  it("is refused while social sign-up is off", async () => {
    vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", "");
    arrive();
    expect((await submit(ADULT)).status).toBe(403);
    expect(h.db.tables.users).toEqual([]);
  });

  it.each([
    ["signed out", null, 401],
    ["an email-only sign-in", { ...USER, identities: [{ provider: "email" }] }, 403],
    ["an unverified address", { ...USER, email_confirmed_at: null }, 403],
  ])("refuses %s", async (_who, user, status) => {
    arrive([], user as FakeAuthUser | null);
    expect((await submit(ADULT)).status).toBe(status);
    expect(h.db.tables.users).toEqual([]);
  });

  it("refuses a request from another site", async () => {
    arrive();
    expect((await submit(ADULT, { origin: "https://evil.example" })).status).toBe(403);
    expect(h.db.tables.users).toEqual([]);
  });

  it("canceling removes the sign-in", async () => {
    arrive();
    await DELETE(new NextRequest(URL_, { method: "DELETE" }), ctx);
    expect(h.db.auth.has("auth-1")).toBe(false);
    expect(h.cookies.size).toBe(0);
  });
});

describe("a social account from before this step", () => {
  // The setting is about new accounts: these have to finish either way.
  beforeEach(() => vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", ""));

  it("is signed out to every API route, by cookie or by token", async () => {
    arrive([LEGACY]);
    expect(await apiUser()).toBeNull();
    const withToken = new NextRequest("https://findamine.test/api/v1/hunts", { headers: { authorization: "Bearer t" } });
    expect(await getAuthUser(withToken)).toBeNull();
  });

  it.each(["/dashboard", "/play/1?x=1", "/settings", "/admin", "/browse", "/journal"])(
    "is sent from %s to the step and back",
    async (path) => {
      arrive([LEGACY]);
      expect(await visit(path)).toBe(finishSignupPath(path));
    }
  );

  it.each(["/finish-signup", "/terms", "/privacy", "/login"])("can still open %s", async (path) => {
    arrive([LEGACY]);
    expect(await visit(path)).toBeNull();
  });

  it("works again after the step, keeping its other data", async () => {
    arrive([LEGACY]);
    expect((await submit(ADULT)).status).toBe(200);
    expect(profile()).toMatchObject({ id: "u1", role: "adult", display_name: "Trailblazer" });
    expect(profile().profile_visibility).toEqual(LEGACY.profile_visibility);
    expect(meta()).toMatchObject({ tour_seen: true, oauth_provider: "google" });
    expect(h.db.tables.legal_acceptances).toHaveLength(2);
    expect(await apiUser()).toMatchObject({ id: "u1" });
  });

  it("becomes a teen account, dropping what it had as an adult", async () => {
    arrive([{ ...LEGACY, date_of_birth: "2000-01-01" }]);
    h.db.tables.user_profiles = [{ user_id: "u1", age_band: "adult", age_band_override: "adult" }];
    expect((await submit(TEEN)).status).toBe(200);
    expect(profile()).toMatchObject({ role: "teen", date_of_birth: null });
    expect(profile().profile_visibility).toEqual(nonParticipantDefaults("teen"));
    expect(meta().real_name).toBeUndefined();
    expect(h.db.tables.user_profiles).toEqual([
      expect.objectContaining({ user_id: "u1", age_band: "teen", age_band_override: null }),
    ]);
  });

  it.each([
    ["no date keeps the stored one", 15, null, 15],
    ["an older date loses to the stored one", 14, 17, 14],
    ["a younger date replaces the stored one", 17, 14, 14],
    ["a date is stored when there was none", null, 16, 16],
    ["a stored adult date does not stay on a teen", 26, null, null],
  ])("teen: %s", async (_what, stored, given, kept) => {
    arrive([{ ...LEGACY, date_of_birth: stored && bornYearsAgo(stored) }]);
    const body = given ? { ...TEEN, date_of_birth: bornYearsAgo(given) } : TEEN;
    expect((await submit(body)).status).toBe(200);
    expect(profile()).toMatchObject({ role: "teen", date_of_birth: kept && bornYearsAgo(kept) });
  });

  it("adult: keeps a stored adult date when none is given", async () => {
    arrive([{ ...LEGACY, date_of_birth: bornYearsAgo(40) }]);
    expect((await submit(ADULT)).status).toBe(200);
    expect(profile().date_of_birth).toBe(bornYearsAgo(40));
  });

  it("leaves the adults-only study when it becomes a teen account", async () => {
    arrive([LEGACY]);
    h.db.tables.study_enrollments = [{ user_id: "u1", study_id: "s1", withdrawn_at: null }];
    h.db.tables.consent_records = [{ user_id: "u1", consent_type: "research", granted: true, revoked_at: null }];
    expect((await submit(TEEN)).status).toBe(200);
    expect(h.db.tables.study_enrollments[0].withdrawn_at).toEqual(expect.any(String));
    expect(h.db.tables.consent_records[0].revoked_at).toEqual(expect.any(String));
    expect(meta()).toMatchObject({ research_withdrawn_at: expect.any(String), signup_completed_at: expect.any(String) });
  });

  it("stays locked out as a teen if it can't leave the study", async () => {
    arrive([LEGACY]);
    h.db.tables.study_enrollments = [{ user_id: "u1", study_id: "s1", withdrawn_at: null }];
    h.db.failures["study_enrollments.update"] = "timeout";
    expect((await submit(TEEN)).status).toBe(500);
    expect(await apiUser()).toBeNull();
  });

  it.each([
    ["a child account answering teen", { role: "child" }, TEEN],
    ["a child account answering adult", { role: "child" }, ADULT],
    ["a teen account answering adult", { role: "teen" }, ADULT],
    ["a stored age under 13 answering teen", { date_of_birth: bornYearsAgo(10) }, TEEN],
    ["a stored age under 13 answering adult", { date_of_birth: bornYearsAgo(10) }, ADULT],
    ["a stored age under 13 with an older date", { date_of_birth: bornYearsAgo(10) }, { ...TEEN, date_of_birth: bornYearsAgo(15) }],
    ["a stored teen age answering adult", { date_of_birth: bornYearsAgo(15) }, ADULT],
    ["a stored teen age with an adult date", { date_of_birth: bornYearsAgo(15) }, { ...ADULT, date_of_birth: bornYearsAgo(30) }],
    ["a stored teen age answering teen with an adult date", { date_of_birth: bornYearsAgo(15) }, { ...TEEN, date_of_birth: bornYearsAgo(30) }],
    ["a suspended account", { status: "suspended" }, ADULT],
    ["an account waiting for a parent", { status: "pending_consent" }, TEEN],
  ])("refuses %s and changes nothing", async (_who, change, answer) => {
    const row = { ...LEGACY, ...change };
    arrive([row]);
    expect((await submit(answer)).status).toBe(403);
    expect(profile()).toEqual(row);
    expect(h.db.tables.legal_acceptances ?? []).toEqual([]);
    expect(await apiUser()).toBeNull();
  });

  it("stays locked out when the person says they are under 13", async () => {
    arrive([LEGACY]);
    expect((await submit({ ...TEEN, date_of_birth: "2018-01-01" })).status).toBe(403);
    expect(await apiUser()).toBeNull();
    expect(profile()).toEqual(LEGACY);
    expect(h.db.auth.has("auth-1")).toBe(true);
  });

  it("keeps a role an admin gave it, and won't turn staff into a teen", async () => {
    arrive([{ ...LEGACY, role: "admin" }]);
    expect((await submit(TEEN)).status).toBe(403);
    expect(await apiUser()).toBeNull();
    expect((await submit(ADULT)).status).toBe(200);
    expect(profile().role).toBe("admin");
  });

  it("canceling only signs out", async () => {
    arrive([LEGACY]);
    await DELETE(new NextRequest(URL_, { method: "DELETE" }), ctx);
    expect(h.db.tables.users).toHaveLength(1);
    expect(h.db.auth.has("auth-1")).toBe(true);
  });
});

describe("an email account with a linked provider", () => {
  it("is never asked", async () => {
    arrive([{ ...LEGACY, metadata: { real_name: "Ana Lima" } }], {
      ...USER,
      app_metadata: { provider: "email", providers: ["email", "google"] },
      identities: [{ provider: "email" }, ...(USER.identities ?? [])],
    });
    expect(await apiUser()).toMatchObject({ id: "u1" });
    expect(await visit("/dashboard")).toBeNull();
    expect((await submit(TEEN)).status).toBe(200);
    expect(profile().role).toBe("adult");
  });
});

describe("finishSignupPath", () => {
  it("never carries an outside address", () => {
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", null]) {
      expect(finishSignupPath(next)).toBe("/finish-signup");
    }
    expect(finishSignupPath("/play/1", "ABC")).toBe("/finish-signup?next=%2Fplay%2F1&ref=ABC");
  });
});
