import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
// after() needs a live Next request scope; reviewer alerts are tested elsewhere.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: () => {},
}));
import { NextRequest } from "next/server";

/**
 * The creator's publish checklist (safety plan 7.3, decision D12): every item
 * must be ticked, for creators and self-approving admins alike, and the
 * checklist is recorded in hunt_safety_checks (migration 093) before the hunt
 * goes out.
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
vi.mock("@/lib/hunts/builder-access", async () =>
  (await import("@/__tests__/support/builder-access")).creatorsHaveAccess()
);
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({
  generalLimiter: { check: async () => {} },
  publishLimiter: { check: async () => {} },
}));
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }) }));

import { POST as publishHunt } from "@/app/api/v1/hunts/[id]/publish/route";
import { PublishSafetyCheck } from "@/components/hunts/publish-safety-check";
import {
  PUBLISH_CHECKLIST,
  PUBLISH_CHECKLIST_VERSION,
  PUBLISH_RESPONSIBILITY_LINE,
} from "@/lib/hunts/safety-checklists";
import { CREATOR_GUIDELINES_PATH, TERMS_CREATOR_ANCHOR, TERMS_PATH } from "@/lib/constants/legal";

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
const ALL = PUBLISH_CHECKLIST.map((i) => i.id);
const STOP = { id: "a", location_id: "l1", metadata: {}, clue_text: "By the old oak", clue_hints: [] };

const publish = (body: unknown) =>
  publishHunt(
    new NextRequest(`http://localhost:3000/api/v1/hunts/${HUNT_ID}/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params
  );

const draft = (owner: string) => ok({ created_by: owner, status: "draft", title: "Campus Walk" });

beforeEach(() => {
  h.user = { id: "teacher-1", role: "teacher" };
});

describe("POST /hunts/{id}/publish: the safety checklist", () => {
  it("refuses without the checklist, records nothing and leaves the hunt alone", async () => {
    const made = install({ hunts: [draft("teacher-1")] });
    const res = await publish({ safety_affirmed: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Tick every item on the safety checklist/);
    expect(made.hunts).toHaveLength(1);
    expect(made.hunt_safety_checks).toBeUndefined();
  });

  it("refuses when one item is missing, and says how many", async () => {
    const made = install({ hunts: [draft("teacher-1")] });
    const res = await publish({ safety_affirmed: true, safety_checks: ALL.slice(1) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(`1 of ${PUBLISH_CHECKLIST.length}`);
    expect(made.hunt_safety_checks).toBeUndefined();
  });

  it("ignores unknown ids: they never stand in for a real item", async () => {
    install({ hunts: [draft("teacher-1")] });
    const res = await publish({ safety_affirmed: true, safety_checks: [...ALL.slice(1), "made_up", 7] });
    expect(res.status).toBe(400);
  });

  it("still requires safety_affirmed", async () => {
    install({ hunts: [draft("teacher-1")] });
    const res = await publish({ safety_checks: ALL });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/safe, accessible ground/);
  });

  it("records the full checklist, then submits the hunt for review", async () => {
    const made = install({ hunts: [draft("teacher-1"), ok({ id: HUNT_ID })], finds: [ok([STOP])] });
    const res = await publish({ safety_affirmed: true, safety_checks: [...ALL].reverse() });
    expect(res.status).toBe(200);
    expect(made.hunt_safety_checks).toHaveLength(1);
    const record = made.hunt_safety_checks[0].insert.mock.calls[0][0];
    expect(record).toMatchObject({
      hunt_id: HUNT_ID,
      user_id: "teacher-1",
      kind: "publish",
      checklist_version: PUBLISH_CHECKLIST_VERSION,
      items: ALL,
    });
    expect(record.outcome).toBeUndefined();
    const update = made.hunts[1].update.mock.calls[0][0];
    expect(update).toMatchObject({ status: "published", review_status: "pending", safety_affirmed_by: "teacher-1" });
    expect(update.safety_affirmed_at).toEqual(expect.any(String));
    // The record is written before the hunt is published.
    const order = h.service.from.mock.calls.map((c) => c[0]);
    expect(order.indexOf("hunt_safety_checks")).toBeLessThan(order.lastIndexOf("hunts"));
  });

  it("asks a self-approving admin for the same checklist, and records it", async () => {
    h.user = { id: "admin-1", role: "admin" };
    install({ hunts: [draft("admin-1")] });
    expect((await publish({ safety_affirmed: true })).status).toBe(400);

    const made = install({ hunts: [draft("admin-1"), ok({ id: HUNT_ID })], finds: [ok([STOP])] });
    const res = await publish({ safety_affirmed: true, safety_checks: ALL });
    expect(res.status).toBe(200);
    expect(made.hunts[1].update.mock.calls[0][0]).toMatchObject({ review_status: "approved", is_public: true });
    expect(made.hunt_safety_checks[0].insert.mock.calls[0][0]).toMatchObject({
      user_id: "admin-1",
      kind: "publish",
      items: ALL,
    });
  });

  it("does not publish when the checklist can't be saved", async () => {
    const made = install({
      hunts: [draft("teacher-1")],
      finds: [ok([STOP])],
      hunt_safety_checks: [{ data: null, error: { message: "relation does not exist" } }],
    });
    const res = await publish({ safety_affirmed: true, safety_checks: ALL });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/safety checklist/);
    expect(made.hunts).toHaveLength(1);
  });
});

describe("PublishSafetyCheck", () => {
  const html = renderToStaticMarkup(createElement(PublishSafetyCheck, { onConfirm: vi.fn(), onCancel: vi.fn() }))
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

  it("shows every checklist item as its own checkbox", () => {
    expect(html.match(/type="checkbox"/g)).toHaveLength(PUBLISH_CHECKLIST.length);
    for (const item of PUBLISH_CHECKLIST) expect(html).toContain(item.text);
  });

  it("keeps Submit disabled until every box is ticked", () => {
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Submit for review<\/button>/);
  });

  it("shows the responsibility line with the Terms linked to the creator rules", () => {
    expect(html).toContain(`href="${TERMS_PATH}${TERMS_CREATOR_ANCHOR}"`);
    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain(PUBLISH_RESPONSIBILITY_LINE);
  });

  it("links to the creator guidelines", () => {
    expect(html).toContain(`href="${CREATOR_GUIDELINES_PATH}"`);
  });
});
