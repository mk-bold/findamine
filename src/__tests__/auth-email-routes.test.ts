import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

type Result = { data: unknown; error: unknown };

/** A chainable stand-in for one PostgREST query that resolves to `result`. */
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
  sendPasswordResetEmail: vi.fn(),
  enrollParticipant: vi.fn(),
  redeemReferral: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => h.service,
}));
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = { check: async () => {}, checkKey: async () => {} };
  return {
    authLimiter: limiter,
    registerIpLimiter: limiter,
    registerEmailLimiter: limiter,
    authEmailIpLimiter: limiter,
    authEmailLimiter: limiter,
    emailRateLimitKey: (email: string) => email,
  };
});
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/track-event", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/services/enrollment", () => ({ enrollParticipant: h.enrollParticipant }));
vi.mock("@/lib/services/referral", () => ({ redeemReferral: h.redeemReferral }));
vi.mock("@/lib/services/auth-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/auth-emails")>()),
  sendVerificationEmail: h.sendVerificationEmail,
  sendPasswordResetEmail: h.sendPasswordResetEmail,
}));

import { POST as registerRoute } from "@/app/api/v1/auth/register/route";
import { POST as forgotPassword } from "@/app/api/v1/auth/forgot-password/route";
import { POST as resendVerificationRoute } from "@/app/api/v1/auth/resend-verification/route";

// Routes wrapped in withLogging take Next's route context as a required second argument.
const ROUTE_CONTEXT = { params: Promise.resolve({}) };
const register = (req: NextRequest) => registerRoute(req, ROUTE_CONTEXT);
const resendVerification = (req: NextRequest) => resendVerificationRoute(req, ROUTE_CONTEXT);

function post(path: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * `tables` maps a table to the result of every query on it, or to a list of
 * results handed out in call order (the last one repeats).
 */
function install(tables: Record<string, Result | Result[]> = {}) {
  const queries: Record<string, ReturnType<typeof query>[]> = {};
  h.service = {
    from: vi.fn((table: string) => {
      const configured = tables[table] ?? { data: null, error: null };
      const index = queries[table]?.length ?? 0;
      const result = Array.isArray(configured)
        ? configured[Math.min(index, configured.length - 1)]
        : configured;
      const q = query(result);
      (queries[table] ||= []).push(q);
      return q;
    }),
    auth: {
      admin: {
        generateLink: vi.fn(),
        deleteUser: vi.fn(async () => ({ error: null })),
        getUserById: vi.fn(),
      },
    },
  };
  return queries;
}

function confirmUrlOf(mock: ReturnType<typeof vi.fn>): URL {
  return new URL((mock.mock.calls[0][0] as { confirmUrl: string }).confirmUrl);
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://findamine.test");
  h.sendVerificationEmail.mockReset().mockResolvedValue({ success: true, id: "em_1" });
  h.sendPasswordResetEmail.mockReset().mockResolvedValue({ success: true, id: "em_2" });
  h.enrollParticipant.mockReset();
  h.redeemReferral.mockReset().mockResolvedValue({ ok: true });
});

const NO_PROFILE: Result = { data: null, error: null };
/** generateLink result for an auth user this request just created. */
function freshLink(token: string) {
  return {
    data: {
      user: { id: "auth-1", created_at: new Date().toISOString() },
      properties: { hashed_token: token, email_otp: "135790" },
    },
    error: null,
  };
}
/** generateLink result for an address that signed up earlier and never confirmed. */
function existingUnconfirmedLink(token: string) {
  return {
    data: {
      user: { id: "auth-1", created_at: "2026-09-01T00:00:00Z" },
      properties: { hashed_token: token, email_otp: "246801" },
    },
    error: null,
  };
}

const ADULT = {
  email: "a@byu.edu",
  password: "long-enough-1",
  display_name: "Ana",
  full_name: "Ana Lima",
  role: "adult",
  age_confirmed: true,
  // The sign-up clickwrap (D2): both boxes ticked.
  adult_confirmed: true,
  accept_terms: true,
};

