import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * sendEmailSignIn: who gets a sign-in code, and what is in the email.
 *
 * The rule that matters most: Supabase would make a new account if asked for
 * a magic link for an address it does not know. So no token is ever asked for
 * unless an account was found first, and only for the address on that account.
 */

type Result = { data: unknown; error: unknown };

const h = vi.hoisted(() => ({
  profile: null as unknown,
  filters: [] as Array<[string, ...unknown[]]>,
  getUserById: vi.fn(),
  generateLink: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "ilike", "is", "order", "limit"]) {
        q[m] = (...args: unknown[]) => {
          h.filters.push([`${table}.${m}`, ...args]);
          return q;
        };
      }
      q.maybeSingle = async (): Promise<Result> => ({ data: h.profile, error: null });
      return q;
    },
    auth: { admin: { getUserById: h.getUserById, generateLink: h.generateLink } },
  }),
}));
vi.mock("@/lib/services/email", () => ({ sendEmail: h.sendEmail }));

import { sendEmailSignIn } from "@/lib/services/email-sign-in";

const SITE = "https://findamine.test";
const AUTH_ID = "11111111-2222-3333-4444-555555555555";
const ASK = { email: "ana@example.test", siteUrl: SITE, next: "/dashboard", fromApp: false };

function account(over: Record<string, unknown> = {}) {
  h.profile = { auth_id: AUTH_ID, role: "adult", status: "active", display_name: "Ana", ...over };
}

function authUser(over: Record<string, unknown> = {}) {
  h.getUserById.mockResolvedValue({
    data: { user: { id: AUTH_ID, email: "ana@example.test", email_confirmed_at: "2026-10-01T00:00:00Z", ...over } },
    error: null,
  });
}

function token(userId = AUTH_ID, code = "482913") {
  h.generateLink.mockResolvedValue({
    data: { user: { id: userId }, properties: { hashed_token: "hash-abc", email_otp: code } },
    error: null,
  });
}

function sentMail(): { to: string; subject: string; html: string } {
  expect(h.sendEmail).toHaveBeenCalledTimes(1);
  return h.sendEmail.mock.calls[0][0] as { to: string; subject: string; html: string };
}

function linkIn(html: string): URL {
  const href = /href="([^"]+)"/.exec(html)?.[1] ?? "";
  return new URL(href.replace(/&amp;/g, "&"));
}

beforeEach(() => {
  h.profile = null;
  h.filters.length = 0;
  h.getUserById.mockReset();
  h.generateLink.mockReset();
  h.sendEmail.mockReset().mockResolvedValue({ success: true, id: "em_1" });
});

