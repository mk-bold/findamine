import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Stop safety reports (plan 8.6, decision D13): the three safety reasons are
 * for hunt stops only, two different players reporting a stop as unsafe or
 * private property hide it, and the alert emails carry no reported text.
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
vi.mock("@/lib/utils/rate-limit", () => ({ authLimiter: { check: async () => {} } }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    h.after.push(fn);
  },
}));
vi.mock("@/lib/services/email", () => ({ sendEmail }));

beforeAll(() => {
  // In-memory alert throttle only: nothing here may reach a real Redis.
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

import { POST as report } from "@/app/api/v1/reports/route";
import { resetAlertThrottleForTests } from "@/lib/moderation/alert-throttle";
import { checkAutoHold } from "@/lib/safety/stop-holds";
import { STOP_SAFETY_ONLY_MESSAGE } from "@/lib/safety/file-report";
import { buildStopSafetyReportEmail, buildStopHoldAlertEmail, buildCreatorStopHoldEmail } from "@/lib/moderation/notify";

const ADMIN = "a0000000-0000-4000-8000-000000000001";
const CREATOR = "c0000000-0000-4000-8000-000000000001";
const P1 = "10000000-0000-4000-8000-000000000001";
const P2 = "20000000-0000-4000-8000-000000000002";
const P3 = "30000000-0000-4000-8000-000000000003";
const HUNT = "b0000000-0000-4000-8000-000000000001";
const FIND = "f0000000-0000-4000-8000-000000000001";
const FIND2 = "f0000000-0000-4000-8000-000000000002";

const CLUE = "SECRET-CLUE behind the old mill";
const COMMENT = "SECRET-COMMENT a man yelled at us from 12 Elm St";
const REPORTER_NAME = "Reporter Rita";

function seed(extra: Record<string, Row[]> = {}): SupabaseDouble {
  const players = [P1, P2, P3];
  return installDouble(
    {
      users: [
        { id: ADMIN, role: "admin", email: "admin@example.com", display_name: "Admin Al", deleted_at: null },
        { id: CREATOR, role: "adult", email: "creator@example.com", display_name: "Creator Cy", deleted_at: null },
        ...players.map((id) => ({ id, role: "adult", email: `${id}@example.com`, display_name: REPORTER_NAME, deleted_at: null })),
      ],
      hunts: [{ id: HUNT, title: "Mill Hunt", created_by: CREATOR, deleted_at: null }],
      finds: [
        { id: FIND, hunt_id: HUNT, sort_order: 0, clue_text: CLUE, deleted_at: null },
        { id: FIND2, hunt_id: HUNT, sort_order: 1, clue_text: "Second clue", deleted_at: null },
      ],
      play_sessions: players.map((id) => ({ id: `s-${id}`, hunt_id: HUNT, user_id: id, status: "active" })),
      // Every player has started the first stop, so the report keeps its clue.
      find_completions: players.map((id) => ({ id: `c-${id}`, play_session_id: `s-${id}`, find_id: FIND })),
      moderation_reports: [],
      stop_safety_holds: [],
      removal_requests: [],
      notifications: [],
      user_blocks: [],
      ...extra,
    },
    {
      embeds: { finds: { hunts: { table: "hunts", localKey: "hunt_id" } } },
      unique: { stop_safety_holds: [["find_id", "released_at"]] },
    }
  );
}

function req(body: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function reportAs(userId: string, body: Row) {
  h.user = { id: userId, role: "adult" };
  return report(req({ target_type: "find", target_id: FIND, ...body }));
}

/** Run what the route left for after the response (the alerts). */
async function flushAfter() {
  const tasks = h.after.splice(0);
  for (const task of tasks) await task();
}

const openHolds = (db: SupabaseDouble) => db.where("stop_safety_holds", (r) => r.released_at == null);
const emails = () => sendEmail.mock.calls.map(([email]) => email);

beforeEach(() => {
  h.user = null;
  h.after = [];
  sendEmail.mockClear();
  resetAlertThrottleForTests();
});

describe("stop safety reasons", () => {
  it("are accepted for a hunt stop and stored like any stop report", async () => {
    const db = seed();
    const res = await reportAs(P1, { category: "unsafe_place", comment: COMMENT });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.message).toBe("Thanks for telling us. Our team will check this stop.");
    const [row] = db.table("moderation_reports");
    expect(row).toMatchObject({ entity_type: "content", entity_id: FIND, reason: "unsafe_place", status: "pending" });
  });

  it.each(["unsafe_place", "private_property", "closed_changed"])("%s is refused for anything that isn't a stop", async (category) => {
    const db = seed();
    h.user = { id: P1, role: "adult" };
    const res = await report(req({ category, target_type: "hunt", target_id: HUNT }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(STOP_SAFETY_ONLY_MESSAGE);
    expect(db.table("moderation_reports")).toHaveLength(0);
  });

  it("the old content reasons still work on a stop", async () => {
    const db = seed();
    const res = await reportAs(P1, { category: "inappropriate" });
    expect(res.status).toBe(200);
    expect(db.table("moderation_reports")[0]).toMatchObject({ reason: "inappropriate" });
    expect(openHolds(db)).toHaveLength(0);
  });
});

describe("automatic hold (D13)", () => {
  it("the first report does not hide the stop, a second player's does", async () => {
    const db = seed();
    await reportAs(P1, { category: "unsafe_place" });
    expect(openHolds(db)).toHaveLength(0);

    await reportAs(P2, { category: "private_property" });
    const holds = openHolds(db);
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ find_id: FIND, hunt_id: HUNT, reason: "unsafe_reports", report_count: 2, held_by: null });
  });

  it("the same player reporting twice does not hide the stop", async () => {
    const db = seed();
    await reportAs(P1, { category: "unsafe_place" });
    await reportAs(P1, { category: "private_property" });
    expect(openHolds(db)).toHaveLength(0);
  });

  it("a closed or changed report does not count toward hiding", async () => {
    const db = seed();
    await reportAs(P1, { category: "unsafe_place" });
    await reportAs(P2, { category: "closed_changed" });
    expect(openHolds(db)).toHaveLength(0);
  });

  it("dismissed reports don't count", async () => {
    const db = seed({
      moderation_reports: [
        { id: "r-old", reporter_id: P2, entity_type: "content", entity_id: FIND, reason: "unsafe_place", status: "dismissed", created_at: "2026-11-01T00:00:00.000Z" },
      ],
    });
    await reportAs(P1, { category: "unsafe_place" });
    expect(openHolds(db)).toHaveLength(0);
    expect(await checkAutoHold(db.client as never, FIND)).toMatchObject({ held: false, reportCount: 1 });
  });

  it("reports from before an admin showed the stop again don't count again", async () => {
    const db = seed({
      moderation_reports: [
        { id: "r1", reporter_id: P1, entity_type: "content", entity_id: FIND, reason: "unsafe_place", status: "actioned", created_at: "2026-11-01T00:00:00.000Z" },
        { id: "r2", reporter_id: P2, entity_type: "content", entity_id: FIND, reason: "unsafe_place", status: "actioned", created_at: "2026-11-02T00:00:00.000Z" },
      ],
      stop_safety_holds: [
        { id: "h-old", find_id: FIND, hunt_id: HUNT, reason: "unsafe_reports", report_count: 2, held_at: "2026-11-02T00:00:00.000Z", released_at: "2026-11-03T00:00:00.000Z", release_note: "Fence fixed" },
      ],
    });
    await reportAs(P3, { category: "unsafe_place" });
    expect(openHolds(db)).toHaveLength(0);
    await reportAs(P1, { category: "unsafe_place" });
    expect(openHolds(db)).toHaveLength(1);
  });

  it("a third report on a held stop places no second hold and sends no second hold alert", async () => {
    const db = seed();
    await reportAs(P1, { category: "unsafe_place" });
    await reportAs(P2, { category: "unsafe_place" });
    await flushAfter();
    const sentBefore = sendEmail.mock.calls.length;
    await reportAs(P3, { category: "unsafe_place" });
    await flushAfter();
    expect(openHolds(db)).toHaveLength(1);
    // The third report is on a stop that's already hidden: at most a per-stop report alert, which the first used up.
    expect(sendEmail.mock.calls.length).toBe(sentBefore);
  });
});

describe("alert emails", () => {
  it("a stop safety report emails admins at once, at most once per stop per hour", async () => {
    seed();
    await reportAs(P1, { category: "unsafe_place", comment: COMMENT });
    await flushAfter();
    expect(emails()).toHaveLength(1);
    expect(emails()[0]).toMatchObject({ to: "admin@example.com", subject: "Findamine stop safety report: Unsafe place" });

    await reportAs(P1, { category: "closed_changed", comment: COMMENT });
    await flushAfter();
    expect(emails()).toHaveLength(1);

    h.user = { id: P1, role: "adult" };
    await report(req({ category: "closed_changed", target_type: "find", target_id: FIND2 }));
    await flushAfter();
    expect(emails()).toHaveLength(2);
  });

  it("a hold emails admins and the creator, with no reported text, names or comment", async () => {
    const db = seed();
    await reportAs(P1, { category: "unsafe_place", comment: COMMENT });
    await flushAfter();
    sendEmail.mockClear();
    await reportAs(P2, { category: "private_property", comment: COMMENT });
    await flushAfter();

    const sent = emails();
    expect(sent.map((e) => e.to).sort()).toEqual(["admin@example.com", "creator@example.com"]);
    expect(sent.find((e) => e.to === "admin@example.com")?.subject).toBe("Findamine hid a stop for a safety check");
    expect(sent.find((e) => e.to === "creator@example.com")?.subject).toBe("A stop in your Findamine hunt is hidden for now");
    for (const email of sent) {
      const text = `${email.subject} ${email.html}`;
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain(REPORTER_NAME);
      expect(text).not.toContain("Mill Hunt");
      expect(text).not.toContain(P1);
      expect(text).not.toContain(P2);
    }
    expect(sent.find((e) => e.to === "admin@example.com")?.html).toContain("/admin/moderation/safety");

    // In-app notices: the admin's points at the stop, the creator's at the hunt. No reported text either.
    const notices = db.table("notifications");
    expect(notices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user_id: ADMIN, type: "stop_safety_review", entity_type: "find", entity_id: FIND }),
        expect.objectContaining({ user_id: CREATOR, type: "stop_safety_hold", entity_type: "hunt", entity_id: HUNT }),
      ])
    );
    expect(JSON.stringify(notices)).not.toContain("SECRET");
    expect(JSON.stringify(notices)).not.toContain(REPORTER_NAME);
  });

  it("the email builders take only fixed labels and counts", () => {
    const report = buildStopSafetyReportEmail("<script>x</script>", 3);
    expect(report.html).not.toContain("<script>");
    expect(report.subject).toBe("Findamine stop safety report: Stop safety");
    expect(report.html).toContain("/admin/moderation/safety");

    const hold = buildStopHoldAlertEmail({ reason: "unsafe_reports", reportCount: 2 }, 1);
    expect(hold.html).toContain("/admin/moderation/safety");

    const creator = buildCreatorStopHoldEmail({ reason: "unsafe_reports", huntId: HUNT, stopNumber: 2 });
    expect(creator.html).toContain(`/dashboard/hunts/${HUNT}`);
    expect(creator.html).toContain("keep their points");
  });
});
