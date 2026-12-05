import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * General app feedback (migration 095): the public API, its limits and its
 * graceful "not ready" answer before the table exists, the admin list, the
 * table's RLS shape, and the entry points that lead to /feedback.
 */

const h = vi.hoisted(() => ({
  after: [] as (() => unknown)[],
  user: null as null | { id: string; auth_id: string; role: string; display_name: string; effective_band: string | null },
  anonKeys: [] as string[],
  userChecks: [] as (string | null | undefined)[],
  limited: false,
  missingTable: false,
}));
type SentEmail = { to: string; subject: string; html: string };
const sendEmail = vi.hoisted(() =>
  vi.fn<(email: SentEmail) => Promise<{ success: boolean; error?: string }>>(async () => ({ success: true }))
);

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  // Stand in for a database where migration 095 has not run yet.
  const client = () => {
    const c = m.current().client;
    if (!h.missingTable) return c;
    return {
      ...c,
      from: (table: string) => {
        if (table !== "app_feedback") return c.from(table);
        const missing = { data: null, error: { code: "PGRST205", message: "Could not find the table" } };
        const chain: Record<string, unknown> = {};
        for (const k of ["insert", "update", "select", "eq", "order", "limit", "maybeSingle", "single"]) {
          chain[k] = () => chain;
        }
        chain.then = (resolve: (v: unknown) => unknown) => resolve(missing);
        return chain;
      },
    };
  };
  return { createSupabaseServiceClient: async () => client(), createSupabaseServerClient: async () => client() };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", async (importOriginal) => {
  const { ApiError } = await import("@/lib/utils/api-auth");
  const deny = () => {
    if (h.limited) throw new ApiError(429, "Too many attempts. Please try again in about an hour.");
  };
  return {
    ...(await importOriginal<typeof import("@/lib/utils/rate-limit")>()),
    appFeedbackLimiter: {
      check: async (_req: unknown, userId?: string | null) => {
        h.userChecks.push(userId);
        deny();
      },
      checkKey: async () => deny(),
    },
    appFeedbackAnonLimiter: {
      check: async () => deny(),
      checkKey: async (key: string) => {
        h.anonKeys.push(key);
        deny();
      },
    },
  };
});
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    h.after.push(fn);
  },
}));
vi.mock("@/lib/services/email", () => ({ sendEmail }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }), usePathname: () => "/dashboard/hunts" }));

beforeAll(() => {
  for (const name of ["UPSTASH_REDIS_KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"]) vi.stubEnv(name, "");
});

import { POST as submit } from "@/app/api/v1/app-feedback/route";
import { GET as adminList } from "@/app/api/v1/admin/app-feedback/route";
import { POST as adminSetStatus } from "@/app/api/v1/admin/app-feedback/[id]/route";
import {
  FEEDBACK_NOT_READY,
  buildBrokenAlertEmail,
  cleanPath,
  deploymentCommit,
  feedbackHref,
  mayOfferContact,
  validateAppFeedback,
} from "@/lib/feedback/app-feedback";
import { CONTACT_EMAIL } from "@/lib/constants/legal";
import LegalLinks from "@/components/legal/legal-links";
import { LoadError } from "@/components/ui/load-error";
import { FeedbackButton } from "@/components/layout/top-bar";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { profileLinksFor } from "@/components/layout/nav-links";
import NotFound from "@/app/not-found";

const ADULT = "a0000000-0000-4000-8000-000000000001";
const CHILD = "a0000000-0000-4000-8000-000000000002";
const ADMIN = "a0000000-0000-4000-8000-000000000003";
const HUNT = "b0000000-0000-4000-8000-000000000001";
const ITEM = "c0000000-0000-4000-8000-000000000001";

const MESSAGE = "SECRET-WORDS the map froze on stop 3";

function seed(extra: Record<string, Row[]> = {}): SupabaseDouble {
  return installDouble({
    users: [
      { id: ADULT, role: "adult", email: "adult@example.com", date_of_birth: null, deleted_at: null },
      { id: CHILD, role: "child", email: null, date_of_birth: null, deleted_at: null },
      { id: ADMIN, role: "admin", email: "admin@example.com", deleted_at: null },
    ],
    hunts: [{ id: HUNT, title: "Mill Hunt", deleted_at: null }],
    app_feedback: [],
    audit_log: [],
    ...extra,
  });
}

