import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * The stop safety queue (/admin/moderation/safety) and its actions: admins
 * only; hide, show again, keep hidden; close removal requests.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  after: [] as (() => unknown)[],
}));
type SentEmail = { to: string; subject: string; html: string };
const sendEmail = vi.hoisted(() => vi.fn<(email: SentEmail) => Promise<{ success: boolean }>>(async () => ({ success: true })));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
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

import { GET as getQueue } from "@/app/api/v1/admin/safety/route";
import { POST as stopAction } from "@/app/api/v1/admin/safety/stops/[findId]/route";
import { POST as reviewRequest } from "@/app/api/v1/admin/safety/removal-requests/[id]/route";
import { GET as dashboard } from "@/app/api/v1/admin/dashboard/route";

const ADMIN = "a0000000-0000-4000-8000-000000000001";
const RESEARCHER = "a0000000-0000-4000-8000-000000000002";
const CREATOR = "c0000000-0000-4000-8000-000000000001";
const P1 = "10000000-0000-4000-8000-000000000001";
const P2 = "20000000-0000-4000-8000-000000000002";
const HUNT = "b0000000-0000-4000-8000-000000000001";
const HELD = "f0000000-0000-4000-8000-000000000001";
const REPORTED = "f0000000-0000-4000-8000-000000000002";
const QUIET = "f0000000-0000-4000-8000-000000000003";
const REQUEST = "e0000000-0000-4000-8000-000000000001";
const LATE_REQUEST = "e0000000-0000-4000-8000-000000000002";

const pendingReport = (id: string, findId: string, reporter: string, reason = "unsafe_place"): Row => ({
  id, reporter_id: reporter, entity_type: "content", entity_id: findId, reason, details: `Details ${id}`,
  status: "pending", created_at: "2026-11-30T10:00:00.000Z", content_snapshot: null,
});

function seed(): SupabaseDouble {
  return installDouble(
    {
      users: [
        { id: ADMIN, role: "admin", email: "admin@example.com", display_name: "Admin Al", deleted_at: null },
        { id: RESEARCHER, role: "researcher", email: "res@example.com", deleted_at: null },
        { id: CREATOR, role: "adult", email: "creator@example.com", deleted_at: null },
        { id: P1, role: "adult", display_name: "Reporter Rita", deleted_at: null },
        { id: P2, role: "adult", display_name: "Reporter Ray", deleted_at: null },
      ],
      hunts: [{ id: HUNT, title: "Mill Hunt", created_by: CREATOR, deleted_at: null }],
      locations: [{ id: "loc-1", name: "Old Mill", address: "1 Mill Road", latitude: 40.25, longitude: -111.65 }],
      finds: [HELD, REPORTED, QUIET].map((id, i) => ({ id, hunt_id: HUNT, sort_order: i, deleted_at: null, location_id: "loc-1" })),
      moderation_reports: [
        pendingReport("r1", HELD, P1),
        pendingReport("r2", HELD, P2, "private_property"),
        pendingReport("r3", REPORTED, P1, "closed_changed"),
        // Not a stop safety report: stays in the general moderation queue only.
        { ...pendingReport("r4", REPORTED, P2, "spam") },
      ],
      stop_safety_holds: [
        { id: "h1", find_id: HELD, hunt_id: HUNT, reason: "unsafe_reports", report_count: 2, held_at: "2026-11-30T10:05:00.000Z", released_at: null },
      ],
      removal_requests: [
        {
          id: REQUEST, hunt_id: HUNT, find_id: QUIET, place_description: "Back yard of 5 Elm St", requester_name: "Pat Owner",
          requester_email: "pat@example.com", relationship: "owner", reason: "near_home", details: null, status: "pending",
          respond_by: "2099-01-01T00:00:00.000Z", created_at: "2026-11-30T09:00:00.000Z",
        },
        {
          id: LATE_REQUEST, hunt_id: null, find_id: null, place_description: "A school yard", requester_name: "Sam School",
          requester_email: "sam@example.com", relationship: "public_agency", reason: "closed_or_restricted", details: "Kids only",
          status: "pending", respond_by: "2026-11-01T00:00:00.000Z", created_at: "2026-10-29T09:00:00.000Z",
        },
      ],
      play_sessions: [],
      audit_log: [],
      notifications: [],
    },
    {
      embeds: { finds: { locations: { table: "locations", localKey: "location_id" } } },
      unique: { stop_safety_holds: [["find_id", "released_at"]] },
    }
  );
}

