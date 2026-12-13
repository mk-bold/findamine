import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The three routes that take the "are you a person" token: sign-up, resend my
 * confirmation and forgot password. With the keys unset they must behave as
 * they always have. With the keys set, a request with no good token is turned
 * away before anything is created, mailed or counted against an inbox.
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
  sendPasswordResetEmail: vi.fn(),
  ipCheck: vi.fn(async () => {}),
  inboxCheck: vi.fn(async () => {}),
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: async () => h.service }));
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = { check: h.ipCheck, checkKey: h.inboxCheck };
  return {
    registerIpLimiter: limiter,
    registerEmailLimiter: limiter,
    authEmailIpLimiter: limiter,
    authEmailLimiter: limiter,
    emailRateLimitKey: (email: string) => email,
    getClientIp: () => "9.9.9.9",
  };
});
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/track-event", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/services/enrollment", () => ({ enrollParticipant: vi.fn() }));
vi.mock("@/lib/services/referral", () => ({ redeemReferral: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/services/auth-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/auth-emails")>()),
  sendVerificationEmail: h.sendVerificationEmail,
  sendPasswordResetEmail: h.sendPasswordResetEmail,
}));

import { POST as registerRoute } from "@/app/api/v1/auth/register/route";
import { POST as forgotPassword } from "@/app/api/v1/auth/forgot-password/route";
import { POST as resendRoute } from "@/app/api/v1/auth/resend-verification/route";
import { TURNSTILE_REFUSED_MESSAGE, TURNSTILE_UNAVAILABLE_MESSAGE } from "@/lib/bot/turnstile";

const ROUTE_CONTEXT = { params: Promise.resolve({}) };
const register = (req: NextRequest) => registerRoute(req, ROUTE_CONTEXT);
const resend = (req: NextRequest) => resendRoute(req, ROUTE_CONTEXT);

