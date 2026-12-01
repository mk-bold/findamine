import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Held and skipped stops in play (plan 8.6, D13): a held stop is left out of
 * what players get and of what they must finish, unless they finished it
 * already; "This stop isn't safe or I can't get in" reports the stop and
 * marks it done with zero points.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  after: [] as (() => unknown)[],
}));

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
vi.mock("@/lib/utils/rate-limit", () => ({
  playLimiter: { check: async () => {} },
  checkInLimiter: { check: async () => {} },
  aiLimiter: { check: async () => {} },
  generalLimiter: { check: async () => {} },
  authLimiter: { check: async () => {} },
}));
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    h.after.push(fn);
  },
}));
vi.mock("@/lib/services/email", () => ({ sendEmail: vi.fn(async () => ({ success: true })) }));

import { GET as getStops } from "@/app/api/v1/play/[huntId]/stops/route";
import { GET as getProgress } from "@/app/api/v1/play/[huntId]/progress/route";
import { POST as startStop } from "@/app/api/v1/play/[huntId]/start-stop/route";
import { POST as skipUnsafe } from "@/app/api/v1/play/[huntId]/skip-unsafe/route";
import { OUT_OF_ORDER_MESSAGE, STOP_HELD_MESSAGE, STOP_SKIPPED_MESSAGE } from "@/app/api/v1/play/_lib/stop-access";

const HUNT = "b0000000-0000-4000-8000-000000000001";
const CREATOR = "c0000000-0000-4000-8000-000000000001";
const P1 = "10000000-0000-4000-8000-000000000001";
const P2 = "20000000-0000-4000-8000-000000000002";
const SESSION = "5e550000-0000-4000-8000-000000000001";
const F0 = "f0000000-0000-4000-8000-000000000000";
const F1 = "f0000000-0000-4000-8000-000000000001";
const F2 = "f0000000-0000-4000-8000-000000000002";
const STOPS = [F0, F1, F2];
const PLACE = "SECRET-PLACE Old Mill";

const EMBEDS = {
  finds: {
    locations: { table: "locations", localKey: "location_id" },
    tasks: { table: "tasks", localKey: "task_id" },
    primers: { table: "primers", localKey: "primer_id" },
    hunts: { table: "hunts", localKey: "hunt_id" },
  },
  play_sessions: {
    find_completions: { table: "find_completions", localKey: "id", foreignKey: "play_session_id", many: true },
  },
};

interface SeedOptions {
  completions?: Row[];
  holds?: Row[];
  reports?: Row[];
  metadata?: Row;
}

function seed(opts: SeedOptions = {}): SupabaseDouble {
  return installDouble(
    {
      users: [
        { id: CREATOR, role: "adult", email: "creator@example.com", deleted_at: null },
        { id: P1, role: "adult", email: "p1@example.com", deleted_at: null },
        { id: P2, role: "adult", email: "p2@example.com", deleted_at: null },
      ],
      hunts: [
        {
          id: HUNT, title: "Hunt", status: "published", review_status: "approved", identity_mode: "real_name",
          play_mode: "solo", created_by: CREATOR, deleted_at: null, metadata: opts.metadata ?? { clue_delivery: "fixed_order" },
        },
      ],
      play_sessions: [
        { id: SESSION, hunt_id: HUNT, user_id: P1, status: "active", started_at: "2026-11-18T10:00:00.000Z", metadata: {}, created_at: "2026-11-18T10:00:00.000Z" },
        { id: "s-p2", hunt_id: HUNT, user_id: P2, status: "active", metadata: {}, created_at: "2026-11-18T10:00:00.000Z" },
      ],
      locations: STOPS.map((id) => ({ id: `loc-${id}`, name: PLACE, address: "1 Mill Road", latitude: 40.25, longitude: -111.65, radius_meters: 50 })),
      tasks: STOPS.map((id) => ({ id: `task-${id}`, title: "Count the wheels", challenge_type: "numeric_entry", content: { question: "How many?", correct_answer: "3" } })),
      primers: [],
      finds: STOPS.map((id, i) => ({
        id, hunt_id: HUNT, sort_order: i, deleted_at: null, clue_text: `Clue ${i}`, clue_hints: [],
        location_id: `loc-${id}`, task_id: `task-${id}`, primer_id: null,
      })),
      find_completions: opts.completions ?? [],
      find_photos: [],
      user_profiles: [],
      hunt_clue_orders: [],
      moderation_reports: opts.reports ?? [],
      stop_safety_holds: opts.holds ?? [],
      notifications: [],
      removal_requests: [],
    },
    {
      embeds: EMBEDS,
      unique: { find_completions: [["play_session_id", "find_id"]], stop_safety_holds: [["find_id", "released_at"]] },
    }
  );
}

