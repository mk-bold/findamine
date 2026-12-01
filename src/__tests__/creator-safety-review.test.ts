import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The reviewer checklist (safety plan 7.5): approving needs every item,
 * rejecting needs none, and either way the checklist is recorded with the
 * outcome in hunt_safety_checks (migration 093). The review queue gives the
 * reviewer each stop's hazard flags and pin, and the hunt's daylight setting.
 */

type Result = { data: unknown; error: unknown };
type Query = Record<string, ReturnType<typeof vi.fn>> & { then: unknown };

function query(result: Result): Query {
  const q = {} as Query;
  for (const m of ["select", "insert", "update", "delete", "upsert", "eq", "neq", "in", "is", "or", "order", "limit"]) {
    q[m] = vi.fn(() => q);
  }
  q.single = vi.fn(async () => result);
  q.maybeSingle = vi.fn(async () => result);
  q.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return q;
}

const h = vi.hoisted(() => ({
  service: null as unknown as { from: ReturnType<typeof vi.fn> },
  user: null as null | { id: string; role: string },
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: async () => h.service }));
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { POST as reviewHunt } from "@/app/api/v1/hunts/[id]/review/route";
import { GET as reviewQueue } from "@/app/api/v1/hunts/review-queue/route";
import { REVIEW_CHECKLIST, REVIEW_CHECKLIST_VERSION } from "@/lib/hunts/safety-checklists";

function install(queue: Record<string, Result[]>) {
  const made: Record<string, Query[]> = {};
  h.service = {
    from: vi.fn((table: string) => {
      const q = query(queue[table]?.shift() ?? { data: null, error: null });
      (made[table] ||= []).push(q);
      return q;
    }),
  };
  return made;
}

const HUNT_ID = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({ id: HUNT_ID }) };
const ok = (data: unknown): Result => ({ data, error: null });
const ALL = REVIEW_CHECKLIST.map((i) => i.id);
const SUBMITTED = "2026-10-01T12:00:00.000Z";
const pending = {
  id: HUNT_ID, title: "Campus Walk", status: "published", review_status: "pending",
  review_submitted_at: "2026-10-01T12:00:00+00:00", created_by: "teacher-1",
};