function post(path: string, body: unknown): NextRequest {
  return new NextRequest(`https://findamine.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function install(users: Result | Result[] = { data: null, error: null }) {
  let calls = 0;
  h.service = {
    from: vi.fn((table: string) => {
      if (table !== "users") return query({ data: null, error: null });
      const result = Array.isArray(users) ? users[Math.min(calls, users.length - 1)] : users;
      calls += 1;
      return query(result);
    }),
    auth: {
      admin: {
        generateLink: vi.fn(async () => ({
          data: {
            user: { id: "auth-1", created_at: new Date().toISOString() },
            properties: { hashed_token: "tok", email_otp: "135790" },
          },
          error: null,
        })),
        deleteUser: vi.fn(async () => ({ error: null })),
        getUserById: vi.fn(async () => ({ data: { user: { email: "a@byu.edu", email_confirmed_at: null } }, error: null })),
      },
    },
  };
}

const TOKEN = "0.a-token-of-a-believable-length";
const ADULT = {
  email: "a@byu.edu",
  password: "long-enough-1",
  display_name: "Ana",
  full_name: "Ana Lima",
  role: "adult",
  age_confirmed: true,
  adult_confirmed: true,
  accept_terms: true,
};
const NEW_ACCOUNT: Result[] = [
  { data: null, error: null },
  { data: { id: "u1", email: ADULT.email, display_name: "Ana", role: "adult" }, error: null },
];
const UNCONFIRMED: Result = { data: { auth_id: "auth-1", display_name: "Ana" }, error: null };

/** Cloudflare's answer for the next siteverify call. */
function cloudflareSays(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const pass = (action: string) => ({ success: true, hostname: "findamine.test", action });

function turnOn() {
  vi.stubEnv("TURNSTILE_SECRET_KEY", "sec");
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://findamine.test");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
  vi.stubEnv("TURNSTILE_HOSTNAMES", "");
  vi.stubEnv("TURNSTILE_REPORT_ONLY", "");
  h.sendVerificationEmail.mockReset().mockResolvedValue({ success: true, id: "em_1" });
  h.sendPasswordResetEmail.mockReset().mockResolvedValue({ success: true, id: "em_2" });
  h.ipCheck.mockClear();
  h.inboxCheck.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("with the check off (no keys)", () => {
  it("sign-up works with no token and never calls Cloudflare", async () => {
    const fetchMock = cloudflareSays({ success: false });
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", ADULT));
    expect(res.status).toBe(201);
    expect(h.sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resend and forgot password work with no token and never call Cloudflare", async () => {
    const fetchMock = cloudflareSays({ success: false });
    install(UNCONFIRMED);
    expect((await resend(post("/api/v1/auth/resend-verification", { email: ADULT.email }))).status).toBe(200);
    expect(h.sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect((await forgotPassword(post("/api/v1/auth/forgot-password", { email: ADULT.email }))).status).toBe(200);
    expect(h.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("with the check on", () => {
  beforeEach(turnOn);

  it("sign-up with no token is refused before anything is created, mailed or counted against the inbox", async () => {
    const fetchMock = cloudflareSays(pass("signup"));
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", ADULT));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(TURNSTILE_REFUSED_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();
    expect(h.inboxCheck).not.toHaveBeenCalled();
  });

  it("sign-up with a good token goes through", async () => {
    const fetchMock = cloudflareSays(pass("signup"));
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", { ...ADULT, turnstile_token: TOKEN }));
    expect(res.status).toBe(201);
    const body = (fetchMock.mock.calls[0] as unknown as [string, { body: URLSearchParams }])[1].body;
    expect(body.get("response")).toBe(TOKEN);
    expect(body.get("remoteip")).toBe("9.9.9.9");
    expect(h.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it("sign-up refuses a token made for another form", async () => {
    cloudflareSays(pass("password_reset"));
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", { ...ADULT, turnstile_token: TOKEN }));
    expect(res.status).toBe(403);
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("a form mistake is reported before the token is spent", async () => {
    const fetchMock = cloudflareSays(pass("signup"));
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", { ...ADULT, password: "short", turnstile_token: TOKEN }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sign-up answers 503 when Cloudflare is down, and creates nothing", async () => {
    cloudflareSays({}, 500);
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", { ...ADULT, turnstile_token: TOKEN }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(TURNSTILE_UNAVAILABLE_MESSAGE);
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("resend my confirmation needs a token made for it", async () => {
    install(UNCONFIRMED);
    cloudflareSays(pass("resend_confirmation"));
    const refused = await resend(post("/api/v1/auth/resend-verification", { email: ADULT.email }));
    expect(refused.status).toBe(403);
    expect(h.inboxCheck).not.toHaveBeenCalled();
    expect(h.sendVerificationEmail).not.toHaveBeenCalled();

    const ok = await resend(post("/api/v1/auth/resend-verification", { email: ADULT.email, turnstile_token: TOKEN }));
    expect(ok.status).toBe(200);
    expect(h.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it("forgot password needs a token made for it", async () => {
    install();
    cloudflareSays(pass("password_reset"));
    const refused = await forgotPassword(post("/api/v1/auth/forgot-password", { email: ADULT.email }));
    expect(refused.status).toBe(403);
    expect(h.inboxCheck).not.toHaveBeenCalled();
    expect(h.service.auth.admin.generateLink).not.toHaveBeenCalled();

    const ok = await forgotPassword(post("/api/v1/auth/forgot-password", { email: ADULT.email, turnstile_token: TOKEN }));
    expect(ok.status).toBe(200);
    expect(h.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
  });

  it("report-only lets a request with no token through", async () => {
    vi.stubEnv("TURNSTILE_REPORT_ONLY", "all");
    cloudflareSays(pass("signup"));
    install(NEW_ACCOUNT);
    const res = await register(post("/api/v1/auth/register", ADULT));
    expect(res.status).toBe(201);
  });
});
