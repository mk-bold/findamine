import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type FakeAuthUser } from "./helpers/fake-db";

/** The social sign-in callback: who gets in, and what is left behind when nobody does. */

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import("./helpers/fake-db").createFakeDb>,
  user: null as unknown,
  signOut: vi.fn(),
  cookies: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...h.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => h.cookies.set(name, value),
    delete: (name: string) => h.cookies.delete(name),
  }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      exchangeCodeForSession: async () => {
        h.cookies.set("sb-ref-auth-token.0", "session");
        return h.user ? { data: { user: h.user }, error: null } : { data: null, error: { message: "bad code" } };
      },
      signOut: h.signOut,
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: async () => h.db.client }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET } from "@/app/api/auth/callback/route";

const PROVIDERS = ["google", "apple", "facebook", "linkedin_oidc"];

function person(provider: string, extra: Partial<FakeAuthUser> = {}): FakeAuthUser {
  const email = "ana@example.test";
  return {
    id: "auth-1",
    email,
    email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider },
    user_metadata: { full_name: "Ana Lima" },
    identities: [{ provider, identity_data: { email, email_verified: true } }],
    ...extra,
  };
}

async function callback(query = "code=c") {
  const res = await GET(new Request(`https://findamine.test/api/auth/callback?${query}`));
  return new URL(res.headers.get("location") as string);
}

function arrive(user: FakeAuthUser, users: Record<string, unknown>[] = []) {
  h.user = user;
  h.db = createFakeDb({ users }, [user]);
}

const signedIn = () => [...h.cookies.keys()].some((name) => name.startsWith("sb-"));

beforeEach(() => {
  vi.unstubAllEnvs();
  h.cookies.clear();
  h.signOut.mockReset().mockResolvedValue({ error: null });
});

describe("social sign-up switched off (the default)", () => {
  it.each(PROVIDERS)("%s: a new person gets no profile, no session and no leftover sign-in", async (provider) => {
    arrive(person(provider));
    const to = await callback("code=c&next=%2Fplay%2F1");
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("error")).toBe("social_signup_closed");
    expect(to.searchParams.get("next")).toBe("/play/1");
    expect(h.db.tables.users).toEqual([]);
    expect(signedIn()).toBe(false);
    // Nothing holds the address, so signing up with it by email works.
    expect(h.db.auth.has("auth-1")).toBe(false);
  });

  it.each(PROVIDERS)("%s: a returning person signs in as before", async (provider) => {
    arrive(person(provider), [{ id: "u1", auth_id: "auth-1", email: "ana@example.test", deleted_at: null }]);
    const to = await callback("code=c&next=%2Fplay%2F1");
    expect(to.pathname).toBe("/play/1");
    expect(signedIn()).toBe(true);
    expect(h.db.auth.has("auth-1")).toBe(true);
  });

  it.each([undefined, "", "0", "true"])("stays off for the value %s", async (value) => {
    if (value !== undefined) vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", value);
    arrive(person("google"));
    expect((await callback()).searchParams.get("error")).toBe("social_signup_closed");
    expect(h.db.tables.users).toEqual([]);
  });

  it("keeps a sign-in that also has an email and password", async () => {
    arrive(person("google", { identities: [{ provider: "email" }, { provider: "google" }] }));
    await callback();
    expect(signedIn()).toBe(false);
    expect(h.db.auth.has("auth-1")).toBe(true);
  });

  it("a failed profile read is an error, never a new person", async () => {
    arrive(person("google"), [{ id: "u1", auth_id: "auth-1", email: "ana@example.test", deleted_at: null }]);
    h.db.failures["users.select"] = "timeout";
    expect((await callback()).searchParams.get("error")).toBe("auth_callback_failed");
    expect(signedIn()).toBe(false);
    expect(h.db.auth.has("auth-1")).toBe(true);
    expect(h.db.tables.users).toHaveLength(1);
  });

  it("signs the browser out even when the auth service can't be reached", async () => {
    h.signOut.mockRejectedValue(new Error("fetch failed"));
    arrive(person("google"));
    await callback();
    expect(signedIn()).toBe(false);
  });

  it("does not let a closed account back in, and does not delete it", async () => {
    arrive(person("google"), [{ id: "u1", auth_id: "auth-1", email: "ana@example.test", deleted_at: "2026-12-01" }]);
    expect((await callback()).searchParams.get("error")).toBe("auth_callback_failed");
    expect(signedIn()).toBe(false);
    expect(h.db.tables.users).toHaveLength(1);
  });
});