describe("who gets nothing", () => {
  it("an address with no account: no token is asked for, so no account can be made", async () => {
    expect(await sendEmailSignIn(ASK)).toBe("no_account");
    expect(h.getUserById).not.toHaveBeenCalled();
    expect(h.generateLink).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("looks the account up by the address, ignoring case and removed accounts", async () => {
    await sendEmailSignIn({ ...ASK, email: "an_a%@example.test" });
    expect(h.filters).toContainEqual(["users.ilike", "email", "an\\_a\\%@example.test"]);
    expect(h.filters).toContainEqual(["users.is", "deleted_at", null]);
  });

  it("a child's account", async () => {
    account({ role: "child" });
    expect(await sendEmailSignIn(ASK)).toBe("child");
    expect(h.getUserById).not.toHaveBeenCalled();
    expect(h.generateLink).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("an account that is suspended, banned, inactive or waiting for a parent's consent", async () => {
    for (const status of ["suspended", "banned", "inactive", "pending_consent"]) {
      account({ status });
      expect(await sendEmailSignIn(ASK)).toBe("blocked");
    }
    expect(h.generateLink).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("an account whose address is a made-up one nobody reads", async () => {
    account({ role: "teen" });
    authUser({ email: "sam_1765000000000@child.findamine.app" });
    expect(await sendEmailSignIn(ASK)).toBe("no_inbox");
    expect(h.generateLink).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("an account whose sign-in record is missing", async () => {
    account();
    h.getUserById.mockResolvedValue({ data: { user: null }, error: { message: "User not found" } });
    expect(await sendEmailSignIn(ASK)).toBe("no_account");
    expect(h.generateLink).not.toHaveBeenCalled();
  });

  it("a token that came back for a different account", async () => {
    account();
    authUser();
    token("99999999-2222-3333-4444-555555555555");
    expect(await sendEmailSignIn(ASK)).toBe("account_changed");
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("when the token could not be made", async () => {
    account();
    authUser();
    h.generateLink.mockResolvedValue({ data: { user: null, properties: null }, error: { message: "boom" } });
    expect(await sendEmailSignIn(ASK)).toBe("link_failed");
    expect(h.sendEmail).not.toHaveBeenCalled();
  });
});

describe("a confirmed account", () => {
  beforeEach(() => {
    account();
    authUser();
    token();
  });

  it("gets a code and a sign-in link, made for the address on the account", async () => {
    // Typed in another case than the stored one.
    authUser({ email: "Ana@Example.test" });
    expect(await sendEmailSignIn(ASK)).toBe("sent");
    expect(h.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "Ana@Example.test" });

    const mail = sentMail();
    expect(mail.to).toBe("Ana@Example.test");
    expect(mail.subject).toBe("Your findamine sign-in code");
    // The code is not in the subject, where a lock screen would show it.
    expect(mail.subject).not.toContain("482913");
    expect(mail.html).toContain("482913");
    // The code comes before the button.
    expect(mail.html.indexOf("482913")).toBeLessThan(mail.html.indexOf("Sign in to findamine"));

    const link = linkIn(mail.html);
    expect(link.origin + link.pathname).toBe(`${SITE}/api/auth/confirm`);
    expect(Object.fromEntries(link.searchParams)).toEqual({
      token_hash: "hash-abc",
      type: "magiclink",
      next: "/dashboard",
      uid: AUTH_ID,
      intent: "signin",
    });
  });

  it("carries where to land and the phone-app mark", async () => {
    await sendEmailSignIn({ ...ASK, next: "/hunts/join?code=ABC", fromApp: true });
    const link = linkIn(sentMail().html);
    expect(link.searchParams.get("next")).toBe("/hunts/join?code=ABC");
    expect(link.searchParams.get("app")).toBe("1");
    expect(link.searchParams.get("intent")).toBe("signin");
  });

  it("leaves out a code that is not plain digits, and still sends the link", async () => {
    token(AUTH_ID, "<b>12</b>");
    expect(await sendEmailSignIn(ASK)).toBe("sent");
    const mail = sentMail();
    expect(mail.html).not.toContain("<b>12</b>");
    expect(mail.html).not.toContain("Your sign-in code:");
    expect(mail.html).toContain("Use the button below to sign in.");
  });

  it("reports an email that could not be sent", async () => {
    h.sendEmail.mockResolvedValue({ success: false, error: "provider down" });
    expect(await sendEmailSignIn(ASK)).toBe("email_failed");
  });
});

describe("an account whose address was never confirmed", () => {
  it("gets the confirmation email instead, since using the code confirms the address", async () => {
    account();
    authUser({ email_confirmed_at: null });
    token();
    expect(await sendEmailSignIn({ ...ASK, next: "/hunts/join?code=ABC" })).toBe("sent_confirmation");

    const mail = sentMail();
    expect(mail.subject).toBe("Confirm your findamine account");
    expect(mail.html).toContain("482913");
    const link = linkIn(mail.html);
    expect(link.searchParams.get("type")).toBe("magiclink");
    expect(link.searchParams.get("next")).toBe("/hunts/join?code=ABC");
    // A confirmation link, with the confirmation page's words.
    expect(link.searchParams.has("intent")).toBe(false);
  });
});
