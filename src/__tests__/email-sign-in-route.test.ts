import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * POST /api/v1/auth/email-sign-in: "Email me a sign-in code".
 *
 * The route answers before any account is looked up, so the sending is a
 * separate piece (tested in email-sign-in-service.test.ts) and is replaced
 * here. What matters in this file: the switch, the order of the checks, and
 * that the answer never depends on who has an account.
 */

const h = vi.hoisted(() => ({
  order: [] as string[],
  botGuard: vi.fn(),
  ipCheck: vi.fn(),
  inboxCheck: vi.fn(),
  requireHuman: vi.fn(),
  sendEmailSignIn: vi.fn(),
  after: [] as Array<() => Promise<unknown>>,
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// The route itself must never open the database.
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => {
    throw new Error("the route opened the database");
  },
  createSupabaseServerClient: async () => {
    throw new Error("the route opened the database");
  },
}));
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: h.botGuard }));
vi.mock("@/lib/utils/rate-limit", () => ({
  authEmailIpLimiter: { check: h.ipCheck },
  authEmailLimiter: { checkKey: h.inboxCheck },
  emailRateLimitKey: (email: string) => `key(${email})`,
  getClientIp: () => "203.0.113.9",
}));
vi.mock("@/lib/bot/turnstile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/bot/turnstile")>()),
  requireHuman: h.requireHuman,
}));
vi.mock("@/lib/services/email-sign-in", () => ({ sendEmailSignIn: h.sendEmailSignIn }));
vi.mock("@/lib/utils/logger", () => ({ logger: h.logger }));
vi.mock("@/lib/utils/run-after", () => ({
  runAfter: (_label: string, work: () => Promise<unknown>) => {
    h.after.push(work);
  },
}));

import { POST as route } from "@/app/api/v1/auth/email-sign-in/route";
import { ApiError } from "@/lib/utils/api-auth";

const SITE = "https://findamine.test";
const ROUTE_CONTEXT = { params: Promise.resolve({}) };
const IPHONE_APP =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 FindamineApp/1";
const GENERIC = { message: "If there is an account for that address, a sign-in code is on its way." };

