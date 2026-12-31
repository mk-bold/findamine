import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";
import { createWorkspaceApi } from "@/lib/hunts/workspace/api";
import { addStop, duplicateStop, movePin, moveStop, removeStop, setHunt, setPart } from "@/lib/hunts/workspace/edits";
import { WorkspaceStore } from "@/lib/hunts/workspace/store";
import type { Draft } from "@/lib/hunts/workspace/types";

/** The workspace's store and API client against the real hunt, stop, place, challenge and primer routes. */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));

vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [HUNT, COPY, OTHERS, A, B, COPY_A, NEW] = [1, 2, 3, 11, 12, 21, 31].map(uuid);
const [PLACE, TASK, PRIMER, LIBRARY] = [101, 102, 103, 104].map(uuid);
const OWNER = { id: "owner", role: "adult" };

const hunt = (id: string, over: Row = {}): Row => ({
  id, title: "Mine", description: null, created_by: "owner", status: "draft", review_status: "not_submitted", is_public: false,
  target_audience: "adults", play_mode: "solo", identity_mode: "codename_assigned", metadata: { clue_delivery: "fixed_order" }, deleted_at: null, ...over,
});
const find = (id: string, huntId: string, order: number, over: Row = {}): Row => ({
  id, hunt_id: huntId, sort_order: order, location_id: PLACE, task_id: TASK, primer_id: PRIMER, clue_text: "Old clue",
  clue_hints: [], metadata: {}, deleted_at: null, ...over,
});

const EMBEDS = {
  finds: {
    locations: { table: "locations", localKey: "location_id" },
    tasks: { table: "tasks", localKey: "task_id" },
    primers: { table: "primers", localKey: "primer_id" },
  },
};

/** The double embeds one level deep; the hunt route asks for two. Give it the finished stops. */
function withNestedStops(db: SupabaseDouble): SupabaseDouble {
  const from = db.client.from;
  const nested = (row: Row): Row => ({
    ...row,
    locations: db.table("locations").find((r) => r.id === row.location_id) ?? null,
    tasks: db.table("tasks").find((r) => r.id === row.task_id) ?? null,
    primers: db.table("primers").find((r) => r.id === row.primer_id) ?? null,
  });
  db.client.from = ((table: string) => {
    const query = from(table);
    if (table !== "hunts") return query;
    const select = query.select.bind(query);
    query.select = ((cols?: string, opts?: { count?: "exact"; head?: boolean }) => {
      if (!cols?.includes("finds(*, locations")) return select(cols, opts);
      const chain = select("*");
      const then = chain.then.bind(chain);
      chain.then = ((ok: (r: unknown) => unknown, no: (e: unknown) => unknown) =>
        then((r) => {
          const data = r.data as Row | null;
          return { ...r, data: data && { ...data, finds: db.where("finds", (f) => f.hunt_id === data.id).map(nested) } };
        }).then(ok, no)) as typeof chain.then;
      return chain;
    }) as typeof query.select;
    return query;
  }) as typeof from;
  return db;
}