describe("POST /api/v1/auth/register", () => {
  it("creates the account through a signup link and emails the confirmation", async () => {
    install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email, display_name: "Ana", role: "adult" }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok-signup"));

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(201);
    expect(h.service.auth.admin.generateLink).toHaveBeenCalledWith({ type: "signup", email: ADULT.email, password: ADULT.password });
    const url = confirmUrlOf(h.sendVerificationEmail);
    expect(url.origin).toBe("https://findamine.test");
    expect(url.searchParams.get("token_hash")).toBe("tok-signup");
    expect(url.searchParams.get("type")).toBe("signup");
    expect(url.searchParams.get("uid")).toBe("auth-1");
    // The same token as a typed code, for the phone app.
    expect(h.sendVerificationEmail.mock.calls[0][0]).toMatchObject({ code: "135790" });
    // Asked for on the web, so a phone browser isn't sent back to the app.
    expect(url.searchParams.has("app")).toBe(false);
    expect(h.enrollParticipant).toHaveBeenCalledWith("u1");
  });

  it("marks the link when the sign-up came from the phone app", async () => {
    install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email, display_name: "Ana", role: "adult" }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok-signup"));
    const req = post("/api/v1/auth/register", ADULT);
    req.headers.set("user-agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile/15E148 FindamineApp/1");

    await register(req);

    expect(confirmUrlOf(h.sendVerificationEmail).searchParams.get("app")).toBe("1");
  });

  it("normalizes the email before creating, storing and mailing", async () => {
    const queries = install({ users: [NO_PROFILE, { data: { id: "u1", email: "a@byu.edu" }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));

    const res = await register(post("/api/v1/auth/register", { ...ADULT, email: "  A@BYU.edu " }));

    expect(res.status).toBe(201);
    expect(h.service.auth.admin.generateLink).toHaveBeenCalledWith({ type: "signup", email: "a@byu.edu", password: ADULT.password });
    const inserted = (queries.users[1].insert as ReturnType<typeof vi.fn>).mock.calls[0][0] as { email: string };
    expect(inserted.email).toBe("a@byu.edu");
    expect((h.sendVerificationEmail.mock.calls[0][0] as { to: string }).to).toBe("a@byu.edu");
  });

  it("stores the full name as metadata.real_name, separate from the player name", async () => {
    const queries = install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));

    const res = await register(post("/api/v1/auth/register", { ...ADULT, full_name: "  Ana   Lima " }));

    expect(res.status).toBe(201);
    const inserted = (queries.users[1].insert as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.display_name).toBe("Ana");
    // The only other key is the privacy-defaults stamp (written at sign-up).
    expect(inserted.metadata).toEqual({ real_name: "Ana Lima", non_participant_defaults_at: expect.any(String) });
  });

  it.each(["adult", "teacher", "parent"])("requires a full name for a %s account before creating anything", async (role) => {
    install();
    for (const full_name of [undefined, "", "   ", "​‌‍⁠﻿", " ​ "]) {
      const res = await register(post("/api/v1/auth/register", { ...ADULT, role, full_name }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Please enter your full name");
    }
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("refuses a new password under 10 characters before creating anything", async () => {
    install();
    for (const password of ["123456789", "eight-ch", 1234567890, ""]) {
      const res = await register(post("/api/v1/auth/register", { ...ADULT, password }));
      expect(res.status).toBe(400);
    }
    const res = await register(post("/api/v1/auth/register", { ...ADULT, password: "nine-char" }));
    expect((await res.json()).error).toBe("Password must be at least 10 characters");
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("accepts a password of exactly 10 characters", async () => {
    install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email, display_name: "Ana", role: "adult" }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));
    const res = await register(post("/api/v1/auth/register", { ...ADULT, password: "ten-chars!" }));
    expect(res.status).toBe(201);
  });

  it("refuses a full name longer than 120 characters", async () => {
    install();
    const res = await register(post("/api/v1/auth/register", { ...ADULT, full_name: "x".repeat(121) }));
    expect(res.status).toBe(400);
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it.each([undefined, "Tia Moss"])("never stores a full name for a teen (sent: %s)", async (full_name) => {
    const queries = install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));

    const res = await register(post("/api/v1/auth/register", { ...ADULT, role: "teen", full_name }));

    expect(res.status).toBe(201);
    const inserted = (queries.users[1].insert as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.metadata).not.toHaveProperty("real_name");
  });

  it("re-sends the link for an existing unconfirmed account and never deletes it", async () => {
    const queries = install({ users: { data: { id: "u-old", display_name: "Ana", deleted_at: null }, error: null } });
    h.service.auth.admin.generateLink.mockResolvedValue(existingUnconfirmedLink("tok-fresh"));

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ resent: true });
    expect(confirmUrlOf(h.sendVerificationEmail).searchParams.get("token_hash")).toBe("tok-fresh");
    expect(h.service.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(queries.users.some((q) => (q.insert as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(false);
    expect(queries.users.some((q) => (q.delete as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(false);
    expect(h.enrollParticipant).not.toHaveBeenCalled();
  });

  it("treats a lost insert race as the existing account instead of deleting the winner", async () => {
    install({
      users: [
        NO_PROFILE,
        { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } },
        { data: { id: "u-winner", display_name: "Ana", deleted_at: null }, error: null },
      ],
    });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok-second"));

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ resent: true });
    expect(h.service.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it("never deletes an auth user it did not create when the profile insert fails", async () => {
    install({
      users: [NO_PROFILE, { data: null, error: { code: "23505", message: "duplicate key" } }, NO_PROFILE],
    });
    h.service.auth.admin.generateLink.mockResolvedValue(existingUnconfirmedLink("tok"));

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(409);
    expect(h.service.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("rolls back an auth user it created when the profile insert fails outright", async () => {
    install({
      users: [NO_PROFILE, { data: null, error: { code: "XX000", message: "boom" } }, NO_PROFILE],
    });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/profile/i);
    expect(h.service.auth.admin.deleteUser).toHaveBeenCalledWith("auth-1");
  });

  it("reports an unrecognized referral code without failing registration", async () => {
    install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));
    h.redeemReferral.mockResolvedValue({ ok: false, reason: "invalid_code" });

    const res = await register(post("/api/v1/auth/register", { ...ADULT, referral_code: "NOPE1234" }));

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ referral_applied: false });
    expect(h.redeemReferral).toHaveBeenCalledWith("u1", "NOPE1234");
  });

  it("only carries a same-origin return path into the confirmation link", async () => {
    install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));
    await register(post("/api/v1/auth/register", { ...ADULT, next: "/dashboard/join-class" }));
    expect(confirmUrlOf(h.sendVerificationEmail).searchParams.get("next")).toBe("/dashboard/join-class");

    h.sendVerificationEmail.mockClear();
    install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));
    await register(post("/api/v1/auth/register", { ...ADULT, next: "https://evil.example" }));
    expect(confirmUrlOf(h.sendVerificationEmail).searchParams.get("next")).toBe("/dashboard");
  });

  it("rolls the account back when the confirmation email cannot be sent", async () => {
    const queries = install({ users: [NO_PROFILE, { data: { id: "u1", email: ADULT.email }, error: null }] });
    h.service.auth.admin.generateLink.mockResolvedValue(freshLink("tok"));
    h.sendVerificationEmail.mockResolvedValue({ success: false, error: "domain not verified" });

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(503);
    expect(h.service.auth.admin.deleteUser).toHaveBeenCalledWith("auth-1");
    expect(queries.users.some((q) => (q.delete as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(true);
    expect(h.enrollParticipant).not.toHaveBeenCalled();
  });

  it("reports an existing address as a conflict", async () => {
    install();
    h.service.auth.admin.generateLink.mockResolvedValue({
      data: { user: null, properties: null },
      error: { code: "email_exists", message: "A user with this email address has already been registered" },
    });

    const res = await register(post("/api/v1/auth/register", ADULT));

    expect(res.status).toBe(409);
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/auth/forgot-password", () => {
  it("emails a recovery link that lands on the reset page", async () => {
    install();
    h.service.auth.admin.generateLink.mockResolvedValue({
      data: { user: { id: "auth-1" }, properties: { hashed_token: "tok-recovery", email_otp: "112233" } },
      error: null,
    });

    const res = await forgotPassword(post("/api/v1/auth/forgot-password", { email: " A@Byu.edu" }));

    expect(res.status).toBe(200);
    expect(h.service.auth.admin.generateLink).toHaveBeenCalledWith({ type: "recovery", email: "a@byu.edu" });
    const url = confirmUrlOf(h.sendPasswordResetEmail);
    expect(url.searchParams.get("type")).toBe("recovery");
    expect(url.searchParams.get("next")).toBe("/reset-password");
    expect(h.sendPasswordResetEmail.mock.calls[0][0]).toMatchObject({ code: "112233" });
  });

  it("answers an unknown address identically without sending anything", async () => {
    install();
    h.service.auth.admin.generateLink.mockResolvedValue({
      data: { user: null, properties: null },
      error: { code: "user_not_found", message: "User with this email not found" },
    });

    const known = await forgotPassword(post("/api/v1/auth/forgot-password", { email: "nobody@byu.edu" }));

    expect(known.status).toBe(200);
    expect(await known.json()).toEqual({ message: "If an account exists, a reset link has been sent." });
    expect(h.sendPasswordResetEmail).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/auth/resend-verification", () => {
  it("sends a magic link to an unconfirmed account", async () => {
    const queries = install({ users: { data: { auth_id: "auth-1", display_name: "Ana" }, error: null } });
    h.service.auth.admin.getUserById.mockResolvedValue({
      data: { user: { email: "a@byu.edu", email_confirmed_at: null } },
      error: null,
    });
    h.service.auth.admin.generateLink.mockResolvedValue({
      data: { properties: { hashed_token: "tok-magic", email_otp: "445566" } },
      error: null,
    });

    // Typed with different capitalization than the stored row.
    const res = await resendVerification(post("/api/v1/auth/resend-verification", { email: " A@BYU.edu " }));

    expect(res.status).toBe(200);
    // Case-insensitive lookup, so rows stored as typed are still found.
    expect(queries.users[0].ilike).toHaveBeenCalledWith("email", "a@byu.edu");
    expect(queries.users[0].eq).not.toHaveBeenCalled();
    expect(confirmUrlOf(h.sendVerificationEmail).searchParams.get("uid")).toBe("auth-1");
    expect(h.service.auth.admin.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "a@byu.edu" });
    expect(confirmUrlOf(h.sendVerificationEmail).searchParams.get("type")).toBe("magiclink");
    expect(h.sendVerificationEmail.mock.calls[0][0]).toMatchObject({ code: "445566" });
  });

  it("never generates a link for a confirmed or unknown account", async () => {
    install({ users: { data: { auth_id: "auth-1", display_name: null }, error: null } });
    h.service.auth.admin.getUserById.mockResolvedValue({
      data: { user: { email: "a@byu.edu", email_confirmed_at: "2026-09-15T00:00:00Z" } },
      error: null,
    });
    await resendVerification(post("/api/v1/auth/resend-verification", { email: "a@byu.edu" }));

    install({ users: { data: null, error: null } });
    await resendVerification(post("/api/v1/auth/resend-verification", { email: "nobody@byu.edu" }));

    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();
  });
});
