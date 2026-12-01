import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Property-owner removal requests (D19): the public form's API, its abuse
 * limits, the two-business-day promise and the admin alert, which carries no
 * requester details.
 */

const h = vi.hoisted(() => ({ after: [] as (() => unknown)[], limitKeys: [] as string[], limited: false }));
type SentEmail = { to: string; subject: string; html: string };
const sendEmail = vi.hoisted(() => vi.fn<(email: SentEmail) => Promise<{ success: boolean }>>(async () => ({ success: true })));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});
vi.mock("@/lib/utils/rate-limit", async (importOriginal) => {
  const { ApiError } = await import("@/lib/utils/api-auth");
  return {
    ...(await importOriginal<typeof import("@/lib/utils/rate-limit")>()),
    removalRequestLimiter: {
      check: async () => {},
      checkKey: async (key: string) => {
        h.limitKeys.push(key);
        if (h.limited) throw new ApiError(429, "Too many requests. Please try again later.");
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

beforeAll(() => {
  for (const name of [
    "UPSTASH_REDIS_KV_REST_API_URL",
    "UPSTASH_REDIS_REST_URL",
    "KV_REST_API_URL",
    "UPSTASH_REDIS_KV_REST_API_TOKEN",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_TOKEN",
  ]) {
    vi.stubEnv(name, "");
  }
});

import { POST as submit } from "@/app/api/v1/removal-requests/route";
import { resetAlertThrottleForTests } from "@/lib/moderation/alert-throttle";
import { buildRemovalRequestAlertEmail } from "@/lib/moderation/notify";
import { removalRespondBy, validateRemovalRequest, idFromLink } from "@/lib/safety/removal-requests";

const ADMIN = "a0000000-0000-4000-8000-000000000001";
const HUNT = "b0000000-0000-4000-8000-000000000001";
const FIND = "f0000000-0000-4000-8000-000000000001";
const GONE = "f0000000-0000-4000-8000-000000000009";

const NAME = "Pat SECRET-NAME Owner";
const EMAIL = "pat.secret@example.com";
const DETAILS = "SECRET-DETAILS players climb my fence at night";
const PLACE = "SECRET-PLACE 5 Elm Street";

const valid = (extra: Row = {}): Row => ({
  name: NAME,
  email: EMAIL,
  relationship: "owner",
  reason: "near_home",
  place: PLACE,
  details: DETAILS,
  ...extra,
});

function seed(): SupabaseDouble {
  return installDouble({
    users: [{ id: ADMIN, role: "admin", email: "admin@example.com", deleted_at: null }],
    hunts: [{ id: HUNT, title: "Mill Hunt", deleted_at: null }],
    finds: [
      { id: FIND, hunt_id: HUNT, deleted_at: null },
      { id: GONE, hunt_id: HUNT, deleted_at: "2026-11-01T00:00:00.000Z" },
    ],
    removal_requests: [],
    moderation_reports: [],
    notifications: [],
  });
}

function req(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/removal-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  h.after = [];
  h.limitKeys = [];
  h.limited = false;
  sendEmail.mockClear();
  resetAlertThrottleForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("validation", () => {
  it.each([
    [{ name: "" }, "Please tell us your name."],
    [{ email: "" }, "Please give an email address so we can reply."],
    [{ email: "not-an-email" }, "That email address doesn't look right."],
    [{ relationship: "landlord" }, "Please choose how you're connected to the place."],
    [{ reason: "dislike" }, "Please choose a reason."],
    [{ place: "", hunt_link: "" }, "Please give the hunt link, the stop's name or the address of the place."],
    [{ name: "x".repeat(201) }, "Your name is too long."],
    [{ place: "x".repeat(401) }, "The address or description is too long."],
    [{ details: "x".repeat(2001) }, "Please keep the details under 2,000 characters."],
  ])("refuses %o", async (change, message) => {
    const db = seed();
    const res = await submit(req(valid(change)));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(message);
    expect(db.table("removal_requests")).toHaveLength(0);
  });

  it("accepts a hunt link without an address", () => {
    expect(validateRemovalRequest(valid({ place: "", hunt_link: `https://findamine.app/browse/${HUNT}` })).ok).toBe(true);
  });

  it("refuses a body that isn't a form", async () => {
    seed();
    expect((await submit(req("not json"))).status).toBe(400);
  });

  it("refuses a request from an untrusted site", async () => {
    const db = seed();
    const res = await submit(req(valid(), { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(db.table("removal_requests")).toHaveLength(0);
  });
});

describe("POST /api/v1/removal-requests", () => {
  it("stores the request, promises a respond-by date and alerts admins", async () => {
    const db = seed();
    const res = await submit(req(valid()));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.received).toBe(true);

    const [row] = db.table("removal_requests");
    expect(row).toMatchObject({
      requester_name: NAME, requester_email: EMAIL, relationship: "owner", reason: "near_home",
      details: DETAILS, status: "pending", hunt_id: null, find_id: null, respond_by: body.respond_by,
    });
    expect(row.place_description).toBe(PLACE);
    expect(h.after).toHaveLength(1);
  });

  it("links the stop when the link holds a live stop's id, and the hunt for a hunt link", async () => {
    const db = seed();
    await submit(req(valid({ hunt_link: `https://findamine.app/play/${HUNT}?stop=${FIND.toUpperCase()}`, place: "" })));
    // The first id in the link is the hunt's.
    expect(db.table("removal_requests")[0]).toMatchObject({ hunt_id: HUNT, find_id: null });

    await submit(req(valid({ hunt_link: FIND })));
    expect(db.table("removal_requests")[1]).toMatchObject({ hunt_id: HUNT, find_id: FIND });

    await submit(req(valid({ hunt_link: GONE })));
    expect(db.table("removal_requests")[2]).toMatchObject({ hunt_id: null, find_id: null });
    expect(db.table("removal_requests")[2].place_description).toContain(`Hunt or stop: ${GONE}`);
  });

  it("a filled honeypot gets the same reply and stores nothing", async () => {
    const db = seed();
    const res = await submit(req(valid({ website: "https://spam.example" })));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ received: true, respond_by: expect.any(String) });
    expect(db.table("removal_requests")).toHaveLength(0);
    expect(h.after).toHaveLength(0);
  });

  it("is rate limited per hashed IP", async () => {
    const db = seed();
    await submit(req(valid()));
    expect(h.limitKeys).toHaveLength(1);
    expect(h.limitKeys[0]).toMatch(/^removal-request:[0-9a-f]{32}$/);
    expect(h.limitKeys[0]).not.toContain("203.0.113.7");

    h.limited = true;
    const res = await submit(req(valid()));
    expect(res.status).toBe(429);
    expect(db.table("removal_requests")).toHaveLength(1);
  });
});

describe("respond_by", () => {
  it("is two business days out, skipping a weekend", async () => {
    // Friday 2026-12-04, 3 PM UTC → Tuesday 2026-12-08, same time.
    expect(removalRespondBy(new Date("2026-12-04T15:00:00.000Z")).toISOString()).toBe("2026-12-08T15:00:00.000Z");
    // Saturday → Tuesday; Sunday → Tuesday; Monday → Wednesday.
    expect(removalRespondBy(new Date("2026-12-05T15:00:00.000Z")).toISOString()).toBe("2026-12-08T15:00:00.000Z");
    expect(removalRespondBy(new Date("2026-12-06T15:00:00.000Z")).toISOString()).toBe("2026-12-08T15:00:00.000Z");
    expect(removalRespondBy(new Date("2026-12-07T15:00:00.000Z")).toISOString()).toBe("2026-12-09T15:00:00.000Z");
  });

  it("the route promises the same date it stores", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T22:30:00.000Z"));
    const db = seed();
    const body = await (await submit(req(valid()))).json();
    expect(body.respond_by).toBe("2026-12-08T22:30:00.000Z");
    expect(db.table("removal_requests")[0].respond_by).toBe("2026-12-08T22:30:00.000Z");
  });
});

describe("removal request alert", () => {
  it("emails admins the reason and the date, never the requester's name, email, words or address", async () => {
    const db = seed();
    await submit(req(valid({ hunt_link: FIND })));
    for (const task of h.after.splice(0)) await task();

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [email] = sendEmail.mock.calls[0];
    expect(email.to).toBe("admin@example.com");
    expect(email.subject).toBe("New Findamine removal request");
    expect(email.html).toContain("It&#39;s within 40 meters of a home");
    expect(email.html).toContain("/admin/moderation/safety");
    const text = `${email.subject} ${email.html}`;
    for (const secret of ["SECRET", EMAIL, "Pat", "Elm", FIND, HUNT, "Mill Hunt"]) expect(text).not.toContain(secret);

    const notices = db.table("notifications");
    expect(notices).toEqual([expect.objectContaining({ user_id: ADMIN, type: "stop_safety_review", entity_type: "removal_request" })]);
    expect(JSON.stringify(notices)).not.toContain("SECRET");
    expect(JSON.stringify(notices)).not.toContain(EMAIL);
  });

  it("the email builder shows only a fixed reason label", () => {
    const email = buildRemovalRequestAlertEmail({ reason: "<b>x</b>", respondBy: new Date("2026-12-08T22:30:00.000Z") });
    expect(email.html).not.toContain("<b>x</b>");
    expect(email.html).toContain("Other");
  });

  it("idFromLink reads the first id in a link", () => {
    expect(idFromLink(`https://findamine.app/browse/${HUNT.toUpperCase()}`)).toBe(HUNT);
    expect(idFromLink("the old mill")).toBeNull();
  });
});