function ask(body: unknown, headers: Record<string, string> = {}) {
  return route(
    new NextRequest(`${SITE}/api/v1/auth/email-sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: SITE, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    ROUTE_CONTEXT
  );
}

async function errorOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: string }).error;
}

/** Run what the route left for after the response. */
async function afterTheAnswer() {
  for (const work of h.after.splice(0)) await work();
}

beforeEach(() => {
  vi.stubEnv("FINDAMINE_EMAIL_SIGNIN_ENABLED", "1");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  h.order.length = 0;
  h.after.length = 0;
  h.botGuard.mockReset().mockResolvedValue(null);
  h.ipCheck.mockReset().mockImplementation(async () => void h.order.push("address limit"));
  h.requireHuman.mockReset().mockImplementation(async () => void h.order.push("person check"));
  h.inboxCheck.mockReset().mockImplementation(async () => void h.order.push("inbox limit"));
  h.sendEmailSignIn.mockReset().mockImplementation(async () => {
    h.order.push("look up and send");
    return "sent";
  });
  for (const fn of Object.values(h.logger)) fn.mockReset();
});

describe("with the setting off", () => {
  it("answers 404 and does nothing, for any value but exactly 1", async () => {
    for (const value of ["", "true", "on", "yes", "0", " 1"]) {
      vi.stubEnv("FINDAMINE_EMAIL_SIGNIN_ENABLED", value);
      const res = await ask({ email: "ana@example.test" });
      expect(res.status).toBe(404);
    }
    expect(h.botGuard).not.toHaveBeenCalled();
    expect(h.ipCheck).not.toHaveBeenCalled();
    expect(h.inboxCheck).not.toHaveBeenCalled();
    expect(h.after).toHaveLength(0);
  });
});

describe("asking for a sign-in code", () => {
  it("checks in order, answers, and only then looks anyone up", async () => {
    const res = await ask({ email: "  Ana@Example.test ", turnstile_token: "tok" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(GENERIC);

    // Nothing was looked up or sent before the answer.
    expect(h.order).toEqual(["address limit", "person check", "inbox limit"]);
    expect(h.sendEmailSignIn).not.toHaveBeenCalled();

    await afterTheAnswer();
    expect(h.order).toEqual(["address limit", "person check", "inbox limit", "look up and send"]);
    expect(h.sendEmailSignIn).toHaveBeenCalledWith({
      email: "ana@example.test",
      siteUrl: SITE,
      next: "/dashboard",
      fromApp: false,
    });
    expect(h.requireHuman).toHaveBeenCalledWith(expect.anything(), "tok", "email_sign_in");
    expect(h.inboxCheck).toHaveBeenCalledWith("signin:key(ana@example.test)");
  });

  it("says the same thing whatever happened to the email", async () => {
    for (const outcome of ["sent", "sent_confirmation", "no_account", "child", "blocked", "no_inbox", "email_failed"]) {
      h.sendEmailSignIn.mockResolvedValueOnce(outcome);
      const res = await ask({ email: "ana@example.test" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(GENERIC);
      await afterTheAnswer();
    }
  });

  it("logs what happened, without the address", async () => {
    h.sendEmailSignIn.mockResolvedValueOnce("no_account");
    await ask({ email: "ana@example.test" });
    await afterTheAnswer();
    expect(h.logger.info).toHaveBeenCalledWith("auth.email_sign_in", { outcome: "no_account", fromApp: false });

    h.sendEmailSignIn.mockResolvedValueOnce("email_failed");
    await ask({ email: "ana@example.test" });
    await afterTheAnswer();
    expect(h.logger.error).toHaveBeenCalledWith("auth.email_sign_in", { outcome: "email_failed", fromApp: false });

    expect(JSON.stringify([h.logger.info.mock.calls, h.logger.error.mock.calls])).not.toContain("ana@");
  });

  it("carries a same-site next and drops any other", async () => {
    await ask({ email: "ana@example.test", next: "/hunts/join?code=ABC" });
    await ask({ email: "ana@example.test", next: "//evil.example/x" });
    await ask({ email: "ana@example.test", next: "https://evil.example" });
    await ask({ email: "ana@example.test", next: 7 });
    await afterTheAnswer();
    expect(h.sendEmailSignIn.mock.calls.map(([request]) => (request as { next: string }).next)).toEqual([
      "/hunts/join?code=ABC",
      "/dashboard",
      "/dashboard",
      "/dashboard",
    ]);
  });

  it("marks a request from the phone app", async () => {
    await ask({ email: "ana@example.test" }, { "user-agent": IPHONE_APP });
    await afterTheAnswer();
    expect(h.sendEmailSignIn).toHaveBeenCalledWith(expect.objectContaining({ fromApp: true }));
  });
});

describe("what stops a request", () => {
  it("a missing or malformed address costs nothing", async () => {
    for (const body of [{}, { email: "" }, { email: "not-an-address" }, { email: 12 }, "not json"]) {
      const res = await ask(body);
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toBe("Enter your email address.");
    }
    expect(h.requireHuman).not.toHaveBeenCalled();
    expect(h.inboxCheck).not.toHaveBeenCalled();
    expect(h.after).toHaveLength(0);
  });

  it("failing the person check uses up none of the inbox's emails", async () => {
    h.requireHuman.mockRejectedValue(new ApiError(403, "We couldn't confirm you're a person."));
    const res = await ask({ email: "ana@example.test" });
    expect(res.status).toBe(403);
    expect(h.inboxCheck).not.toHaveBeenCalled();
    expect(h.after).toHaveLength(0);
  });

  it("the inbox limit stops the fourth email", async () => {
    h.inboxCheck.mockRejectedValue(new ApiError(429, "Too many requests. Please try again in about 12 minutes."));
    const res = await ask({ email: "ana@example.test" });
    expect(res.status).toBe(429);
    expect(h.after).toHaveLength(0);
  });

  it("the address limit comes before anything is read", async () => {
    h.ipCheck.mockRejectedValue(new ApiError(429, "Too many requests."));
    const res = await ask({ email: "ana@example.test" });
    expect(res.status).toBe(429);
    expect(h.requireHuman).not.toHaveBeenCalled();
  });

  it("the bot guard's answer is passed straight back", async () => {
    h.botGuard.mockResolvedValue(Response.json({ error: "Forbidden" }, { status: 403 }));
    const res = await ask({ email: "ana@example.test" });
    expect(res.status).toBe(403);
    expect(h.ipCheck).not.toHaveBeenCalled();
    expect(h.after).toHaveLength(0);
  });

  it("another site's page cannot ask", async () => {
    const res = await ask({ email: "ana@example.test" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(h.botGuard).not.toHaveBeenCalled();
    expect(h.after).toHaveLength(0);
  });
});
