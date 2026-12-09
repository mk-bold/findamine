import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * "Ways to sign in" in Settings: what the page is told to show, changing a
 * password with the current one, and signing out everywhere.
 *
 * With the setting off all three must do nothing. With it on, the password
 * route must try the current password before it sets a new one, use the
 * session's own address, and count every try.
 */

const h = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  auth: {
    getUser: vi.fn(),
    signInWithPassword: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(),
  },
  passwordCheck: vi.fn(async () => {}),
  authCheck: vi.fn(async () => {}),
  sendPasswordChangedEmail: vi.fn(),
  afterWork: [] as Array<Promise<unknown>>,
  order: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: h.auth }),
}));
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: h.getAuthUser,
}));
vi.mock("@/lib/utils/rate-limit", () => ({
  passwordChangeLimiter: { check: h.passwordCheck },
  authLimiter: { check: h.authCheck },
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/utils/run-after", () => ({
  runAfter: (_label: string, work: () => Promise<unknown>) => {
    h.afterWork.push(Promise.resolve().then(work));
  },
}));
vi.mock("@/lib/services/auth-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/auth-emails")>()),
  sendPasswordChangedEmail: h.sendPasswordChangedEmail,
}));

import { GET as methodsRoute } from "@/app/api/v1/auth/sign-in-methods/route";
import { POST as changeRoute } from "@/app/api/v1/auth/change-password/route";
import { POST as signOutRoute } from "@/app/api/v1/auth/sign-out-everywhere/route";
import { ApiError } from "@/lib/utils/api-auth";
import { PASSWORD_TOO_SHORT_MESSAGE } from "@/lib/auth/password-rules";
import {
  ADULT_MANAGED_PASSWORD_MESSAGE,
  SAME_PASSWORD_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  WRONG_CURRENT_PASSWORD_MESSAGE,
} from "@/lib/auth/sign-in-settings";

const SITE = "https://findamine.test";
const ROUTE_CONTEXT = { params: Promise.resolve({}) };
const EMAIL = "ana@example.test";
const CURRENT = "the-old-password";
const NEXT = "a-brand-new-password";
const GOOD = { current_password: CURRENT, new_password: NEXT };

function request(path: string, method: "GET" | "POST", body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${SITE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const methods = () => methodsRoute(request("/api/v1/auth/sign-in-methods", "GET"));
const change = (body: unknown = GOOD, headers?: Record<string, string>) =>
  changeRoute(request("/api/v1/auth/change-password", "POST", body, headers), ROUTE_CONTEXT);
const signOutEverywhere = (headers?: Record<string, string>) =>
  signOutRoute(request("/api/v1/auth/sign-out-everywhere", "POST", {}, headers), ROUTE_CONTEXT);

async function errorOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: string }).error;
}

function signedInAs(role: string, email = EMAIL) {
  h.getAuthUser.mockResolvedValue({ id: "u1", auth_id: "auth-1", role, display_name: "Ana", effective_band: null });
  h.auth.getUser.mockResolvedValue({ data: { user: { id: "auth-1", email } }, error: null });
}