function req(method: string, path: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const as = (id: string | null, role = "admin") => {
  h.user = id ? { id, role } : null;
};
const queue = () => getQueue(req("GET", "/api/v1/admin/safety"));
const act = (findId: string, body: Row) =>
  stopAction(req("POST", `/api/v1/admin/safety/stops/${findId}`, body), { params: Promise.resolve({ findId }) });
const review = (id: string, body: Row) =>
  reviewRequest(req("POST", `/api/v1/admin/safety/removal-requests/${id}`, body), { params: Promise.resolve({ id }) });
const openHold = (db: SupabaseDouble, findId: string) =>
  db.where("stop_safety_holds", (r) => r.find_id === findId && r.released_at == null)[0];
const reportStatus = (db: SupabaseDouble, id: string) => db.where("moderation_reports", (r) => r.id === id)[0].status;

beforeEach(() => {
  h.user = null;
  h.after = [];
  sendEmail.mockClear();
});

describe("admin only", () => {
  it.each([
    [null, "adult", 401],
    [P1, "adult", 403],
    [RESEARCHER, "researcher", 403],
    [CREATOR, "teacher", 403],
  ])("user %s (%s) gets %i from every safety route and changes nothing", async (id, role, status) => {
    const db = seed();
    const before = JSON.stringify([...db.tables.entries()]);
    as(id, role);
    expect((await queue()).status).toBe(status);
    expect((await act(HELD, { action: "release", note: "fine" })).status).toBe(status);
    expect((await act(QUIET, { action: "hide" })).status).toBe(status);
    expect((await review(REQUEST, { status: "actioned" })).status).toBe(status);
    expect(JSON.stringify([...db.tables.entries()])).toBe(before);
  });
});

describe("GET /api/v1/admin/safety", () => {
  it("lists held stops, reported stops and removal requests, without reporter names", async () => {
    seed();
    as(ADMIN);
    const res = await queue();
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.held).toHaveLength(1);
    expect(body.held[0]).toMatchObject({
      find_id: HELD, hunt_title: "Mill Hunt", stop_number: 1, place_name: "Old Mill", reporter_count: 2, pending_reports: 2,
      hold: expect.objectContaining({ reason: "unsafe_reports" }),
    });
    expect(body.reported).toHaveLength(1);
    expect(body.reported[0]).toMatchObject({ find_id: REPORTED, stop_number: 2, reporter_count: 1 });
    expect(body.reported[0].reports.map((r: Row) => r.reason)).toEqual(["closed_changed"]);

    // Most urgent first; the late one is marked.
    expect(body.removal_requests.map((r: Row) => r.id)).toEqual([LATE_REQUEST, REQUEST]);
    expect(body.removal_requests[0]).toMatchObject({ overdue: true, stop_held: false });
    expect(body.removal_requests[1]).toMatchObject({ overdue: false, hunt_title: "Mill Hunt" });

    // 2 stops with open safety reports + 2 open requests.
    expect(body.pending_count).toBe(4);
    expect(JSON.stringify(body)).not.toContain("Reporter R");
  });

  it("the admin dashboard counts what waits in the safety queue", async () => {
    seed();
    as(ADMIN);
    const body = await (await dashboard(req("GET", "/api/v1/admin/dashboard"))).json();
    expect(body.stats.pending_safety).toBe(4);
  });
});

