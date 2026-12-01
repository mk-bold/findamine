import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * The per-hunt safety briefing, enforced by POST /api/v1/play/[huntId]/start
 * (plan section 8, decisions D4, D11, D14, D15), and the in-play safety taps
 * recorded by POST /api/v1/play/[huntId]/safety-event (plan 8.6).
 */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));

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
  generalLimiter: { check: async () => {} },
}));
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { POST as startHunt } from "@/app/api/v1/play/[huntId]/start/route";
import { POST as safetyEvent } from "@/app/api/v1/play/[huntId]/safety-event/route";
import { TERMS_VERSION } from "@/lib/constants/legal";
import {
  BRIEFING_COPY,
  DAYLIGHT_ONLY_AFTER_DARK_MESSAGE,
  MAX_SAFETY_EVENTS,
  SAFETY_NOTICE_VERSION,
  currentSafetyAck,
  type NeedsSafetyAckReply,
} from "@/lib/play/safety";

const HUNT = "hunt-1";
const SESSION = "sess-1";
const HOUR = 3_600_000;
// New York: on 2026-12-21 the sun rises 12:16Z and sets 21:31Z (timeanddate.com).
const NYC = { latitude: 40.7128, longitude: -74.006 };
const NOON = Date.parse("2026-12-21T17:00:00.000Z");
const AFTER_SUNSET = Date.parse("2026-12-21T23:00:00.000Z");
const HALF_HOUR_BEFORE_SUNSET = Date.parse("2026-12-21T21:00:00.000Z");

const ACK = { safety_ack: currentSafetyAck() };

function seed(opts: { hunt?: Row; sessions?: Row[]; acks?: Row[]; locations?: Row[] } = {}): SupabaseDouble {
  return installDouble({
    hunts: [
      {
        id: HUNT,
        title: "Old Town Loop",
        status: "published",
        review_status: "approved",
        identity_mode: "real_name",
        play_mode: "solo",
        created_by: "creator",
        deleted_at: null,
        estimated_duration_min: 90,
        metadata: {},
        ...opts.hunt,
      },
    ],
    play_sessions: opts.sessions ?? [],
    safety_acknowledgements: opts.acks ?? [],
    finds: ["f0", "f1", "f2"].map((id, i) => ({
      id, hunt_id: HUNT, sort_order: i, deleted_at: null, location_id: `loc-${i}`, task_id: null, primer_id: null,
    })),
    locations: opts.locations ?? [
      { id: "loc-0", ...NYC, safety_notes: "Cross at the light.", hazard_flags: ["near_traffic"] },
      { id: "loc-1", latitude: 40.713, longitude: -74.005, safety_notes: null, hazard_flags: ["near_water"] },
      { id: "loc-2", latitude: 40.714, longitude: -74.004, safety_notes: "Stay behind the rail.", hazard_flags: ["near_water"] },
    ],
  });
}

