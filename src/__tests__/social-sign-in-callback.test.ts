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