function seed(over: { hunt?: Row; more?: Record<string, Row[]> } = {}): SupabaseDouble {
  return withNestedStops(
    installDouble(
      {
        hunt_builder_grants: [{ user_id: "owner", revoked_at: null }],
        hunts: [hunt(HUNT, { updated_at: "2025-12-31T00:00:00Z", ...over.hunt }), hunt(COPY, { updated_at: "2025-12-31T00:00:00Z", title: "Copy" }), hunt(OTHERS, { created_by: "someone" })],
        finds: [find(A, HUNT, 0), find(B, HUNT, 1), find(COPY_A, COPY, 0)].map((f) => ({ ...f, updated_at: "2025-12-31T00:00:00Z" })),
        locations: [{ id: PLACE, name: "Clock tower", latitude: 40.25, longitude: -111.65, radius_meters: 25, safety_notes: null, hazard_flags: [], created_by: "owner", is_library: false, deleted_at: null }],
        tasks: [
          { id: TASK, title: "Count", challenge_type: "numeric_entry", content: { question: "How many?", correct_answer: "4", hints: ["Look up"] }, created_by: "owner", is_library: false, deleted_at: null },
          { id: LIBRARY, title: "Shared", challenge_type: "short_text", content: { question: "Shared?" }, created_by: null, is_library: true, deleted_at: null },
        ],
        primers: [{ id: PRIMER, title: "Before", content: { text: "Bells", items: ["1975"] }, created_by: "owner", is_library: false, deleted_at: null }],
        stop_safety_holds: [], play_sessions: [], hunt_clue_orders: [], ...over.more,
      },
      {
        touchUpdatedAt: true,
        embeds: EMBEDS,
        unique: { finds: [["id"]] },
        rpc: {
          insert_location: (args) => {
            const row = Object.fromEntries(Object.entries(args).map(([k, v]) => [k.replace(/^p_/, ""), v]));
            const made = { ...row, id: crypto.randomUUID(), hazard_flags: [], deleted_at: null };
            db().table("locations").push(made);
            return made;
          },
        },
      }
    )
  );
}
let active: SupabaseDouble;
const db = () => active;

type Handler = (request: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
const ROUTES: Array<[RegExp, () => Promise<unknown>, string[]]> = [
  [/^\/api\/v1\/hunts\/([^/]+)\/finds\/order$/, () => import("@/app/api/v1/hunts/[id]/finds/order/route"), ["id"]],
  [/^\/api\/v1\/hunts\/([^/]+)\/finds\/([^/]+)$/, () => import("@/app/api/v1/hunts/[id]/finds/[findId]/route"), ["id", "findId"]],
  [/^\/api\/v1\/hunts\/([^/]+)\/finds$/, () => import("@/app/api/v1/hunts/[id]/finds/route"), ["id"]],
  [/^\/api\/v1\/hunts\/([^/]+)$/, () => import("@/app/api/v1/hunts/[id]/route"), ["id"]],
  [/^\/api\/v1\/locations$/, () => import("@/app/api/v1/locations/route"), []],
  [/^\/api\/v1\/tasks$/, () => import("@/app/api/v1/tasks/route"), []],
  [/^\/api\/v1\/primers$/, () => import("@/app/api/v1/primers/route"), []],
];

async function request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  const url = new URL(path, "http://localhost:3000");
  for (const [pattern, load, names] of ROUTES) {
    const match = pattern.exec(url.pathname);
    if (!match) continue;
    const handler = ((await load()) as Record<string, Handler>)[init.method ?? "GET"];
    const params = Object.fromEntries(names.map((name, i) => [name, match[i + 1]]));
    const body = init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    return handler(new NextRequest(url, { method: init.method, body, headers: { "Content-Type": "application/json" } }), { params: Promise.resolve(params) });
  }
  throw new Error(`No route for ${path}`);
}

const stopRow = (id: string) => db().where("finds", (f) => f.id === id)[0];
const huntPath = `/api/v1/hunts/${HUNT}`;
const orderPath = `${huntPath}/finds/order`;

async function open(id = HUNT): Promise<WorkspaceStore> {
  const api = createWorkspaceApi(id);
  const loaded = await api.load();
  if (!loaded.ok) throw new Error(loaded.message);
  return new WorkspaceStore(api, loaded.value);
}
async function save(store: WorkspaceStore, ...changes: Array<(d: Draft) => Draft>): Promise<void> {
  for (const change of changes) store.edit(change);
  await store.flush();
}

beforeEach(() => {
  h.user = { ...OWNER };
  active = seed();
  vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => request(path, { method: init?.method, body: init?.body ?? undefined }));
  return () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  };
});