function post(path: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const playParams = { params: Promise.resolve({ huntId: HUNT }) };
const start = (body: unknown = {}) => startHunt(post("/start", body), playParams);

/** An active session of u1's, as before the briefing (no acknowledgement). */
const session = (extra: Row = {}): Row => ({
  id: SESSION, hunt_id: HUNT, user_id: "u1", status: "active", started_at: new Date(NOON - 2 * HOUR).toISOString(),
  codename: null, metadata: { clue_delivery: "fixed_order" }, ...extra,
});

/** The first play session's metadata. */
const metaOf = (db: SupabaseDouble): Row => db.table("play_sessions")[0].metadata as Row;

const ackRow = (at: number, extra: Row = {}): Row => ({
  id: `ack-${at}`, user_id: "u1", hunt_id: HUNT, play_session_id: SESSION, notice_version: SAFETY_NOTICE_VERSION,
  terms_version: TERMS_VERSION, variant: "adult", context: "new_session", shown: {}, acknowledged_at: new Date(at).toISOString(),
  ...extra,
});

beforeEach(() => {
  h.user = { id: "u1", role: "adult" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a new session needs the safety briefing", () => {
  it("is refused without an acknowledgement, with the facts the briefing shows", async () => {
    const db = seed();
    const res = await start();
    expect(res.status).toBe(428);
    const body = (await res.json()) as NeedsSafetyAckReply;
    expect(body.needs_safety_ack).toBe(true);
    expect(body.context).toBe("new_session");
    expect(body.notice_version).toBe(SAFETY_NOTICE_VERSION);
    expect(body.terms_version).toBe(TERMS_VERSION);
    expect(body.briefing).toEqual({
      hunt_title: "Old Town Loop",
      stop_count: 3,
      stops_with_notes: 2,
      hazard_lines: ["1 stop is near traffic.", "2 stops are near water."],
      daylight_only: false,
      dark: "none",
      variant: "adult",
    });
    expect(db.table("play_sessions")).toHaveLength(0);
    expect(db.table("safety_acknowledgements")).toHaveLength(0);
  });

  it("refuses an acknowledgement of an older notice or terms version", async () => {
    const db = seed();
    for (const stale of [
      { notice_version: 1, terms_version: TERMS_VERSION },
      { notice_version: SAFETY_NOTICE_VERSION, terms_version: "2020-01-01" },
      true,
      "yes",
    ]) {
      expect((await start({ safety_ack: stale })).status).toBe(428);
    }
    expect(db.table("play_sessions")).toHaveLength(0);
  });

  it("with a current acknowledgement, writes it into the new session and a safety_acknowledgements row", async () => {
    const db = seed();
    const res = await start(ACK);
    expect(res.status).toBe(201);
    const [created] = db.table("play_sessions");
    expect((created.metadata as Row).safety_ack).toMatchObject({
      notice_version: SAFETY_NOTICE_VERSION,
      terms_version: TERMS_VERSION,
      variant: "adult",
      context: "new_session",
      acknowledged_at: new Date(NOON).toISOString(),
      shown: {
        lines: [
          "2 stops have safety notes from the creator. You'll see each one as you head there.",
          "1 stop is near traffic.",
          "2 stops are near water.",
        ],
        stop_count: 3,
        stops_with_notes: 2,
        dark: "none",
        daylight_only: false,
        parent_line: false,
        platform: "web",
      },
    });
    const rows = db.table("safety_acknowledgements");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: "u1",
      hunt_id: HUNT,
      play_session_id: created.id,
      notice_version: SAFETY_NOTICE_VERSION,
      terms_version: TERMS_VERSION,
      variant: "adult",
      context: "new_session",
    });
    // No location, IP address or device id with it.
    expect(JSON.stringify(rows[0])).not.toMatch(/latitude|longitude|"ip"|device/);
  });

  it("a variant the client sends is ignored: the server decides it from the account", async () => {
    const db = seed();
    expect((await start({ safety_ack: currentSafetyAck("child") })).status).toBe(201);
    expect(db.table("safety_acknowledgements")[0].variant).toBe("adult");
  });

  it("shows child accounts the child version, and teens the parent line", async () => {
    h.user = { id: "u1", role: "child" };
    seed();
    const child = (await (await start()).json()) as NeedsSafetyAckReply;
    expect(child.briefing.variant).toBe("child");

    h.user = { id: "u1", role: "teen" };
    const db = seed();
    const teen = (await (await start()).json()) as NeedsSafetyAckReply;
    expect(teen.briefing.variant).toBe("teen");
    expect((await start(ACK)).status).toBe(201);
    expect(db.table("safety_acknowledgements")[0]).toMatchObject({ variant: "teen", shown: { parent_line: true } });
  });

  it("comes after the explorer-name check, and the random name is picked only after the tap", async () => {
    const assign = vi.fn(() => "Azure Fox");
    const db = installDouble(
      {
        hunts: [{ id: HUNT, title: "Named", status: "published", review_status: "approved", identity_mode: "codename_chosen", play_mode: "solo", metadata: {} }],
        play_sessions: [],
      },
      { rpc: { assign_random_codename: assign } }
    );
    expect((await start()).status).toBe(400); // needs_codename first
    expect((await start({ assign_codename: true })).status).toBe(428);
    expect(assign).not.toHaveBeenCalled();
    expect((await start({ assign_codename: true, ...ACK })).status).toBe(201);
    expect(db.table("play_sessions")[0].codename).toBe("Azure Fox");
  });

  it("tells a taken explorer name apart from the other refusals", async () => {
    installDouble({
      hunts: [{ id: HUNT, title: "Named", status: "published", review_status: "approved", identity_mode: "codename_chosen", play_mode: "solo", metadata: {} }],
      play_sessions: [{ id: "s-2", hunt_id: HUNT, user_id: "u2", status: "active", codename: "Swift Otter" }],
    });
    const res = await start({ codename: "Swift Otter", ...ACK });
    expect(res.status).toBe(409);
    expect((await res.json()).codename_taken).toBe(true);
  });
});