const signIn = (id: string, role: string, band: string | null = null) => {
  h.user = { id, auth_id: `auth-${id}`, role, display_name: "Player", effective_band: band };
};

function req(url: string, body?: unknown, headers: Record<string, string> = {}, method = "POST"): NextRequest {
  return new NextRequest(`http://localhost:3000${url}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": "203.0.113.7",
      "user-agent": "Mozilla/5.0 (iPhone) FindamineApp/1",
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
const post = (body: unknown, headers: Record<string, string> = {}) => submit(req("/api/v1/app-feedback", body, headers));

const rows = (db: SupabaseDouble) => db.table("app_feedback");

beforeEach(() => {
  h.after = [];
  h.user = null;
  h.anonKeys = [];
  h.userChecks = [];
  h.limited = false;
  h.missingTable = false;
  sendEmail.mockClear();
  sendEmail.mockImplementation(async () => ({ success: true }));
});

describe("validateAppFeedback", () => {
  it("accepts optional known topics, deduplicates them, and rejects unknown values", () => {
    expect(validateAppFeedback({ type: "idea", message: "hi", topics: ["clues", "clues", "enjoyment"] })).toMatchObject({ ok: true, value: { topics: ["clues", "enjoyment"] } });
    expect(validateAppFeedback({ type: "idea", message: "hi", topics: ["unknown"] }).ok).toBe(false);
    expect(validateAppFeedback({ type: "idea", message: "hi", topics: "clues" }).ok).toBe(false);
  });
  it("accepts the four form types and refuses anything else", () => {
    for (const type of ["broken", "idea", "question", "other"]) {
      expect(validateAppFeedback({ type, message: "hi" }).ok).toBe(true);
    }
    expect(validateAppFeedback({ type: "spam", message: "hi" })).toEqual({ ok: false, error: "Pick what kind of feedback this is." });
  });

  it("needs a message, and not a huge one", () => {
    expect(validateAppFeedback({ type: "idea", message: "   " }).ok).toBe(false);
    expect(validateAppFeedback({ type: "idea", message: "x".repeat(2001) }).ok).toBe(false);
    expect(validateAppFeedback({ type: "idea", message: "x".repeat(2000) }).ok).toBe(true);
  });

  it("checks a hunt rating's thumbs and hunt id", () => {
    expect(validateAppFeedback({ type: "hunt_rating", rating: "up", hunt_id: HUNT })).toMatchObject({ ok: true, value: { rating: 1 } });
    expect(validateAppFeedback({ type: "hunt_rating", rating: -1, hunt_id: HUNT })).toMatchObject({ ok: true, value: { rating: -1 } });
    expect(validateAppFeedback({ type: "hunt_rating", rating: 5, hunt_id: HUNT }).ok).toBe(false);
    expect(validateAppFeedback({ type: "hunt_rating", rating: 1, hunt_id: "nope" }).ok).toBe(false);
    expect(validateAppFeedback({ type: "hunt_rating", rating: 1, hunt_id: HUNT, message: "x".repeat(501) }).ok).toBe(false);
  });

  it("keeps only the path of a page, never its query or hash", () => {
    expect(cleanPath("/reset-password?code=SECRET#x")).toBe("/reset-password");
    expect(cleanPath("//evil.example/x")).toBeNull();
    expect(cleanPath("https://evil.example")).toBeNull();
    expect(cleanPath("/a b")).toBeNull();
    expect(feedbackHref({ type: "broken", from: "/play/1?x=2" })).toBe("/feedback?type=broken&from=%2Fplay%2F1");
    expect(feedbackHref({ from: "/feedback" })).toBe("/feedback");
  });

  it("reads the deployed commit only when it looks like one", () => {
    expect(deploymentCommit({ VERCEL_GIT_COMMIT_SHA: "abcdef1234567890" })).toBe("abcdef123456");
    expect(deploymentCommit({ NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "c4ec369" })).toBe("c4ec369");
    expect(deploymentCommit({ VERCEL_GIT_COMMIT_SHA: "<script>" })).toBeNull();
    expect(deploymentCommit({})).toBeNull();
  });
});

describe("mayOfferContact (never ask a child for contact)", () => {
  it("is off when signed out and for child accounts and the two younger bands", () => {
    expect(mayOfferContact(null)).toBe(false);
    expect(mayOfferContact({ role: "child" })).toBe(false);
    expect(mayOfferContact({ role: "teen", effective_band: "primary" })).toBe(false);
    expect(mayOfferContact({ role: "adult", effective_band: "intermediate" })).toBe(false);
  });

  it("is off when the date of birth says under 13", () => {
    const twelve = new Date(Date.now() - 12 * 365.25 * 86_400_000).toISOString().slice(0, 10);
    expect(mayOfferContact({ role: "teen", date_of_birth: twelve })).toBe(false);
  });

  it("is on for teens and adults", () => {
    expect(mayOfferContact({ role: "teen", effective_band: "teen" })).toBe(true);
    expect(mayOfferContact({ role: "parent", effective_band: "adult" })).toBe(true);
    expect(mayOfferContact({ role: "teacher" })).toBe(true);
  });
});

describe("POST /api/v1/app-feedback", () => {
  it("takes feedback from a signed-out visitor, with non-personal context", async () => {
    const db = seed();
    const res = await post({ type: "idea", message: "More hunts!", path: "/browse?q=park", platform: "ios", app_version: "1.2 (5)+web.abc" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ received: true });
    const [row] = rows(db);
    expect(row).toMatchObject({ kind: "idea", message: "More hunts!", user_id: null, contact_ok: false, status: "new" });
    expect(row.context).toMatchObject({ path: "/browse", platform: "ios", in_app: true, app_version: "1.2 (5)+web.abc", role: null });
    expect((row.context as Row).user_agent).toContain("FindamineApp/1");
    expect(JSON.stringify(row.context)).not.toContain("203.0.113.7");
  });

  it("rate limits signed-out visitors per hashed IP, never the raw address", async () => {
    seed();
    await post({ type: "idea", message: "hi" });
    expect(h.anonKeys).toHaveLength(1);
    expect(h.anonKeys[0]).toMatch(/^app-feedback:[0-9a-f]{32}$/);
    expect(h.anonKeys[0]).not.toContain("203.0.113.7");
    h.limited = true;
    const res = await post({ type: "idea", message: "hi" });
    expect(res.status).toBe(429);
  });

  it("stores selected topics with the feedback", async () => {
    const db = seed();
    const res = await post({ type: "idea", message: "Loved the clues", topics: ["clues", "enjoyment"] });
    expect(res.status).toBe(201);
    expect(rows(db)[0].context).toMatchObject({ topics: ["clues", "enjoyment"] });
  });

  it("rate limits a signed-in person by their account", async () => {
    seed();
    signIn(ADULT, "adult", "adult");
    await post({ type: "idea", message: "hi" });
    expect(h.userChecks).toEqual([ADULT]);
    expect(h.anonKeys).toEqual([]);
  });

  it("refuses a bad body with a plain message", async () => {
    seed();
    expect((await post("not json")).status).toBe(400);
    const res = await post({ type: "broken", message: "" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Please tell us a little about it.");
  });

  it("refuses a request from an untrusted site", async () => {
    seed();
    const res = await post({ type: "idea", message: "hi" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("a filled honeypot gets the same reply and stores nothing", async () => {
    const db = seed();
    const res = await post({ type: "idea", message: "hi", website: "https://spam.example" });
    expect(res.status).toBe(201);
    expect(rows(db)).toHaveLength(0);
  });

  it("keeps 'You can contact me' for an adult, and drops it for a child", async () => {
    const db = seed();
    signIn(ADULT, "adult", "adult");
    await post({ type: "question", message: "How do teams work?", contact_ok: true });
    signIn(CHILD, "child", "intermediate");
    await post({ type: "question", message: "Can I make a hunt?", contact_ok: true });
    expect(rows(db).map((r) => [r.user_id, r.contact_ok])).toEqual([
      [ADULT, true],
      [CHILD, false],
    ]);
  });

  it("needs a sign-in for a hunt rating and stores the thumbs", async () => {
    const db = seed();
    expect((await post({ type: "hunt_rating", rating: "up", hunt_id: HUNT })).status).toBe(401);
    signIn(CHILD, "child");
    expect((await post({ type: "hunt_rating", rating: "down", hunt_id: HUNT, message: "Too long" })).status).toBe(201);
    expect(rows(db)[0]).toMatchObject({ kind: "hunt_rating", rating: -1, hunt_id: HUNT, message: "Too long", contact_ok: false });
  });

  it("answers with a clear message until the table exists", async () => {
    seed();
    h.missingTable = true;
    const res = await post({ type: "broken", message: MESSAGE });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(FEEDBACK_NOT_READY);
    expect(FEEDBACK_NOT_READY).toContain(CONTACT_EMAIL);
    expect(h.after).toHaveLength(0);
  });

  it("emails support about a broken item: where it happened, never who or what they wrote", async () => {
    seed();
    signIn(ADULT, "adult");
    await post({ type: "broken", message: MESSAGE, path: "/play/x", platform: "android" });
    expect(h.after).toHaveLength(1);
    await h.after[0]();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const email = sendEmail.mock.calls[0][0];
    expect(email.to).toBe(CONTACT_EMAIL);
    expect(email.html).toContain("/play/x");
    expect(email.html).toContain("App (android)");
    expect(email.html).not.toContain("SECRET-WORDS");
    expect(email.html).not.toContain("adult@example.com");
  });

  it("sends no email for ideas, questions or ratings", async () => {
    seed();
    signIn(ADULT, "adult");
    await post({ type: "idea", message: "hi" });
    await post({ type: "hunt_rating", rating: 1, hunt_id: HUNT });
    expect(h.after).toHaveLength(0);
  });

  it("a failing email never fails the submission", async () => {
    const db = seed();
    sendEmail.mockImplementation(async () => {
      throw new Error("provider down");
    });
    const res = await post({ type: "broken", message: MESSAGE });
    expect(res.status).toBe(201);
    await expect(Promise.resolve(h.after[0]())).resolves.toBeUndefined();
    expect(rows(db)).toHaveLength(1);
  });

  it("escapes values in the alert email", () => {
    const { html } = buildBrokenAlertEmail(
      { id: ITEM, path: "/<b>", platform: "web", appVersion: null, commit: null },
      "https://findamine.app"
    );
    expect(html).toContain("/&lt;b&gt;");
    expect(html).toContain("Browser");
  });
});

describe("admin feedback API", () => {
  const list = (query = "") => adminList(req(`/api/v1/admin/app-feedback${query}`, undefined, {}, "GET"));
  const setStatus = (id: string, body: unknown) =>
    adminSetStatus(req(`/api/v1/admin/app-feedback/${id}`, body), { params: Promise.resolve({ id }) });

  const items = (): Row[] => [
    { id: ITEM, kind: "broken", message: MESSAGE, rating: null, user_id: ADULT, contact_ok: true, context: {}, status: "new", created_at: "2026-12-02T00:00:00Z" },
    { id: "c0000000-0000-4000-8000-000000000002", kind: "idea", message: "x", rating: null, user_id: CHILD, contact_ok: false, context: {}, status: "seen", created_at: "2026-12-01T00:00:00Z" },
  ];

  it("is admin only (players and signed-out visitors cannot read feedback)", async () => {
    seed({ app_feedback: items() });
    expect((await list()).status).toBe(401);
    signIn(ADULT, "adult");
    expect((await list()).status).toBe(403);
    signIn(ADULT, "researcher");
    expect((await list()).status).toBe(403);
  });

  it("lists newest first, filters by type and status, and shows an email only for contact-me items", async () => {
    seed({ app_feedback: items() });
    signIn(ADMIN, "admin");
    const all = await (await list()).json();
    expect(all.table_ready).toBe(true);
    expect(all.items.map((i: Row) => i.kind)).toEqual(["broken", "idea"]);
    expect(all.items[0].contact_email).toBe("adult@example.com");
    expect(all.items[1].contact_email).toBeNull();

    expect((await (await list("?type=idea")).json()).items).toHaveLength(1);
    expect((await (await list("?status=new")).json()).items.map((i: Row) => i.id)).toEqual([ITEM]);
    expect((await list("?status=bogus")).status).toBe(400);
  });

  it("returns safety flags from the column and the legacy context", async () => {
    const entries = items();
    entries[0].is_safety = true;
    entries[1].context = { is_safety: true };
    seed({ app_feedback: entries });
    signIn(ADMIN, "admin");
    const all = await (await list()).json();
    expect(all.items.map((item: Row) => item.is_safety)).toEqual([true, true]);
  });

  it("says the table isn't ready instead of failing", async () => {
    seed();
    h.missingTable = true;
    signIn(ADMIN, "admin");
    const res = await list();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [], table_ready: false });
  });

  it("sets the status and records who did it", async () => {
    const db = seed({ app_feedback: items() });
    signIn(ADMIN, "admin");
    const res = await setStatus(ITEM, { status: "fixed" });
    expect(await res.json()).toEqual({ ok: true, id: ITEM, status: "fixed" });
    expect(rows(db)[0]).toMatchObject({ status: "fixed", reviewed_by: ADMIN });
    expect((await setStatus(ITEM, { status: "done" })).status).toBe(400);
    expect((await setStatus("c0000000-0000-4000-8000-000000000099", { status: "seen" })).status).toBe(404);
    signIn(ADULT, "adult");
    expect((await setStatus(ITEM, { status: "seen" })).status).toBe(403);
  });
});

describe("migration 095: app_feedback RLS", () => {
  const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/095_app_feedback.sql"), "utf8");

  it("turns on RLS, lets only admins select, and lets no client role write", () => {
    expect(sql).toMatch(/alter table public\.app_feedback enable row level security/);
    const policies = [...sql.matchAll(/create policy "([^"]+)" on public\.app_feedback\s+for (\w+) using \(([^;]+)\);/g)];
    expect(policies.map((p) => [p[1], p[2], p[3].trim()])).toEqual([
      ["app_feedback_select_admin", "select", "private.user_role() = 'admin'"],
    ]);
    expect(sql).toMatch(/revoke insert, update, delete, truncate on public\.app_feedback from anon, authenticated;/);
  });

  it("matches the kinds and statuses the code uses", () => {
    expect(sql).toContain("check (kind in ('broken', 'idea', 'question', 'other', 'hunt_rating'))");
    expect(sql).toContain("check (status in ('new', 'seen', 'fixed'))");
  });
});

describe("entry points", () => {
  const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el).replace(/&amp;/g, "&");

  it("the public footer links to Send feedback", () => {
    expect(html(createElement(LegalLinks))).toContain('href="/feedback"');
  });

  it("Profile lists Send feedback for every role", () => {
    for (const role of ["child", "teen", "adult", "parent", "teacher", "hunt_creator", "admin", "researcher"]) {
      expect(profileLinksFor(role).map((l) => l.href)).toContain("/feedback");
    }
  });

  it("the top bar button opens the form with the current page", () => {
    const out = html(createElement(FeedbackButton, { pathname: "/leaderboard" }));
    expect(out).toContain('href="/feedback?from=%2Fleaderboard"');
    expect(out).toContain('aria-label="Send feedback"');
  });

  it("a failed load offers Report a problem", () => {
    const out = html(createElement(LoadError, { message: "We couldn't load your hunts.", onRetry: () => {} }));
    expect(out).toContain("Report a problem");
    expect(out).toContain('href="/feedback?type=broken&from=%2Fdashboard%2Fhunts"');
  });

  it("the not-found page offers a way to tell us", () => {
    expect(html(createElement(NotFound))).toContain("/feedback?type=broken");
  });

  it("the app's offline screen links to the form without a remote address in the HTML", () => {
    const offline = readFileSync(resolve(__dirname, "../../ios-shell/offline.html"), "utf8");
    expect(offline).toContain('id="report"');
    expect(offline).toContain('"/feedback?type=broken');
    expect(offline).not.toMatch(/(src|href)="https?:/);
  });

  it("the form shows the contact box only when allowed", () => {
    const base = { fromPath: "/play/x", signedIn: true };
    expect(html(createElement(FeedbackForm, { ...base, offerContact: true }))).toContain('name="contact_ok"');
    expect(html(createElement(FeedbackForm, { ...base, offerContact: false }))).not.toContain('name="contact_ok"');
    expect(html(createElement(FeedbackForm, { ...base, offerContact: false, initialType: "idea" }))).toMatch(
      /value="idea" checked=""|checked="" value="idea"/
    );
  });

  it("the copy has no em dashes", () => {
    const files = [
      "src/components/feedback/feedback-form.tsx",
      "src/components/play/hunt-rating-prompt.tsx",
      "src/app/feedback/page.tsx",
      "src/lib/feedback/app-feedback.ts",
    ];
    for (const f of files) expect(readFileSync(resolve(__dirname, "../..", f), "utf8")).not.toContain("\u2014");
  });
});