beforeEach(() => {
  vi.stubEnv("FINDAMINE_SIGNIN_SETTINGS_ENABLED", "1");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  h.order.length = 0;
  h.afterWork.length = 0;
  h.getAuthUser.mockReset().mockResolvedValue(null);
  h.auth.getUser.mockReset().mockResolvedValue({ data: { user: null }, error: null });
  h.auth.signInWithPassword.mockReset().mockImplementation(async () => {
    h.order.push("try current password");
    return { data: { user: { id: "auth-1" }, session: {} }, error: null };
  });
  h.auth.updateUser.mockReset().mockImplementation(async () => {
    h.order.push("set new password");
    return { data: { user: { id: "auth-1" } }, error: null };
  });
  h.auth.signOut.mockReset().mockResolvedValue({ error: null });
  h.passwordCheck.mockReset().mockImplementation(async () => {
    h.order.push("count the try");
  });
  h.authCheck.mockReset().mockResolvedValue(undefined);
  h.sendPasswordChangedEmail.mockReset().mockResolvedValue({ success: true, id: "em_1" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("with the setting off", () => {
  beforeEach(() => {
    vi.stubEnv("FINDAMINE_SIGNIN_SETTINGS_ENABLED", "");
    signedInAs("adult");
  });

  it("tells the page to show nothing, without looking at the session", async () => {
    const res = await methods();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: false });
    expect(h.getAuthUser).not.toHaveBeenCalled();
  });

  it("answers 404 for a password change and touches nothing", async () => {
    const res = await change();
    expect(res.status).toBe(404);
    expect(h.passwordCheck).not.toHaveBeenCalled();
    expect(h.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("answers 404 for sign out everywhere and signs nobody out", async () => {
    const res = await signOutEverywhere();
    expect(res.status).toBe(404);
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("stays off for any value that is not exactly 1", async () => {
    for (const value of ["true", "on", "yes", "0", " 1"]) {
      vi.stubEnv("FINDAMINE_SIGNIN_SETTINGS_ENABLED", value);
      expect(await (await methods()).json()).toEqual({ enabled: false });
      expect((await change()).status).toBe(404);
    }
  });
});

describe("what the Settings page is told", () => {
  it("is 401 for someone signed out", async () => {
    expect((await methods()).status).toBe(401);
  });

  it("lets an adult and a teen change their own password", async () => {
    for (const role of ["adult", "teen", "parent", "teacher"]) {
      signedInAs(role);
      expect(await (await methods()).json()).toEqual({
        enabled: true,
        password: { can_change: true },
        email_code: { available: false },
        totp: { available: false },
      });
    }
  });

  it("does not offer a child a password change", async () => {
    signedInAs("child");
    expect(await (await methods()).json()).toEqual({
      enabled: true,
      password: { can_change: false },
      email_code: { available: false },
      totp: { available: false },
    });
  });

  it("lists the emailed code only when that setting is on too, and never for a child", async () => {
    vi.stubEnv("FINDAMINE_EMAIL_SIGNIN_ENABLED", "1");
    for (const role of ["adult", "teen", "parent", "teacher"]) {
      signedInAs(role);
      expect((await (await methods()).json()).email_code).toEqual({ available: true });
    }
    signedInAs("child");
    expect((await (await methods()).json()).email_code).toEqual({ available: false });

    vi.stubEnv("FINDAMINE_EMAIL_SIGNIN_ENABLED", "true");
    signedInAs("adult");
    expect((await (await methods()).json()).email_code).toEqual({ available: false });
  });
});

describe("changing a password", () => {
  it("tries the current password first, then sets the new one, and says so by email", async () => {
    signedInAs("adult");
    const res = await change();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ changed: true });

    expect(h.order).toEqual(["count the try", "try current password", "set new password"]);
    expect(h.auth.signInWithPassword).toHaveBeenCalledWith({ email: EMAIL, password: CURRENT });
    expect(h.auth.updateUser).toHaveBeenCalledWith({ password: NEXT });
    expect(h.passwordCheck).toHaveBeenCalledWith(expect.anything(), "u1");

    await Promise.all(h.afterWork);
    expect(h.sendPasswordChangedEmail).toHaveBeenCalledWith({ to: EMAIL, siteUrl: SITE });
  });

  it("uses the session's address, never one sent in the request", async () => {
    signedInAs("adult");
    await change({ ...GOOD, email: "someone-else@example.test" });
    expect(h.auth.signInWithPassword).toHaveBeenCalledWith({ email: EMAIL, password: CURRENT });
  });

  it("refuses a wrong current password and sets nothing", async () => {
    signedInAs("adult");
    h.auth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "invalid_credentials", status: 400 },
    });
    const res = await change();
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe(WRONG_CURRENT_PASSWORD_MESSAGE);
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    await Promise.all(h.afterWork);
    expect(h.sendPasswordChangedEmail).not.toHaveBeenCalled();
  });

  it("does not call a busy auth server a wrong password", async () => {
    signedInAs("adult");
    h.auth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { status: 503 } });
    const busy = await change();
    expect(busy.status).toBe(503);
    expect(await errorOf(busy)).not.toBe(WRONG_CURRENT_PASSWORD_MESSAGE);

    h.auth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { status: 429, code: "over_request_rate_limit" },
    });
    expect((await change()).status).toBe(429);
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("checks the form before it counts a try", async () => {
    signedInAs("adult");
    const cases: Array<[unknown, string]> = [
      [{ new_password: NEXT }, "Enter your current password."],
      [{ current_password: "", new_password: NEXT }, "Enter your current password."],
      [{ current_password: CURRENT, new_password: "too-short" }, PASSWORD_TOO_SHORT_MESSAGE],
      [{ current_password: CURRENT }, PASSWORD_TOO_SHORT_MESSAGE],
      [{ current_password: CURRENT, new_password: CURRENT }, SAME_PASSWORD_MESSAGE],
      ["not an object", "Enter your current password."],
    ];
    for (const [body, message] of cases) {
      const res = await change(body);
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toBe(message);
    }
    expect(h.passwordCheck).not.toHaveBeenCalled();
    expect(h.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("stops before trying the password once the tries are used up", async () => {
    signedInAs("adult");
    h.passwordCheck.mockRejectedValue(new ApiError(429, "Too many attempts. Please try again in about 5 minutes."));
    const res = await change();
    expect(res.status).toBe(429);
    expect(h.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("is closed to a child account, and that costs no try", async () => {
    signedInAs("child");
    const res = await change();
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toBe(ADULT_MANAGED_PASSWORD_MESSAGE);
    expect(h.passwordCheck).not.toHaveBeenCalled();
    expect(h.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("is 401 when signed out, or when the auth server no longer knows the session", async () => {
    expect((await change()).status).toBe(401);

    signedInAs("adult");
    h.auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 403, code: "session_not_found" } });
    expect((await change()).status).toBe(401);

    // The cookie belongs to a different account than the profile that was loaded.
    h.auth.getUser.mockResolvedValue({ data: { user: { id: "auth-2", email: EMAIL } }, error: null });
    expect((await change()).status).toBe(401);

    expect(h.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("sets nothing if the sign-in came back as a different account", async () => {
    signedInAs("adult");
    h.auth.signInWithPassword.mockResolvedValue({ data: { user: { id: "auth-2" }, session: {} }, error: null });
    expect((await change()).status).toBe(401);
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it("passes on the auth server's reasons for refusing the new password", async () => {
    signedInAs("adult");
    h.auth.updateUser.mockResolvedValue({ data: { user: null }, error: { code: "weak_password", status: 422 } });
    const weak = await change();
    expect(weak.status).toBe(400);
    expect(await errorOf(weak)).toBe(WEAK_PASSWORD_MESSAGE);

    h.auth.updateUser.mockResolvedValue({ data: { user: null }, error: { code: "same_password", status: 422 } });
    const same = await change();
    expect(same.status).toBe(400);
    expect(await errorOf(same)).toBe(SAME_PASSWORD_MESSAGE);

    h.auth.updateUser.mockResolvedValue({ data: { user: null }, error: { status: 500 } });
    expect((await change()).status).toBe(503);

    await Promise.all(h.afterWork);
    expect(h.sendPasswordChangedEmail).not.toHaveBeenCalled();
  });

  it("sends no email to an account that has no inbox", async () => {
    signedInAs("teen", "sam_1765000000000@child.findamine.app");
    expect((await change()).status).toBe(200);
    await Promise.all(h.afterWork);
    expect(h.sendPasswordChangedEmail).not.toHaveBeenCalled();
  });

  it("still succeeds when the email cannot be sent", async () => {
    signedInAs("adult");
    h.sendPasswordChangedEmail.mockResolvedValue({ success: false, error: "provider down" });
    expect((await change()).status).toBe(200);
    await Promise.all(h.afterWork);
  });

  it("turns away another site, and a caller that sends a token instead of the cookie", async () => {
    signedInAs("adult");
    expect((await change(GOOD, { origin: "https://evil.example" })).status).toBe(403);
    expect((await change(GOOD, { authorization: "Bearer abc" })).status).toBe(400);
    expect((await change(GOOD, { origin: SITE })).status).toBe(200);
    expect(h.auth.signInWithPassword).toHaveBeenCalledTimes(1);
  });
});

describe("sign out everywhere", () => {
  it("ends every session and counts the request against the account", async () => {
    signedInAs("adult");
    const res = await signOutEverywhere();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ signed_out: true });
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(h.authCheck).toHaveBeenCalledWith(expect.anything(), "auth-1");
  });

  it("works for a child account, and does not depend on the account's status", async () => {
    signedInAs("child");
    h.getAuthUser.mockResolvedValue(null); // what a suspended account gets
    expect((await signOutEverywhere()).status).toBe(200);
    expect(h.getAuthUser).not.toHaveBeenCalled();
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("is 401 with no session", async () => {
    expect((await signOutEverywhere()).status).toBe(401);
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });

  it("says so when the auth server could not do it", async () => {
    signedInAs("adult");
    h.auth.signOut.mockResolvedValue({ error: { status: 500 } });
    expect((await signOutEverywhere()).status).toBe(503);
  });

  it("turns away another site, and a caller that sends a token instead of the cookie", async () => {
    signedInAs("adult");
    expect((await signOutEverywhere({ origin: "https://evil.example" })).status).toBe(403);
    expect((await signOutEverywhere({ authorization: "Bearer abc" })).status).toBe(400);
    expect(h.auth.signOut).not.toHaveBeenCalled();
  });
});
