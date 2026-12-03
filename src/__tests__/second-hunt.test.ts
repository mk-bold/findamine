import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * The Getaway is everyone's second hunt (Mark, 2026-12-03): it can't be
 * started until the player has finished another hunt, and the summary of a
 * first hunt points to it.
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
import { GET as nextHunt } from "@/app/api/v1/play/next-hunt/route";
import { currentSafetyAck } from "@/lib/play/safety";
import { NextHuntButton } from "@/components/play/next-hunt-link";
import { PlayNeedsFirstHunt } from "@/components/play/play-states";
import {
  NEEDS_FIRST_HUNT_DB_MESSAGE,
  NEEDS_FIRST_HUNT_MESSAGE,
  SECOND_HUNT_ID,
  blockedFromSecondHunt,
  hasFinishedFirstHunt,
  nextHuntAfter,
} from "@/lib/hunts/second-hunt";

const GETAWAY = SECOND_HUNT_ID;
const FIRST = "first-hunt";
const NOON = Date.parse("2026-12-21T19:00:00.000Z");

const hunt = (id: string, title: string): Row => ({
  id,
  title,
  status: "published",
  review_status: "approved",
  identity_mode: "real_name",
  play_mode: "solo",
  created_by: "creator",
  deleted_at: null,
  estimated_duration_min: 45,
  metadata: {},
  starts_at: null,
  ends_at: null,
});

function seed(sessions: Row[] = []): SupabaseDouble {
  return installDouble({
    hunts: [hunt(GETAWAY, "The Getaway"), hunt(FIRST, "Four Finds")],
    play_sessions: sessions,
    safety_acknowledgements: [],
    finds: [GETAWAY, FIRST].flatMap((huntId) =>
      [0, 1].map((i) => ({ id: `${huntId}-f${i}`, hunt_id: huntId, sort_order: i, deleted_at: null, location_id: null }))
    ),
    locations: [],
    stop_safety_holds: [],
  });
}

const session = (huntId: string, status: string, extra: Row = {}): Row => ({
  id: `s-${huntId}-${status}`,
  hunt_id: huntId,
  user_id: "u1",
  status,
  codename: null,
  started_at: new Date(NOON - 3_600_000).toISOString(),
  metadata: {},
  ...extra,
});

