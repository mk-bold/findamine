import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";
import { checkWalk, isWalked, unwalkedPhrase, type StopWalk } from "@/lib/hunts/walk";
import { PUBLISH_CHECKLIST } from "@/lib/hunts/safety-checklists";

/** Standing at every pin before a hunt made in the app goes out (migration 105). */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));

vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: () => {} }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => {} }) }));
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = { check: async () => {}, checkKey: async () => {} };
  return { generalLimiter: limiter, publishLimiter: limiter };
});
vi.mock("@/lib/utils/bot-guard", () => ({ botGuard: async () => null }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET as getWalk, POST as postWalk } from "@/app/api/v1/hunts/[id]/walk/route";
import { POST as publish } from "@/app/api/v1/hunts/[id]/publish/route";
import { GET as reviewQueue } from "@/app/api/v1/hunts/review-queue/route";
import { POST as createHunt } from "@/app/api/v1/hunts/route";
import { WorkspaceHeader } from "@/components/hunts/workspace/workspace-header";
import { Walk } from "@/components/hunts/workspace/walk";
import { newHuntBody } from "@/lib/hunts/workspace/defaults";
import { WorkspaceStore } from "@/lib/hunts/workspace/store";
import { savedHunt, stop } from "./support/workspace";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [HUNT, A, B, ELSEWHERE, PLACE_A, PLACE_B] = [1, 11, 12, 13, 101, 102].map(uuid);
const PIN = { lat: 40.25, lng: -111.65 };
/** Metres north of the pin. */
const north = (m: number) => ({ lat: PIN.lat + m / 111_195, lng: PIN.lng });

let db: SupabaseDouble;
function seed(over: { hunt?: Row; walks?: Row[] } = {}) {
  const place = (id: string): Row => ({ id, name: "Clock", latitude: PIN.lat, longitude: PIN.lng, description: null, address: null, safety_notes: null });
  const find = (id: string, hunt_id: string, sort_order: number, location_id: string): Row => ({
    id, hunt_id, sort_order, location_id, metadata: {}, clue_text: "Go", clue_hints: [], task_id: null, primer_id: null, deleted_at: null,
  });
  db = installDouble(
    {
      hunt_builder_grants: [{ user_id: "owner", revoked_at: null }, { user_id: "other", revoked_at: null }],
      hunts: [{ id: HUNT, title: "Mine", created_by: "owner", status: "draft", review_status: "not_submitted", needs_walk: true, metadata: {}, deleted_at: null, ...over.hunt }],
      finds: [find(A, HUNT, 0, PLACE_A), find(B, HUNT, 1, PLACE_B), find(ELSEWHERE, uuid(2), 0, PLACE_A)],
      locations: [place(PLACE_A), place(PLACE_B)],
      tasks: [], primers: [], hunt_stop_walks: over.walks ?? [], hunt_safety_checks: [], hunt_clue_orders: [], legal_acceptances: [], play_sessions: [],
    },
    {
      unique: { hunt_stop_walks: [["find_id"]] },
      embeds: { finds: { locations: { table: "locations", localKey: "location_id" }, tasks: { table: "tasks", localKey: "task_id" }, primers: { table: "primers", localKey: "primer_id" } } },
    }
  );
}

const ctx = { params: Promise.resolve({ id: HUNT }) };
const req = (body?: unknown) =>
  new NextRequest("http://localhost:3000/api/v1/hunts/x", { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const post = async (body: unknown) => {
  const res = await postWalk(req(body), ctx);
  return { status: res.status, body: await res.json() };
};
const at = (m: number, accuracy: number | null = 5) => ({ ...north(m), accuracy });
const row = (find_id: string, over: Row = {}): Row => ({
  find_id, hunt_id: HUNT, notes: null, walked_at: "2027-01-01T10:00:00Z", walked_by: "owner", method: "gps", pin_latitude: PIN.lat, pin_longitude: PIN.lng, ...over,
});

beforeEach(() => {
  vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
  h.user = { id: "owner", role: "adult" };
  seed();
  return () => vi.unstubAllEnvs();
});

describe("the rule", () => {
  const walk: StopWalk = { findId: A, notes: "", walked: { at: "x", method: "gps", pin: PIN } };

  it("counts only where the pin was checked", () => {
    expect(isWalked(walk, PIN)).toBe(true);
    expect(isWalked(walk, north(8))).toBe(true);
    expect(isWalked(walk, north(15))).toBe(false);
    expect(isWalked(walk, { lat: null, lng: null })).toBe(false);
    expect(isWalked({ ...walk, walked: null }, PIN)).toBe(false);
    expect(isWalked(undefined, PIN)).toBe(false);
  });

  it("checks a position against the pin, allowing for GPS error", () => {
    expect(checkWalk(at(20), PIN).kind).toBe("inside");
    expect(checkWalk(at(40, 18), PIN).kind).toBe("inside");
    expect(checkWalk(at(60), PIN).kind).toBe("too_far");
    expect(checkWalk(at(0, 80), PIN).kind).toBe("weak_gps");
  });

  it("names the stops", () => {
    expect(unwalkedPhrase([2])).toBe("stop 2 hasn't");
    expect(unwalkedPhrase([2, 4])).toBe("stops 2 and 4 haven't");
    expect(unwalkedPhrase([1, 2, 4])).toBe("stops 1, 2 and 4 haven't");
  });
});

describe("walking a stop", () => {
  it("records a phone at the pin, without where the phone was", async () => {
    const reply = await post({ find_id: A, position: at(12) });
    expect(reply.status).toBe(200);
    expect(reply.body.stop).toMatchObject({ findId: A, walked: { method: "gps", pin: PIN } });
    const [stored] = db.table("hunt_stop_walks");
    expect(stored).toMatchObject({ hunt_id: HUNT, walked_by: "owner", pin_latitude: PIN.lat });
    expect(JSON.stringify(stored)).not.toContain(String(at(12).lat));
  });

  it("refuses from too far away or on a poor signal, and writes nothing", async () => {
    expect(await post({ find_id: A, position: at(200) })).toMatchObject({ status: 422, body: { code: "too_far" } });
    expect(await post({ find_id: A, position: at(0, 90) })).toMatchObject({ status: 422, body: { code: "weak_gps" } });
    expect(db.table("hunt_stop_walks")).toEqual([]);
  });

  it("takes their word when asked to, and says that is what it is", async () => {
    expect((await post({ find_id: A, self: true })).body.stop.walked.method).toBe("self");
    expect((await post({ find_id: A, self: true, position: at(3) })).body.stop.walked.method).toBe("gps");
    expect((await post({ find_id: A, self: true, position: at(300) })).body.stop.walked.method).toBe("self");
  });

  it("keeps notes and the walk apart", async () => {
    expect((await post({ find_id: A, notes: " Four clock faces " })).body.stop).toEqual({ findId: A, notes: "Four clock faces", walked: null });
    await post({ find_id: A, position: at(0) });
    expect((await post({ find_id: A, notes: "Five" })).body.stop).toMatchObject({ notes: "Five", walked: { method: "gps" } });
    const state = await (await getWalk(req(), ctx)).json();
    expect(state).toMatchObject({ needsWalk: true, stops: [{ findId: A, notes: "Five" }] });
  });

  it("refuses bad requests", async () => {
    for (const body of [{ find_id: A }, { find_id: "x", self: true }, { find_id: A, self: false }, { find_id: A, notes: "n".repeat(1001) }, { find_id: A, position: { lat: 91, lng: 0, accuracy: 1 } }]) {
      expect((await post(body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect((await post({ find_id: ELSEWHERE, self: true })).status).toBe(404);
  });

  it("is only for the owner and staff, on a draft, where the new builder is on", async () => {
    h.user = { id: "other", role: "adult" };
    expect((await post({ find_id: A, self: true })).status).toBe(403);
    expect((await getWalk(req(), ctx)).status).toBe(403);
    h.user = null;
    expect((await getWalk(req(), ctx)).status).toBe(401);
    h.user = { id: "owner", role: "adult" };
    seed({ hunt: { status: "published" } });
    expect((await post({ find_id: A, self: true })).status).toBe(409);
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    expect((await getWalk(req(), ctx)).status).toBe(404);
  });
});

describe("publishing", () => {
  const submit = async () => {
    const res = await publish(req({ safety_affirmed: true, safety_checks: PUBLISH_CHECKLIST.map((c) => c.id) }), ctx);
    return { status: res.status, body: await res.json() };
  };

  it("is refused until every stop has been walked", async () => {
    expect((await submit()).body.error).toContain("stops 1 and 2 haven't been walked");
    seed({ walks: [row(A)] });
    expect(await submit()).toMatchObject({ status: 400, body: { error: expect.stringContaining("stop 2 hasn't been walked") } });
    seed({ walks: [row(A), row(B, { method: "self" })] });
    expect((await submit()).status).toBe(200);
  });

  it("is refused again once a pin has moved", async () => {
    seed({ walks: [row(A), row(B, { pin_latitude: north(50).lat })] });
    expect((await submit()).body.error).toContain("stop 2 hasn't been walked");
  });

  it("holds staff to it too", async () => {
    h.user = { id: "owner", role: "admin" };
    expect((await submit()).status).toBe(400);
  });

  it("doesn't ask it of someone who has no walk screen", async () => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    expect((await submit()).status).toBe(200);
  });

  it("tells reviewers how each stop was checked, and when one wasn't", async () => {
    seed({ hunt: { status: "published", review_status: "pending" }, walks: [row(A, { method: "self", notes: "The answer is four" }), row(B, { pin_latitude: north(50).lat })] });
    const finds = db.table("finds").filter((f) => f.hunt_id === HUNT).map((f) => ({ ...f, locations: { name: "Clock", latitude: PIN.lat, longitude: PIN.lng } }));
    Object.assign(db.table("hunts")[0], { finds });
    const from = db.client.from;
    db.client.from = ((table: string) => {
      const query = from(table);
      const select = query.select.bind(query);
      if (table === "hunts") query.select = ((cols?: string) => select(cols === "id" ? "id" : "*")) as typeof query.select;
      return query;
    }) as typeof from;
    h.user = { id: "boss", role: "admin" };
    const { hunts } = await (await reviewQueue(new NextRequest("http://localhost:3000/api/v1/hunts/review-queue"))).json();
    expect(hunts[0].finds.map((f: Row) => f.walked)).toEqual(["self", "no"]);
    expect(JSON.stringify(hunts)).not.toContain("The answer is four");
  });

  it("doesn't ask it of hunts made another way, or before migration 105", async () => {
    for (const needs_walk of [false, undefined]) {
      seed({ hunt: { needs_walk } });
      expect((await submit()).status).toBe(200);
    }
  });
});

describe("which hunts need it", () => {
  const made = async (body: Row) => {
    await createHunt(req(body));
    return db.table("hunts").at(-1)?.needs_walk;
  };

  it("is those made in the new builder, and every hunt once that is what people get", async () => {
    h.user = { id: "owner", role: "admin" };
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    expect(await made({ title: "Old form" })).toBeUndefined();
    expect(await made(newHuntBody(null))).toBe(true);
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
    expect(await made({ title: "Old form", needs_walk: false })).toBe(true);
  });
});

describe("the screens", () => {
  const noop = () => {};
  const header = (toFix: number | null, toWalk: number | null) =>
    renderToStaticMarkup(
      createElement(WorkspaceHeader, {
        huntId: "h1", title: "T", save: { kind: "saved" }, canUndo: false, settingsOpen: false, previewing: false, canPreview: true, toFix, toWalk,
        onTitle: noop, onUndo: noop, onToggleSettings: noop, onTogglePreview: noop, onShowShortcuts: noop, onWriteWithAi: noop, onShowFixes: noop,
      })
    );

  it("send people to walk it before they can submit", () => {
    expect(header(0, 3)).toContain("Walk it: 3 stops left");
    expect(header(0, 3)).not.toContain("Review and submit");
    expect(header(0, 0)).toContain("Review and submit");
    expect(header(0, null)).toContain("Review and submit");
    expect(header(2, 3)).toContain("2 things to fix");
    expect(header(2, 3)).toMatch(/href="\/dashboard\/hunts\/h1\/walk"[^>]*>Walk it</);
  });

  it("explain the location request before asking, and read the stop back", () => {
    const one = stop("a", { clue: { clue: "Look up" }, challenge: { type: "numeric_entry", question: "How many faces?", answer: "4" } });
    const store = new WorkspaceStore({} as never, savedHunt([one, stop("b")]));
    const out = renderToStaticMarkup(createElement(Walk, { store }));
    expect(out).toContain("Turn on location");
    expect(out).toContain("not your location");
    for (const text of ["Look up", "How many faces?", "4", "Next: Place b"]) expect(out).toContain(text);
    expect(out).not.toContain("Review and submit");
  });
});
