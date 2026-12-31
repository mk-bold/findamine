import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Stop hazard flags (safety plan 7.4): the location routes keep known flags
 * only, in a fixed order, and refuse a flag that needs a safety note when the
 * stop has none.
 */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/hunts/builder-access", async () =>
  (await import("@/__tests__/support/builder-access")).creatorsHaveAccess()
);
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({ generalLimiter: { check: async () => {} } }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { POST as createLocation } from "@/app/api/v1/locations/route";
import { PUT as updateLocation } from "@/app/api/v1/locations/[id]/route";

const json = (method: string, path: string, body: Row) =>
  new NextRequest(`http://localhost:3000/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const create = (body: Row) => createLocation(json("POST", "/locations", body));
const update = (id: string, body: Row) =>
  updateLocation(json("PUT", `/locations/${id}`, body), { params: Promise.resolve({ id }) });

const place = { name: "Pond bench", latitude: 40.3, longitude: -111.7 };

/** Without insert_location the route takes its plain insert path. */
function seed(): SupabaseDouble {
  const db = installDouble({
    locations: [
      { id: "l-bo", name: "Bench", latitude: 40.26, longitude: -111.66, safety_notes: null, hazard_flags: [], is_library: false, created_by: "bo", deleted_at: null },
      { id: "l-wet", name: "Dock", latitude: 40.27, longitude: -111.67, safety_notes: "Stay back from the edge.", hazard_flags: ["near_water"], is_library: false, created_by: "bo", deleted_at: null },
    ],
  });
  db.rpcHandlers.insert_location = () => {
    throw new Error("function insert_location does not exist");
  };
  return db;
}

const last = (db: SupabaseDouble) => db.table("locations").at(-1) as Row;
const row = (db: SupabaseDouble, id: string) => db.table("locations").find((l) => l.id === id) as Row;

beforeEach(() => {
  h.user = { id: "bo", role: "teacher" };
});

describe("POST /locations: hazard flags", () => {
  it("refuses a flag that needs a note when there is no note, and names it", async () => {
    const db = seed();
    const before = db.table("locations").length;
    const res = await create({ ...place, hazard_flags: ["near_water", "steep_or_uneven"] });
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error).toMatch(/Add a safety note/);
    expect(error).toContain("Near water");
    expect(error).toContain("Steep or uneven ground");
    expect(db.table("locations")).toHaveLength(before);
  });

  it("a blank note does not count", async () => {
    seed();
    expect((await create({ ...place, hazard_flags: ["near_traffic"], safety_notes: "   " })).status).toBe(400);
  });

  it("stores known flags only, de-duplicated and in a fixed order", async () => {
    const db = seed();
    const res = await create({
      ...place,
      safety_notes: "Stay on the path by the pond.",
      hazard_flags: ["permission_obtained", "bogus", "near_water", "near_water"],
    });
    expect(res.status).toBe(201);
    expect(last(db).hazard_flags).toEqual(["near_water", "permission_obtained"]);
    expect((await res.json()).location.hazard_flags).toEqual(["near_water", "permission_obtained"]);
  });

  it("the owner's permission flag needs no note", async () => {
    const db = seed();
    expect((await create({ ...place, hazard_flags: ["permission_obtained"] })).status).toBe(201);
    expect(last(db).hazard_flags).toEqual(["permission_obtained"]);
  });

  it("no flags stores an empty list, and a non-list is refused", async () => {
    const db = seed();
    expect((await create(place)).status).toBe(201);
    expect(last(db).hazard_flags).toEqual([]);
    expect((await create({ ...place, hazard_flags: "near_water" })).status).toBe(400);
  });

  it("sets the flags on a row made by the insert_location function", async () => {
    const db = seed();
    db.rpcHandlers.insert_location = (args: Row) => {
      const made = { id: "l-rpc", name: args.p_name, safety_notes: args.p_safety_notes, hazard_flags: [], created_by: args.p_created_by, deleted_at: null };
      db.table("locations").push(made);
      return made;
    };
    const res = await create({ ...place, safety_notes: "Mind the curb.", hazard_flags: ["near_traffic"] });
    expect(res.status).toBe(201);
    expect(row(db, "l-rpc").hazard_flags).toEqual(["near_traffic"]);
    expect((await res.json()).location.id).toBe("l-rpc");
  });
});

describe("PUT /locations/{id}: hazard flags", () => {
  it("refuses adding a note-required flag to a stop with no note", async () => {
    const db = seed();
    const res = await update("l-bo", { hazard_flags: ["unlit_at_night"] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Unlit at night");
    expect(row(db, "l-bo").hazard_flags).toEqual([]);
  });

  it("accepts the flag with a note in the same request, normalized", async () => {
    const db = seed();
    const res = await update("l-bo", { hazard_flags: ["limited_hours", "near_traffic"], safety_notes: "Open 8 to 5. Use the crosswalk." });
    expect(res.status).toBe(200);
    expect(row(db, "l-bo").hazard_flags).toEqual(["near_traffic", "limited_hours"]);
  });

  it("refuses clearing the note while a flag still needs it", async () => {
    const db = seed();
    const res = await update("l-wet", { safety_notes: "" });
    expect(res.status).toBe(400);
    expect(row(db, "l-wet").safety_notes).toBe("Stay back from the edge.");
  });

  it("allows clearing the flags and the note together, and leaves other edits alone", async () => {
    const db = seed();
    expect((await update("l-wet", { hazard_flags: [], safety_notes: "" })).status).toBe(200);
    expect(row(db, "l-wet").hazard_flags).toEqual([]);
    expect((await update("l-bo", { name: "Bench by the oak" })).status).toBe(200);
  });
});