describe("social sign-up switched on", () => {
  beforeEach(() => vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", "1"));

  it.each(PROVIDERS)("%s: a new person goes to the sign-up step, still with no profile", async (provider) => {
    arrive(person(provider));
    const to = await callback("code=c&next=%2Fplay%2F1");
    expect(to.pathname).toBe("/finish-signup");
    expect(to.searchParams.get("next")).toBe("/play/1");
    expect(h.db.tables.users).toEqual([]);
    expect(signedIn()).toBe(true);
  });

  it.each(PROVIDERS)("%s: a returning person goes straight on", async (provider) => {
    arrive(person(provider), [
      {
        id: "u1",
        auth_id: "auth-1",
        email: "ana@example.test",
        metadata: { oauth_provider: provider, signup_completed_at: "2026-12-30T00:00:00Z" },
      },
    ]);
    expect((await callback("code=c&next=%2Fplay%2F1")).pathname).toBe("/play/1");
  });

  it("an email account with a linked provider goes straight on", async () => {
    arrive(person("google", { app_metadata: { provider: "email", providers: ["email", "google"] } }), [
      { id: "u1", auth_id: "auth-1", email: "ana@example.test", metadata: { real_name: "Ana Lima" } },
    ]);
    expect((await callback("code=c&next=%2Fsettings")).pathname).toBe("/settings");
  });

  it("keeps the invite code from the sign-up page", async () => {
    arrive(person("google"));
    const to = await callback(`code=c&next=${encodeURIComponent("/finish-signup?ref=ABC123")}`);
    expect(to.pathname + to.search).toBe("/finish-signup?ref=ABC123");
  });

  const email = "ana@example.test";
  it.each([
    ["the provider did not verify it", { identities: [{ provider: "facebook", identity_data: { email, email_verified: false } }] }],
    ["the provider says nothing", { identities: [{ provider: "facebook", identity_data: { email } }] }],
    ["Supabase has not confirmed it", { email_confirmed_at: null }],
    ["the verified address is a different one", { identities: [{ provider: "google", identity_data: { email: "other@example.test", email_verified: true } }] }],
    ["there is none", { email: "" }],
    [
      "only the editable metadata claims it",
      {
        user_metadata: { email, email_verified: true },
        identities: [{ provider: "facebook", identity_data: { email, email_verified: false } }],
      },
    ],
  ])("refuses the address when %s", async (_why, extra) => {
    arrive(person("facebook", extra));
    expect((await callback()).searchParams.get("error")).toBe("social_email_unverified");
    expect(h.db.tables.users).toEqual([]);
    expect(signedIn()).toBe(false);
  });

  it.each([
    ["no sign-in of its own", null],
    ["another sign-in", "auth-9"],
  ])("never attaches to a row with the same address and %s", async (_what, auth_id) => {
    const row = { id: "u9", auth_id, email: "Ana@Example.test", role: "admin", deleted_at: null };
    arrive(person("google"), [row]);
    expect((await callback()).searchParams.get("error")).toBe("social_email_in_use");
    expect(h.db.tables.users).toEqual([row]);
    expect(signedIn()).toBe(false);
  });
});

describe("the owner's admin role", () => {
  const email = "mark.keith@gmail.com";
  const owner = person("google", { email, identities: [{ provider: "google", identity_data: { email, email_verified: true } }] });
  const row = { id: "u1", auth_id: "auth-1", email, role: "adult" };

  it("is given on sign-in to a finished account", async () => {
    arrive(owner, [{ ...row, metadata: {} }]);
    await callback();
    expect(h.db.tables.users[0].role).toBe("admin");
  });

  it("waits until the account is finished", async () => {
    arrive(owner, [{ ...row, metadata: { oauth_provider: "google" } }]);
    expect((await callback()).pathname).toBe("/finish-signup");
    expect(h.db.tables.users[0].role).toBe("adult");
  });

  it("is given to nobody else", async () => {
    arrive(person("google"), [{ ...row, email: "ana@example.test", metadata: {} }]);
    await callback();
    expect(h.db.tables.users[0].role).toBe("adult");
  });
});

it("an account from before the sign-up step is sent to it, whatever the setting", async () => {
  arrive(person("google"), [
    { id: "u1", auth_id: "auth-1", email: "ana@example.test", role: "adult", metadata: { oauth_provider: "google" } },
  ]);
  const to = await callback("code=c&next=%2Fplay%2F1");
  expect(to.pathname + to.search).toBe("/finish-signup?next=%2Fplay%2F1");
  expect(h.db.auth.has("auth-1")).toBe(true);
});

describe("where the callback sends people", () => {
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/%09/evil.example", "javascript:alert(1)"])(
    "never leaves the site for next=%s",
    async (next) => {
      arrive(person("google"), [{ id: "u1", auth_id: "auth-1", email: "ana@example.test", deleted_at: null }]);
      const to = await callback(`code=c&next=${next.includes("%") ? next : encodeURIComponent(next)}`);
      expect(to.origin).toBe("https://findamine.test");
      expect(to.pathname).toBe("/dashboard");
    }
  );
});