describe("a resume (D14)", () => {
  it("needs nothing when the last acknowledgement is under 12 hours old", async () => {
    const db = seed({ sessions: [session()], acks: [ackRow(NOON - 11 * HOUR)] });
    const res = await start();
    expect(res.status).toBe(200);
    expect((await res.json()).resumed).toBe(true);
    expect(db.table("safety_acknowledgements")).toHaveLength(1);
  });

  it("also counts the acknowledgement written into the session itself", async () => {
    const metadata = { safety_ack: { acknowledged_at: new Date(NOON - HOUR).toISOString() } };
    seed({ sessions: [session({ metadata })] });
    expect((await start()).status).toBe(200);
  });

  it("shows the briefing again after 12 hours, and records the tap as a resume", async () => {
    const db = seed({ sessions: [session()], acks: [ackRow(NOON - 13 * HOUR)] });
    const res = await start();
    expect(res.status).toBe(428);
    const body = (await res.json()) as NeedsSafetyAckReply;
    expect(body.context).toBe("resume");
    expect(body.briefing.stop_count).toBe(3);

    const again = await start(ACK);
    expect(again.status).toBe(200);
    expect((await again.json()).resumed).toBe(true);
    const rows = db.table("safety_acknowledgements");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ user_id: "u1", play_session_id: SESSION, context: "resume" });
  });

  it("shows it to a session from before the briefing existed", async () => {
    seed({ sessions: [session()] });
    expect((await start()).status).toBe(428);
  });

  it("only looks at the caller's own acknowledgements: a teammate's tap never counts", async () => {
    seed({ sessions: [session()], acks: [ackRow(NOON - HOUR, { user_id: "u2" })] });
    expect((await start()).status).toBe(428);
  });
});