describe("POST /api/v1/admin/safety/stops/:findId", () => {
  it("hide: holds the stop, closes its reports, records it and tells the creator", async () => {
    const db = seed();
    as(ADMIN);
    const res = await act(REPORTED, { action: "hide", note: "Construction site" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, held: true, reports_closed: 1 });
    expect(openHold(db, REPORTED)).toMatchObject({ reason: "admin", held_by: ADMIN, hunt_id: HUNT });
    expect(reportStatus(db, "r3")).toBe("actioned");
    expect(reportStatus(db, "r4")).toBe("pending");
    expect(db.table("audit_log")).toEqual([
      expect.objectContaining({ user_id: ADMIN, action: "update", entity_type: "find", entity_id: REPORTED }),
    ]);

    for (const task of h.after.splice(0)) await task();
    expect(sendEmail.mock.calls.map(([e]) => e.to)).toEqual(["creator@example.com"]);
    expect(sendEmail.mock.calls[0][0].html).not.toContain("Construction site");
  });

  it("hide for a removal request: links the hold and closes the request", async () => {
    const db = seed();
    as(ADMIN);
    const res = await act(QUIET, { action: "hide", removal_request_id: REQUEST });
    expect(res.status).toBe(200);
    expect(openHold(db, QUIET)).toMatchObject({ reason: "removal_request", removal_request_id: REQUEST });
    expect(db.where("removal_requests", (r) => r.id === REQUEST)[0]).toMatchObject({
      status: "actioned", reviewed_by: ADMIN, action_taken: "Stop hidden from players.",
    });
  });

  it("hide twice keeps one hold and tells the creator once", async () => {
    const db = seed();
    as(ADMIN);
    await act(QUIET, { action: "hide" });
    await act(QUIET, { action: "hide" });
    expect(db.where("stop_safety_holds", (r) => r.find_id === QUIET)).toHaveLength(1);
    expect(h.after).toHaveLength(1);
  });

  it("release: needs a note, ends the hold and dismisses the open reports", async () => {
    const db = seed();
    as(ADMIN);
    const noNote = await act(HELD, { action: "release" });
    expect(noNote.status).toBe(400);
    expect(openHold(db, HELD)).toBeTruthy();

    const res = await act(HELD, { action: "release", note: "Visited, the path is safe" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ held: false, reports_closed: 2 });
    expect(openHold(db, HELD)).toBeUndefined();
    expect(db.where("stop_safety_holds", (r) => r.id === "h1")[0]).toMatchObject({
      released_by: ADMIN, release_note: "Visited, the path is safe",
    });
    expect(reportStatus(db, "r1")).toBe("dismissed");

    expect((await act(HELD, { action: "release", note: "again" })).status).toBe(404);
  });

  it("keep_hidden keeps the hold and closes the reports", async () => {
    const db = seed();
    as(ADMIN);
    const res = await act(HELD, { action: "keep_hidden" });
    expect(res.status).toBe(200);
    expect(openHold(db, HELD)).toBeTruthy();
    expect(reportStatus(db, "r1")).toBe("actioned");
    expect((await act(QUIET, { action: "keep_hidden" })).status).toBe(404);
  });

  it("dismiss_reports closes a stop's safety reports without hiding it", async () => {
    const db = seed();
    as(ADMIN);
    const res = await act(REPORTED, { action: "dismiss_reports" });
    expect(res.status).toBe(200);
    expect(reportStatus(db, "r3")).toBe("dismissed");
    expect(openHold(db, REPORTED)).toBeUndefined();
  });

  it("refuses a bad action, a bad id and an unknown stop", async () => {
    seed();
    as(ADMIN);
    expect((await act(HELD, { action: "delete" })).status).toBe(400);
    expect((await act("not-an-id", { action: "hide" })).status).toBe(400);
    expect((await act("f0000000-0000-4000-8000-0000000000ff", { action: "hide" })).status).toBe(404);
    expect((await act(QUIET, { action: "hide", removal_request_id: "e0000000-0000-4000-8000-0000000000ff" })).status).toBe(404);
  });
});

describe("POST /api/v1/admin/safety/removal-requests/:id", () => {
  it("marks a request done, and dismissing needs a note", async () => {
    const db = seed();
    as(ADMIN);
    expect((await review(LATE_REQUEST, { status: "dismissed" })).status).toBe(400);
    const res = await review(LATE_REQUEST, { status: "dismissed", note: "Not a Findamine stop" });
    expect(res.status).toBe(200);
    expect(db.where("removal_requests", (r) => r.id === LATE_REQUEST)[0]).toMatchObject({
      status: "dismissed", reviewed_by: ADMIN, action_taken: "Not a Findamine stop",
    });
    // The audit row keeps no requester details.
    expect(JSON.stringify(db.table("audit_log"))).not.toContain("Sam School");
    expect(JSON.stringify(db.table("audit_log"))).not.toContain("sam@example.com");

    expect((await review(REQUEST, { status: "actioned" })).status).toBe(200);
    expect((await review(REQUEST, { status: "pending" })).status).toBe(400);
    expect((await review("e0000000-0000-4000-8000-0000000000ff", { status: "actioned" })).status).toBe(404);
  });
});
