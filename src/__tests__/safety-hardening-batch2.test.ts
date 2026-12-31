import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installDouble } from "@/__tests__/support/supabase-double";

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; display_name?: string; email?: string },
  notifyReviewers: vi.fn(async () => {}),
  sendEmail: vi.fn(async (_msg: { to: string; subject: string; html: string }) => {
    void _msg;
    return { success: true };
  }),
  afterFns: [] as Array<() => unknown>,
}));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});
vi.mock("@/lib/hunts/builder-access", async () =>
  (await import("@/__tests__/support/builder-access")).creatorsHaveAccess()
);
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: () => {} }));
vi.mock("@/lib/utils/rate-limit", () => ({
  generalLimiter: { check: async () => {} },
  appFeedbackLimiter: { check: async () => {} },
  appFeedbackAnonLimiter: { checkKey: async () => {} },
  getClientIp: () => "127.0.0.1",
  hashIp: () => "hashed",
}));
vi.mock("@/lib/moderation/notify", () => ({
  notifyReviewersOfPendingHunt: h.notifyReviewers,
}));
vi.mock("@/lib/services/email", () => ({
  sendEmail: h.sendEmail,
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (fn: () => unknown) => h.afterFns.push(fn) };
});

import { alertOverdueRemovalRequests } from "@/lib/safety/overdue-alerts";
import { POST as appealHunt } from "@/app/api/v1/hunts/[id]/appeal/route";
import { POST as submitFeedback } from "@/app/api/v1/app-feedback/route";
import { loadSafetyQueue } from "@/lib/safety/safety-queue";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { CONTACT_EMAIL } from "@/lib/constants/legal";

const HUNT = "11111111-1111-4111-8111-111111111111";
const FIND = "22222222-2222-4222-8222-222222222222";

function req(path: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  h.user = { id: "creator-1", role: "hunt_creator", display_name: "Creator" };
  h.notifyReviewers.mockClear();
  h.sendEmail.mockClear();
  h.afterFns = [];
});

describe("overdue removal request alerts (#6)", () => {
  it("alerts support once when a pending removal request passes its 2-business-day deadline", async () => {
    const now = new Date("2026-12-08T15:00:00.000Z");
    const db = installDouble({
      removal_requests: [
        {
          id: "req-overdue",
          status: "pending",
          respond_by: "2026-12-07T15:00:00.000Z",
          reason: "near_home",
          created_at: "2026-12-03T15:00:00.000Z",
          overdue_alerted_at: null,
        },
        {
          id: "req-future",
          status: "pending",
          respond_by: "2026-12-10T15:00:00.000Z",
          reason: "unsafe",
          created_at: "2026-12-08T12:00:00.000Z",
          overdue_alerted_at: null,
        },
      ],
    });

    const first = await alertOverdueRemovalRequests(db.client as never, { now });
    expect(first).toEqual({ overdueCount: 1, alertedCount: 1 });
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0][0].to).toBe(CONTACT_EMAIL);
    expect(h.sendEmail.mock.calls[0][0].html).toContain("/admin/moderation/safety");
    expect(db.table("removal_requests").find((r) => r.id === "req-overdue")?.overdue_alerted_at).toBe(
      now.toISOString()
    );

    const second = await alertOverdueRemovalRequests(db.client as never, { now });
    expect(second).toEqual({ overdueCount: 0, alertedCount: 0 });
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("creator appeal ('Ask for another look') (#7)", () => {
  it("sends a rejected hunt back to pending review with the creator's note", async () => {
    const db = installDouble({
      hunts: [
        {
          id: HUNT,
          title: "Park Walk",
          created_by: "creator-1",
          status: "published",
          review_status: "rejected",
          review_reason: "Check stop 2",
          metadata: { scoring_version: 2 },
          deleted_at: null,
        },
      ],
    });

    const res = await appealHunt(req(`/api/v1/hunts/${HUNT}/appeal`, { note: "Moved stop 2 to the plaza." }), {
      params: Promise.resolve({ id: HUNT }),
    });
    expect(res.status).toBe(200);
    const hunt = db.table("hunts")[0];
    expect(hunt.review_status).toBe("pending");
    expect((hunt.metadata as Record<string, unknown>).review_appeal).toMatchObject({
      note: "Moved stop 2 to the plaza.",
      previous_reason: "Check stop 2",
    });
    for (const fn of h.afterFns) await fn();
    expect(h.notifyReviewers).toHaveBeenCalledWith(expect.anything(), HUNT);
  });

  it("records a creator appeal on a hidden stop and alerts support", async () => {
    const db = installDouble({
      hunts: [
        {
          id: HUNT,
          title: "Park Walk",
          created_by: "creator-1",
          status: "published",
          review_status: "approved",
          deleted_at: null,
        },
      ],
      finds: [{ id: FIND, hunt_id: HUNT, deleted_at: null }],
      stop_safety_holds: [
        {
          id: "hold-1",
          find_id: FIND,
          hunt_id: HUNT,
          reason: "unsafe_reports",
          report_count: 2,
          held_at: "2026-12-03T12:00:00.000Z",
          released_at: null,
        },
      ],
    });

    const res = await appealHunt(
      req(`/api/v1/hunts/${HUNT}/appeal`, { find_id: FIND, note: "Gate is open again." }),
      { params: Promise.resolve({ id: HUNT }) }
    );
    expect(res.status).toBe(200);
    expect(db.table("stop_safety_holds")[0]).toMatchObject({
      appeal_note: "Gate is open again.",
      appealed_by: "creator-1",
    });
    for (const fn of h.afterFns) await fn();
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0][0].html).toContain("/admin/moderation/safety");
  });

  it("refuses appeals from non-owners", async () => {
    h.user = { id: "other-creator", role: "hunt_creator" };
    installDouble({
      hunts: [
        {
          id: HUNT,
          title: "Park Walk",
          created_by: "creator-1",
          status: "published",
          review_status: "rejected",
          deleted_at: null,
        },
      ],
    });
    const res = await appealHunt(req(`/api/v1/hunts/${HUNT}/appeal`, {}), { params: Promise.resolve({ id: HUNT }) });
    expect(res.status).toBe(403);
  });
});

describe("safety feedback checkbox routing (#8)", () => {
  it("renders 'This is about safety' on FeedbackForm", () => {
    const html = renderToStaticMarkup(
      createElement(FeedbackForm, { fromPath: "/play/h1", offerContact: true, signedIn: true })
    );
    expect(html).toContain('name="is_safety"');
    expect(html).toContain("This is about safety");
  });

  it("stores is_safety, emails the safety queue alert, and loads into loadSafetyQueue", async () => {
    h.user = { id: "u1", role: "adult" };
    const db = installDouble({
      app_feedback: [],
      stop_safety_holds: [],
      moderation_reports: [],
      removal_requests: [],
    });

    const res = await submitFeedback(
      req("/api/v1/app-feedback", {
        type: "other",
        message: "Construction fence around stop 3",
        is_safety: true,
        path: "/play/h1",
      })
    );
    expect(res.status).toBe(201);
    expect(db.table("app_feedback")[0]).toMatchObject({
      kind: "other",
      is_safety: true,
      status: "new",
    });

    for (const fn of h.afterFns) await fn();
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0][0].html).toContain("/admin/moderation/safety");

    const q = await loadSafetyQueue(db.client as never);
    expect(q.safety_feedback).toHaveLength(1);
    expect(q.safety_feedback[0].message).toBe("Construction fence around stop 3");
    expect(q.pending_count).toBe(1);
  });
});