const completion = (findId: string, extra: Row = {}): Row => ({
  id: `c-${findId}`,
  play_session_id: SESSION,
  find_id: findId,
  started_at: null,
  arrived_at: null,
  completed_at: null,
  hints_used: 0,
  clue_hints_used: 0,
  score: null,
  metadata: {},
  created_at: "2026-11-18T10:01:00.000Z",
  ...extra,
});
const done = (findId: string, extra: Row = {}) =>
  completion(findId, { started_at: "2026-11-18T10:00:00.000Z", completed_at: "2026-11-18T10:10:00.000Z", score: 50, ...extra });
const hold = (findId: string): Row => ({ id: `h-${findId}`, find_id: findId, hunt_id: HUNT, reason: "unsafe_reports", report_count: 2, released_at: null });

function req(method: string, path: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const playParams = { params: Promise.resolve({ huntId: HUNT }) };
const stops = async () => (await (await getStops(req("GET", "/stops"), playParams)).json()) as { stops: Row[] };
const progress = async () => (await (await getProgress(req("GET", "/progress"), playParams)).json()) as Row;
const start = (findId: string) => startStop(req("POST", "/start-stop", { find_id: findId }), playParams);
const skip = (body: Row) => skipUnsafe(req("POST", "/skip-unsafe", body), playParams);

beforeEach(() => {
  h.user = { id: P1, role: "adult" };
  h.after = [];
});

describe("held stops in play", () => {
  it("are left out of what the player gets, and the next stop opens in their place", async () => {
    seed({ holds: [hold(F1)], completions: [done(F0)] });
    const body = await stops();
    expect(body.stops.map((s) => s.id)).toEqual([F0, F2]);
    expect(body.stops[1]).toMatchObject({ id: F2, open: true });
    expect(JSON.stringify(body)).not.toContain(F1);
  });

  it("are left out of what the player must finish", async () => {
    seed({ holds: [hold(F1)], completions: [done(F0), done(F2)] });
    const body = await progress();
    expect(body.total_finds).toBe(2);
    expect(body.completed_finds).toBe(2);
  });

  it("a stop the player finished before the hold stays theirs, points and all", async () => {
    const db = seed({ holds: [hold(F1)], completions: [done(F0), done(F1)] });
    const body = await stops();
    expect(body.stops.map((s) => s.id)).toEqual([F0, F1, F2]);
    expect((await progress()).total_finds).toBe(3);
    expect(db.where("find_completions", (r) => r.find_id === F1)[0]).toMatchObject({ score: 50 });
  });

  it("starting a held stop is refused with a plain reason", async () => {
    seed({ holds: [hold(F1)], completions: [done(F0)] });
    const res = await start(F1);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(STOP_HELD_MESSAGE);
  });

  it("a released hold puts the stop back", async () => {
    seed({ holds: [{ ...hold(F1), released_at: "2026-11-19T00:00:00.000Z" }], completions: [done(F0)] });
    const body = await stops();
    expect(body.stops.map((s) => s.id)).toEqual([F0, F1, F2]);
    expect((await progress()).total_finds).toBe(3);
  });
});

describe("POST /play/[huntId]/skip-unsafe", () => {
  it("files a report and marks a not-started stop done with zero points", async () => {
    const db = seed();
    const res = await skip({ find_id: F0, category: "private_property", comment: "Gate is locked" });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ skipped: true, hidden: false });

    expect(db.table("moderation_reports")).toEqual([
      expect.objectContaining({ reporter_id: P1, entity_type: "content", entity_id: F0, reason: "private_property", status: "pending" }),
    ]);
    const [row] = db.where("find_completions", (r) => r.find_id === F0);
    expect(row).toMatchObject({ score: 0, metadata: expect.objectContaining({ skipped_unsafe: true, skip_category: "private_property", skipped_before_start: true }) });
    expect(row.completed_at).toBeTruthy();
    expect(h.after).toHaveLength(1);

    // The next stop opens, and the skipped one gives nothing about the place away.
    const view = await stops();
    expect(view.stops.find((s) => s.id === F1)).toMatchObject({ open: true });
    expect(JSON.stringify(view)).not.toContain("SECRET-PLACE");
  });

  it("marks a started stop done with zero points, keeping what it had", async () => {
    const db = seed({ completions: [done(F0), completion(F1, { started_at: "2026-11-18T10:11:00.000Z", metadata: { clue_hint_shown: true } })] });
    const res = await skip({ find_id: F1, category: "unsafe_place" });
    expect(res.status).toBe(200);
    const [row] = db.where("find_completions", (r) => r.find_id === F1);
    expect(row).toMatchObject({ score: 0, metadata: expect.objectContaining({ clue_hint_shown: true, skipped_unsafe: true }) });
    expect(row.metadata).not.toHaveProperty("skipped_before_start");
  });

  it("adds no points and no time to the session totals", async () => {
    const db = seed({ completions: [done(F0), completion(F1, { started_at: "2026-11-18T10:11:00.000Z" })] });
    await skip({ find_id: F1, category: "unsafe_place" });
    const [session] = db.where("play_sessions", (r) => r.id === SESSION);
    expect(session.total_score).toBe(50);
    expect(session.total_solve_ms).toBe(10 * 60 * 1000);
  });

  it("further work on a skipped stop is refused", async () => {
    seed({ completions: [done(F0), done(F1, { score: 0, metadata: { skipped_unsafe: true } })] });
    const res = await start(F1);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(STOP_SKIPPED_MESSAGE);
  });

  it("refuses a stop that isn't open to the player, and files nothing", async () => {
    const db = seed();
    const res = await skip({ find_id: F2, category: "unsafe_place" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(OUT_OF_ORDER_MESSAGE);
    expect(db.table("moderation_reports")).toHaveLength(0);
    expect(db.table("find_completions")).toHaveLength(0);
  });

  it("refuses a stop the player already finished", async () => {
    const db = seed({ completions: [done(F0)] });
    const res = await skip({ find_id: F0, category: "unsafe_place" });
    expect(res.status).toBe(409);
    expect(db.table("moderation_reports")).toHaveLength(0);
    expect(db.where("find_completions", (r) => r.find_id === F0)[0]).toMatchObject({ score: 50 });
  });

  it("refuses a stop outside the hunt, a bad id, a bad reason and a player with no session", async () => {
    seed();
    expect((await skip({ find_id: "f0000000-0000-4000-8000-0000000000ff", category: "unsafe_place" })).status).toBe(404);
    expect((await skip({ find_id: "not-a-stop", category: "unsafe_place" })).status).toBe(400);
    expect((await skip({ find_id: F0, category: "spam" })).status).toBe(400);
    h.user = { id: "99999999-0000-4000-8000-000000000009", role: "adult" };
    expect((await skip({ find_id: F0, category: "unsafe_place" })).status).toBe(404);
    h.user = null;
    expect((await skip({ find_id: F0, category: "unsafe_place" })).status).toBe(401);
  });

  it("the second player's skip hides the stop", async () => {
    const db = seed({
      reports: [{ id: "r-p2", reporter_id: P2, entity_type: "content", entity_id: F0, reason: "unsafe_place", status: "pending", created_at: "2026-11-18T09:00:00.000Z" }],
    });
    const res = await skip({ find_id: F0, category: "unsafe_place" });
    expect(await res.json()).toMatchObject({ skipped: true, hidden: true });
    expect(db.where("stop_safety_holds", (r) => r.find_id === F0 && r.released_at == null)).toHaveLength(1);
  });

  it("on a stop that's already held, files the report and writes no progress", async () => {
    const db = seed({ holds: [hold(F0)] });
    const res = await skip({ find_id: F0, category: "closed_changed" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ skipped: true, hidden: true });
    expect(db.table("moderation_reports")).toHaveLength(1);
    expect(db.table("find_completions")).toHaveLength(0);
  });
});