const start = (huntId: string, body: unknown = {}) =>
  startHunt(
    new NextRequest(`http://localhost:3000/api/v1/play/${huntId}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ huntId }) }
  );

const next = (after: string) => nextHunt(new NextRequest(`http://localhost:3000/api/v1/play/next-hunt?after=${after}`));

beforeEach(() => {
  h.user = { id: "u1", role: "adult" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("second-hunt rules", () => {
  it("counts only a finished hunt other than The Getaway as a first hunt", () => {
    expect(hasFinishedFirstHunt([])).toBe(false);
    expect(hasFinishedFirstHunt([{ hunt_id: FIRST, status: "active" }])).toBe(false);
    expect(hasFinishedFirstHunt([{ hunt_id: GETAWAY, status: "completed" }])).toBe(false);
    expect(hasFinishedFirstHunt([{ hunt_id: FIRST, status: "completed" }])).toBe(true);
  });

  it("blocks only The Getaway, and never admins or researchers", () => {
    expect(blockedFromSecondHunt(FIRST, "adult", [])).toBe(false);
    expect(blockedFromSecondHunt(GETAWAY, "adult", [])).toBe(true);
    expect(blockedFromSecondHunt(GETAWAY, "teen", [{ hunt_id: FIRST, status: "completed" }])).toBe(false);
    expect(blockedFromSecondHunt(GETAWAY, "admin", [])).toBe(false);
    expect(blockedFromSecondHunt(GETAWAY, "researcher", [])).toBe(false);
    expect(blockedFromSecondHunt(GETAWAY, "teacher", [])).toBe(true);
  });

  it("suggests The Getaway after a first hunt, until it is finished", () => {
    const first = [{ hunt_id: FIRST, status: "completed" }];
    expect(nextHuntAfter(FIRST, first)).toEqual({ id: GETAWAY, title: "The Getaway" });
    expect(nextHuntAfter(GETAWAY, first)).toBeNull();
    expect(nextHuntAfter(FIRST, [])).toBeNull();
    expect(nextHuntAfter(FIRST, [...first, { hunt_id: GETAWAY, status: "completed" }])).toBeNull();
  });

  it("uses plain player-facing words", () => {
    for (const text of [NEEDS_FIRST_HUNT_MESSAGE, NEEDS_FIRST_HUNT_DB_MESSAGE]) {
      expect(text).not.toMatch(/—|–/);
    }
  });
});

describe("starting The Getaway", () => {
  it("is refused before a first hunt is finished, before the safety briefing", async () => {
    const db = seed([session(FIRST, "active")]);
    const res = await start(GETAWAY, { safety_ack: currentSafetyAck() });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: NEEDS_FIRST_HUNT_MESSAGE, needs_first_hunt: true });
    expect(db.table("play_sessions").filter((s) => s.hunt_id === GETAWAY)).toHaveLength(0);
    expect(db.table("safety_acknowledgements")).toHaveLength(0);
  });

  it("goes ahead after a first hunt is finished", async () => {
    const db = seed([session(FIRST, "completed")]);
    expect((await start(GETAWAY)).status).toBe(428); // the safety briefing comes next
    expect((await start(GETAWAY, { safety_ack: currentSafetyAck() })).status).toBe(201);
    expect(db.table("play_sessions").filter((s) => s.hunt_id === GETAWAY)).toHaveLength(1);
  });

  it("lets admins and researchers through", async () => {
    for (const role of ["admin", "researcher"]) {
      h.user = { id: "u1", role };
      seed();
      expect((await start(GETAWAY)).status).toBe(428);
    }
  });

  it("never refuses a resume or any other hunt", async () => {
    seed([session(GETAWAY, "active")]);
    expect((await start(GETAWAY)).status).not.toBe(409);
    seed();
    expect((await start(FIRST)).status).toBe(428);
  });
});

describe("the next hunt after a summary", () => {
  it("is The Getaway after a first hunt", async () => {
    seed([session(FIRST, "completed")]);
    expect(await (await next(FIRST)).json()).toEqual({ next: { id: GETAWAY, title: "The Getaway" } });
  });

  it("is nothing after The Getaway, once it is finished, or while it is closed", async () => {
    seed([session(FIRST, "completed"), session(GETAWAY, "completed")]);
    expect(await (await next(GETAWAY)).json()).toEqual({ next: null });
    expect(await (await next(FIRST)).json()).toEqual({ next: null });

    const db = seed([session(FIRST, "completed")]);
    db.table("hunts").find((r) => r.id === GETAWAY)!.status = "draft";
    expect(await (await next(FIRST)).json()).toEqual({ next: null });
  });

  it("needs a signed-in player", async () => {
    h.user = null;
    seed();
    expect((await next(FIRST)).status).toBe(401);
  });
});

describe("player-facing pieces", () => {
  it("points to The Getaway by name", () => {
    const html = renderToStaticMarkup(createElement(NextHuntButton, { next: { id: GETAWAY, title: "The Getaway" } }));
    expect(html).toContain("Next: play The Getaway");
    expect(html).toContain(`/browse/${GETAWAY}`);
  });

  it("explains what to do first on The Getaway", () => {
    const html = renderToStaticMarkup(createElement(PlayNeedsFirstHunt, { message: NEEDS_FIRST_HUNT_MESSAGE }));
    expect(html).toContain("Play another hunt first");
    expect(html).toContain("Finish one other hunt first.");
    expect(html).toContain('href="/browse"');
  });
});

describe("migration 094", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/094_second_hunt_prerequisite.sql"), "utf8");

  it("guards new sessions on the same hunt, with the message the start route recognizes", () => {
    expect(sql).toContain(`'${GETAWAY}'::uuid`);
    expect(sql).toContain(`'${NEEDS_FIRST_HUNT_DB_MESSAGE}'`);
    expect(sql).toMatch(/before insert on public\.play_sessions/);
    expect(sql).toMatch(/role in \('admin', 'researcher'\)/);
    expect(sql).toContain("private.locked_edits_allowed()");
  });
});