describe("editing a hunt never changes its copies", () => {
  it("replaces the place, challenge and primer a copy shares, and leaves the shared rows exactly as they were", async () => {
    const shared = () => JSON.stringify([db().table("locations")[0], db().table("tasks")[0], db().table("primers")[0], stopRow(COPY_A), stopRow(B)]);
    const before = shared();
    const store = await open();
    await save(
      store,
      (d) => movePin(setPart(d, A, "place", { name: "Bell tower" }), A, 40.26, -111.66),
      (d) => setPart(d, A, "challenge", { question: "How many bells?", answer: "52" }),
      (d) => setPart(d, A, "primer", { text: "There are 52 bells." }),
      (d) => setPart(d, A, "clue", { clue: "New clue", hints: ["one", "two", "three"] })
    );
    expect(store.getState().save).toEqual({ kind: "saved" });
    expect(shared()).toBe(before);
    const row = stopRow(A);
    expect(row).toMatchObject({ clue_text: "New clue", clue_hints: ["one", "two", "three"] });
    const stored = (table: string, id: unknown) => db().where(table, (r) => r.id === id)[0];
    expect(stored("locations", row.location_id)).toMatchObject({ name: "Bell tower", latitude: 40.26, created_by: "owner" });
    // Content the editor doesn't show comes along.
    expect(stored("tasks", row.task_id)).toMatchObject({ title: "Count", content: { question: "How many bells?", correct_answer: "52", hints: ["Look up"] } });
    expect(stored("primers", row.primer_id)).toMatchObject({ content: { text: "There are 52 bells.", items: ["1975"] } });
  });

  it("never sends an edit to a place, challenge or primer", async () => {
    const store = await open();
    await save(store, (d) => setPart(d, A, "place", { radius: 50 }), (d) => setPart(d, A, "challenge", { answer: "5" }));
    expect(db().log.filter((l) => ["locations", "tasks", "primers"].includes(l.table) && l.op === "update")).toEqual([]);
  });

  it("points at a library challenge without copying it, and makes the writer's own copy on request", async () => {
    active = seed({ more: { finds: [{ ...find(A, HUNT, 0, { task_id: LIBRARY }), updated_at: "2025-12-31T00:00:00Z" }] } });
    const store = await open();
    await save(store, (d) => duplicateStop(d, A, NEW));
    expect(stopRow(NEW).task_id).toBe(LIBRARY);
    await save(store, (d) => setPart(d, A, "challenge", { libraryTaskId: null, question: "Mine?" }));
    expect(stopRow(A).task_id).not.toBe(LIBRARY);
    expect(db().where("tasks", (t) => t.id === LIBRARY)[0].content).toEqual({ question: "Shared?" });
  });
});