const decide = (body: Record<string, unknown>) =>
  reviewHunt(
    new NextRequest(`http://localhost:3000/api/v1/hunts/${HUNT_ID}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ review_submitted_at: SUBMITTED, ...body }),
    }),
    params
  );

beforeEach(() => {
  h.user = { id: "admin-1", role: "admin" };
});

describe("POST /hunts/{id}/review: the reviewer checklist", () => {
  it("refuses to approve without the checklist, before touching the hunt", async () => {
    const made = install({ hunts: [ok(pending)] });
    const res = await decide({ decision: "approve" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/reviewer checklist/);
    expect(made.hunts).toBeUndefined();
    expect(made.hunt_safety_checks).toBeUndefined();
  });

  it("refuses to approve with an item missing", async () => {
    install({ hunts: [ok(pending)] });
    const res = await decide({ decision: "approve", safety_checks: ALL.slice(0, -1) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(`1 of ${REVIEW_CHECKLIST.length}`);
  });

  it("approves with the full checklist, recording it before the decision", async () => {
    const made = install({ hunts: [ok(pending), ok({ id: HUNT_ID })], notifications: [ok(null)] });
    const res = await decide({ decision: "approve", safety_checks: ALL });
    expect(res.status).toBe(200);
    expect(made.hunt_safety_checks[0].insert.mock.calls[0][0]).toMatchObject({
      hunt_id: HUNT_ID,
      user_id: "admin-1",
      kind: "review",
      checklist_version: REVIEW_CHECKLIST_VERSION,
      items: ALL,
      outcome: "approved",
    });
    expect(made.hunts[1].update.mock.calls[0][0]).toMatchObject({ review_status: "approved", is_public: true });
    expect(h.service.from.mock.calls.map((c) => c[0])).toEqual([
      "hunts",
      "hunt_safety_checks",
      "hunts",
      "notifications",
    ]);
  });

  it("rejects without the checklist and records what was ticked", async () => {
    const made = install({ hunts: [ok(pending), ok({ id: HUNT_ID })], notifications: [ok(null)] });
    const res = await decide({ decision: "reject", reason: "Stop 2 is in a road median.", safety_checks: ["pins_checked"] });
    expect(res.status).toBe(200);
    expect(made.hunt_safety_checks[0].insert.mock.calls[0][0]).toMatchObject({
      kind: "review",
      items: ["pins_checked"],
      outcome: "rejected",
    });
    expect(made.hunts[1].update.mock.calls[0][0]).toMatchObject({ review_status: "rejected" });
  });

  it("does not approve when the checklist can't be saved, but a rejection still goes ahead", async () => {
    const failed = { data: null, error: { message: "insert failed" } };
    let made = install({ hunts: [ok(pending)], hunt_safety_checks: [failed] });
    const res = await decide({ decision: "approve", safety_checks: ALL });
    expect(res.status).toBe(500);
    expect(made.hunts).toHaveLength(1);

    made = install({ hunts: [ok(pending), ok({ id: HUNT_ID })], notifications: [ok(null)], hunt_safety_checks: [failed] });
    const rejected = await decide({ decision: "reject", reason: "Unsafe stop" });
    expect(rejected.status).toBe(200);
    expect(made.hunts).toHaveLength(2);
  });

  it("does not record a checklist for a decision refused on state", async () => {
    const made = install({ hunts: [ok({ ...pending, status: "draft" })] });
    expect((await decide({ decision: "approve", safety_checks: ALL })).status).toBe(409);
    expect(made.hunt_safety_checks).toBeUndefined();
  });
});

describe("GET /hunts/review-queue: what the checklist needs", () => {
  const stop = (sort_order: number, place: Record<string, unknown>) => ({
    sort_order, clue_text: `stop ${sort_order}`, clue_hints: [], deleted_at: null,
    tasks: null, primers: null,
    locations: { name: `Place ${sort_order}`, description: null, address: null, safety_notes: null, ...place },
  });

  it("returns each stop's pin and normalized hazard flags, and the daylight setting", async () => {
    const made = install({
      hunts: [ok([
        {
          id: HUNT_ID, title: "Walk", metadata: { daylight_only: true, hide_scores: true },
          finds: [
            stop(0, { latitude: 40.25, longitude: -111.65, hazard_flags: ["near_water", "bogus", "near_traffic"], safety_notes: "Stay on the path." }),
            stop(1, { latitude: 40.26, longitude: -111.66, hazard_flags: null }),
          ],
        },
        {
          id: "h2", title: "Dusk", metadata: null,
          finds: [stop(0, { latitude: 1, longitude: 2, hazard_flags: ["unlit_at_night"], safety_notes: "Dark path." })],
        },
        { id: "h3", title: "Plain", metadata: { daylight_only: "yes" }, finds: [] },
      ])],
    });
    const res = await reviewQueue(new NextRequest("http://localhost:3000/api/v1/hunts/review-queue"));
    expect(res.status).toBe(200);
    const { hunts } = await res.json();

    expect(made.hunts[0].select.mock.calls[0][0]).toContain("hazard_flags");
    expect(made.hunts[0].select.mock.calls[0][0]).toContain("metadata");

    expect(hunts[0].finds[0].place).toMatchObject({
      latitude: 40.25,
      longitude: -111.65,
      hazard_flags: ["near_traffic", "near_water"],
      safety_notes: "Stay on the path.",
    });
    expect(hunts[0].finds[1].place.hazard_flags).toEqual([]);
    expect(hunts[0]).toMatchObject({ daylight_only: true, daylight_only_auto: false });
    expect(hunts[1]).toMatchObject({ daylight_only: false, daylight_only_auto: true });
    expect(hunts[2]).toMatchObject({ daylight_only: false, daylight_only_auto: false });
    // Only the daylight setting leaves the server, not the rest of the metadata.
    expect(hunts[0]).not.toHaveProperty("metadata");
  });
});