describe("daylight (D15)", () => {
  it("refuses a new session of a daylight-only hunt after sunset at the first stop", async () => {
    vi.setSystemTime(AFTER_SUNSET);
    const db = seed({ hunt: { metadata: { daylight_only: true } } });
    const res = await start(ACK);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: DAYLIGHT_ONLY_AFTER_DARK_MESSAGE, daylight_only_after_dark: true });
    expect(db.table("play_sessions")).toHaveLength(0);
  });

  it("treats a hunt with a stop unlit at night as daylight only", async () => {
    vi.setSystemTime(AFTER_SUNSET);
    seed({
      locations: [
        { id: "loc-0", ...NYC, safety_notes: null, hazard_flags: [] },
        { id: "loc-1", ...NYC, safety_notes: null, hazard_flags: ["unlit_at_night"] },
        { id: "loc-2", ...NYC, safety_notes: null, hazard_flags: [] },
      ],
    });
    expect((await start(ACK)).status).toBe(409);
  });

  it("lets the same hunt start in daylight, and says so in the briefing", async () => {
    seed({ hunt: { metadata: { daylight_only: true } } });
    const body = (await (await start()).json()) as NeedsSafetyAckReply;
    expect(body.briefing).toMatchObject({ daylight_only: true, dark: "none" });
  });

  it("never refuses a resume, only warns", async () => {
    vi.setSystemTime(AFTER_SUNSET);
    const db = seed({ hunt: { metadata: { daylight_only: true } }, sessions: [session()] });
    const res = await start();
    expect(res.status).toBe(428);
    expect(((await res.json()) as NeedsSafetyAckReply).briefing.dark).toBe("now");
    expect((await start(ACK)).status).toBe(200);
    expect(db.table("play_sessions")).toHaveLength(1);
  });

  it("warns that it will be dark before the finish when sunset falls inside the hunt's time", async () => {
    vi.setSystemTime(HALF_HOUR_BEFORE_SUNSET);
    seed();
    const body = (await (await start()).json()) as NeedsSafetyAckReply;
    expect(body.briefing.dark).toBe("before_finish");
  });

  it("warns that it is already dark on an ordinary hunt, without refusing it", async () => {
    vi.setSystemTime(AFTER_SUNSET);
    seed();
    const body = (await (await start()).json()) as NeedsSafetyAckReply;
    expect(body.briefing.dark).toBe("now");
    expect((await start(ACK)).status).toBe(201);
  });
});

describe("POST /play/[huntId]/safety-event", () => {
  const send = (body: unknown) => safetyEvent(post("/safety-event", body), playParams);

  it("appends the tap with the server's time and keeps the rest of the metadata", async () => {
    const db = seed({ sessions: [session()] });
    const res = await send({ type: "speed_passenger" });
    expect(res.status).toBe(200);
    expect(metaOf(db)).toEqual({
      clue_delivery: "fixed_order",
      safety_events: [{ type: "speed_passenger", at: new Date(NOON).toISOString() }],
    });
    await send({ type: "speed_pause" });
    expect((metaOf(db).safety_events as Row[]).map((e) => e.type)).toEqual([
      "speed_passenger",
      "speed_pause",
    ]);
  });

  it("keeps only the newest events", async () => {
    const old = Array.from({ length: MAX_SAFETY_EVENTS }, (_, i) => ({ type: "speed_passenger", at: `old-${i}` }));
    const db = seed({ sessions: [session({ metadata: { safety_events: old } })] });
    await send({ type: "speed_pause" });
    const events = metaOf(db).safety_events as Row[];
    expect(events).toHaveLength(MAX_SAFETY_EVENTS);
    expect(events[0].at).toBe("old-1");
    expect(events.at(-1)?.type).toBe("speed_pause");
  });

  it("accepts only the fixed list of types", async () => {
    const db = seed({ sessions: [session()] });
    for (const body of [{ type: "speed" }, { type: 5 }, {}, null]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(metaOf(db).safety_events).toBeUndefined();
  });

  it("writes only the caller's own active session", async () => {
    const db = seed({ sessions: [session({ user_id: "u2" })] });
    expect((await send({ type: "speed_pause" })).status).toBe(404);
    expect(metaOf(db).safety_events).toBeUndefined();
  });

  it("needs a signed-in player", async () => {
    h.user = null;
    seed({ sessions: [session()] });
    expect((await send({ type: "speed_pause" })).status).toBe(401);
  });

  it("stores no speed or location, even when a client sends them", async () => {
    const db = seed({ sessions: [session()] });
    await send({ type: "speed_passenger", speed: 40, latitude: 1, longitude: 2 });
    expect(metaOf(db).safety_events).toEqual([
      { type: "speed_passenger", at: new Date(NOON).toISOString() },
    ]);
  });
});

describe("briefing copy", () => {
  it("names the exact button in the sentence above it (plan 8.3)", () => {
    expect(BRIEFING_COPY.agreeLead).toContain(`"${BRIEFING_COPY.agreeButton}"`);
  });
});