describe("the whole round trip", () => {
  it("adds, fills, reorders, removes and brings back stops, and reads the same thing again", async () => {
    const store = await open();
    await save(
      store,
      (d) => addStop(d, NEW, { lat: 40.3, lng: -111.7 }),
      (d) => setPart(d, NEW, "challenge", { type: "multiple_choice", question: "Which?", options: ["Red", "Blue", ""], correctOption: 1 }),
      (d) => moveStop(d, NEW, 0),
      (d) => setHunt(d, { title: "Renamed", audience: "teens", navigationHelp: "hard", clueDelivery: "random_order" })
    );
    expect(store.getState().problems).toEqual([]);
    const again = await open();
    expect(again.getState().draft.stops.map((s) => s.id)).toEqual([NEW, A, B]);
    expect(again.getState().draft.stops[0].challenge).toMatchObject({ type: "multiple_choice", correctOption: 1 });
    expect(again.getState().draft.stops[0].place.name).toBe("");
    expect(again.getState().draft.hunt).toMatchObject({ title: "Renamed", audience: "teens", navigationHelp: "hard", clueDelivery: "random_order" });
    // Opening a hunt never counts as a change.
    expect(again.getState().save).toEqual({ kind: "saved" });

    await save(store, (d) => removeStop(d, A));
    expect(stopRow(A).deleted_at).toBeTruthy();
    store.undo();
    await store.flush();
    expect(stopRow(A)).toMatchObject({ deleted_at: null, location_id: PLACE, task_id: TASK });
    expect((await open()).getState().draft.stops.map((s) => s.id)).toEqual([NEW, A, B]);
  });

  it("notices another tab's edit through the real version check", async () => {
    const [one, two] = [await open(), await open()];
    await save(one, (d) => setPart(d, A, "clue", { clue: "From one" }));
    await save(two, (d) => setPart(d, A, "clue", { clue: "From two" }));
    expect(stopRow(A).clue_text).toBe("From one");
    expect(two.getState().conflicts).toMatchObject([{ key: `${A}:clue` }]);
    two.resolve(`${A}:clue`, "mine");
    await two.flush();
    expect(stopRow(A).clue_text).toBe("From two");
  });

  it("stops at once when the hunt has been submitted in another tab", async () => {
    const store = await open();
    db().table("hunts")[0].status = "published";
    await save(store, (d) => setPart(d, A, "clue", { clue: "Too late" }), (d) => setHunt(d, { title: "Too late" }), (d) => removeStop(d, B));
    expect(store.getState().save.kind).toBe("locked");
    expect(stopRow(A).clue_text).toBe("Old clue");
    expect(stopRow(B).deleted_at).toBeNull();
    expect(db().table("hunts")[0].title).toBe("Mine");
  });

  it("shows the server's reason when it refuses blocked language, and saves the rest", async () => {
    const store = await open();
    await save(store, (d) => setPart(d, A, "clue", { clue: "What the fuck" }), (d) => setPart(d, B, "clue", { clue: "Fine" }));
    expect(stopRow(B).clue_text).toBe("Fine");
    expect(store.getState()).toMatchObject({ save: { kind: "blocked" }, problems: [{ stopId: A, part: "clue" }] });
    expect(store.getState().problems[0].message).toMatch(/isn't allowed/);
  });
});

describe("optional conditions on the existing routes", () => {
  it("change nothing for requests that don't use them", async () => {
    db().table("hunts")[0].status = "published";
    expect((await request(`${huntPath}/finds/${A}`, { method: "PUT", body: { clue_text: "As before" } })).status).toBe(200);
    expect((await request(huntPath, { method: "PUT", body: { title: "As before" } })).status).toBe(200);
    expect((await request(`${huntPath}/finds`, { method: "POST", body: {} })).status).toBe(201);
    expect((await request(`${huntPath}/finds/${B}`, { method: "DELETE" })).status).toBe(200);
  });

  it("refuse an edit based on an old version and write nothing", async () => {
    const old = "2020-01-01T00:00:00+00:00";
    for (const [path, init] of [
      [huntPath, { method: "PUT", body: { title: "X", if_version: old } }],
      [`${huntPath}/finds/${A}`, { method: "PUT", body: { clue_text: "X", if_version: old } }],
      [`${huntPath}/finds/${A}?if_version=${encodeURIComponent(old)}`, { method: "DELETE" }],
    ] as const) {
      const res = await request(path, init);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe("stale_version");
    }
    expect(stopRow(A)).toMatchObject({ clue_text: "Old clue", deleted_at: null });
    expect((await request(huntPath, { method: "PUT", body: { title: "X", if_version: "1; drop" } })).status).toBe(400);
  });

  it("create a stop once however many times it is asked, and never touch another hunt's stop", async () => {
    const make = (id: unknown) => request(`${huntPath}/finds`, { method: "POST", body: { id } });
    expect((await make(NEW)).status).toBe(201);
    await request(`${huntPath}/finds/${NEW}`, { method: "PUT", body: { clue_text: "Written since" } });
    const again = await make(NEW);
    expect(again.status).toBe(200);
    expect((await again.json()).find.clue_text).toBe("Written since");
    expect(db().where("finds", (f) => f.id === NEW)).toHaveLength(1);

    const theirs = await make(COPY_A);
    expect(theirs.status).toBe(409);
    expect(await theirs.text()).not.toContain("Old clue");
    expect(stopRow(COPY_A).hunt_id).toBe(COPY);
    expect((await make("not-an-id")).status).toBe(400);
  });
});

describe("putting a removed stop back", () => {
  it("is for drafts, so a listed hunt never gets a stop back without review", async () => {
    await request(`${huntPath}/finds/${A}`, { method: "DELETE" });
    db().table("hunts")[0].status = "published";
    db().table("hunts")[0].review_status = "approved";
    expect((await request(`${huntPath}/finds`, { method: "POST", body: { id: A } })).status).toBe(409);
    expect(stopRow(A).deleted_at).toBeTruthy();
  });
});

describe("PUT finds/order", () => {
  const put = (order: unknown, expected: unknown = [A, B], path = orderPath) => request(path, { method: "PUT", body: { order, expected } });

  it("moves the stops in one write and answers with their new versions", async () => {
    const res = await put([B, A]);
    expect(res.status).toBe(200);
    expect(Object.keys((await res.json()).versions).sort()).toEqual([A, B]);
    expect([stopRow(B).sort_order, stopRow(A).sort_order]).toEqual([0, 1]);
    expect(db().log.filter((l) => l.op === "upsert")).toHaveLength(1);
  });

  it("does nothing when the list or its order has changed since", async () => {
    expect((await put([B, A], [B, A])).status).toBe(409);
    expect((await put([A], [A])).status).toBe(409);
    expect(stopRow(A).sort_order).toBe(0);
  });

  it("refuses lists that aren't the same stops, or stops from another hunt", async () => {
    for (const [order, expected] of [[[A], [A, B]], [[A, A], [A, B]], [[A, COPY_A], [A, B]], ["x", [A, B]], [[A, B], null]]) {
      expect((await put(order, expected)).status).toBe(400);
    }
    expect((await put([COPY_A, A, B], [A, B, COPY_A])).status).toBe(409);
    expect(stopRow(COPY_A)).toMatchObject({ hunt_id: COPY, sort_order: 0 });
  });

  it("is for the hunt's owner, drafts, and only while the flag is on", async () => {
    expect((await put([], [], `/api/v1/hunts/${OTHERS}/finds/order`)).status).toBe(403);
    db().table("hunts")[0].status = "published";
    expect((await (await put([B, A])).json()).code).toBe("not_a_draft");
    db().table("hunts")[0].status = "draft";
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    expect((await put([B, A])).status).toBe(404);
    h.user = null;
    expect((await put([B, A])).status).toBe(401);
    expect(stopRow(A).sort_order).toBe(0);
  });

  it.each([
    ["admin", "admin", 200, 200],
    ["researcher", "researcher", 404, 200],
    ["adult with a grant", "adult", 404, 200],
    ["signed out", null, 401, 401],
  ])("with the flag off and on: %s", async (_who, role, off, on) => {
    h.user = role ? { id: "owner", role } : null;
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    expect((await put([B, A])).status).toBe(off);
    expect(stopRow(A).sort_order).toBe(off === 200 ? 1 : 0);
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
    active = seed();
    expect((await put([B, A])).status).toBe(on);
  });

  it("takes the role from the account, not from the request", async () => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    const res = await request(orderPath, { method: "PUT", body: { order: [B, A], expected: [A, B], role: "admin", user: { role: "admin" } } });
    expect(res.status).toBe(404);
  });

  it("keeps a played study hunt's stops in place", async () => {
    active = seed({ hunt: { metadata: { study_hunt: true } }, more: { play_sessions: [{ id: "p", hunt_id: HUNT }] } });
    expect((await put([B, A])).status).toBe(409);
    expect(stopRow(A).sort_order).toBe(0);
  });
});
