import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: vi.fn() }));
vi.mock("@/lib/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { rosterTeacherIdsOf } from "@/lib/hunts/review";
import { loadClassHunts } from "@/components/home/home-queries";

type Call = [string, ...unknown[]];
type Result = { data: unknown; error: { code?: string } | null };

/** A chainable stand-in for the Supabase query builder that records each filter. */
function fakeDb(results: Record<string, Result>) {
  const calls: Record<string, Call[]> = {};
  const db = {
    from(table: string) {
      const log: Call[] = (calls[table] ??= []);
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "in", "is", "order", "limit"]) {
        chain[m] = (...args: unknown[]) => {
          log.push([m, ...args]);
          return chain;
        };
      }
      chain.then = (resolve: (r: Result) => unknown) => resolve(results[table] ?? { data: [], error: null });
      return chain;
    },
  };
  return { db: db as never, calls };
}

describe("rosterTeacherIdsOf", () => {
  it("returns each teacher once, from live rosters only", async () => {
    const { db, calls } = fakeDb({
      roster_entries: {
        data: [
          { rosters: { teacher_id: "t1" } },
          { rosters: [{ teacher_id: "t2" }] },
          { rosters: { teacher_id: "t1" } },
          { rosters: null },
        ],
        error: null,
      },
    });
    expect(await rosterTeacherIdsOf(db, "s1")).toEqual(["t1", "t2"]);
    expect(calls.roster_entries).toContainEqual(["eq", "student_id", "s1"]);
    expect(calls.roster_entries).toContainEqual(["is", "rosters.deleted_at", null]);
  });

  it("returns no teachers when the query fails", async () => {
    const { db } = fakeDb({ roster_entries: { data: null, error: { code: "XX000" } } });
    expect(await rosterTeacherIdsOf(db, "s1")).toEqual([]);
  });
});

describe("loadClassHunts (Home: From your classes)", () => {
  it("skips the hunts query for a player in no class", async () => {
    const { db, calls } = fakeDb({ roster_entries: { data: [], error: null } });
    expect(await loadClassHunts(db, "s1")).toEqual([]);
    expect(calls.hunts).toBeUndefined();
  });

  it("lists the class teachers' playable hunts, waiting ones included, rejected and drafts left out", async () => {
    const { db, calls } = fakeDb({
      roster_entries: { data: [{ rosters: { teacher_id: "t1" } }], error: null },
      hunts: {
        data: [{ id: "h1", title: "Class walk", target_audience: "all_ages", created_at: "2026-12-01T00:00:00Z", finds: [{ count: 3 }] }],
        error: null,
      },
    });
    const hunts = await loadClassHunts(db, "s1");
    expect(hunts.map((h) => h.id)).toEqual(["h1"]);
    const q = calls.hunts;
    expect(q).toContainEqual(["in", "created_by", ["t1"]]);
    expect(q).toContainEqual(["in", "status", ["published", "enrollment_open", "in_progress"]]);
    expect(q).toContainEqual(["neq", "review_status", "rejected"]);
    expect(q).toContainEqual(["is", "deleted_at", null]);
    // Not limited to approved, public hunts: that is what Discover already shows.
    expect(q.some(([m, col]) => m === "eq" && (col === "is_public" || col === "review_status"))).toBe(false);
  });

  it("leaves out the player's own hunts when they also teach the class", async () => {
    const { db } = fakeDb({ roster_entries: { data: [{ rosters: { teacher_id: "s1" } }], error: null } });
    expect(await loadClassHunts(db, "s1")).toEqual([]);
  });
});
