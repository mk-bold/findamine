import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row } from "@/__tests__/support/supabase-double";

/**
 * Decision D9: finishing first never decides a rank. A hunt board orders by
 * score, then total solve time. Rows level on both are a tie and share a
 * rank. Tied rows are listed by user id, a fixed order that has nothing to do
 * with time.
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
vi.mock("@/lib/utils/rate-limit", () => ({ generalLimiter: { check: async () => {} } }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET as leaderboard } from "@/app/api/v1/leaderboard/route";

const HUNT = "hunt-1";
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const session = (user: string, total_score: number, total_solve_ms: number, completed_at: string): Row => ({
  id: `s-${user}`, hunt_id: HUNT, user_id: user, status: "completed",
  total_score, total_solve_ms, completed_at, codename: user,
});

// "b" finished long before "a", with the same score and solve time. Under the
// old tie-break "b" ranked ahead. "c" solved fastest but finished last.
const SESSIONS = [
  session("b", 3000, 500_000, ago(50 * MIN)),
  session("a", 3000, 500_000, ago(10 * MIN)),
  session("c", 3000, 400_000, ago(1 * MIN)),
];

function seed(metadata: Row) {
  return installDouble(
    {
      hunts: [{ id: HUNT, identity_mode: "codename_assigned", created_by: "owner", metadata }],
      play_sessions: SESSIONS,
      users: SESSIONS.map((s) => ({
        id: s.user_id, display_name: String(s.user_id), avatar_url: null, role: "adult", profile_visibility: {},
      })),
    },
    { embeds: { play_sessions: { users: { table: "users", localKey: "user_id" } } } }
  );
}

const board = async () =>
  (await leaderboard(new NextRequest(`http://localhost:3000/api/v1/leaderboard?hunt_id=${HUNT}`))).json();

beforeEach(() => {
  h.user = { id: "owner", role: "hunt_creator" };
});

describe("hunt leaderboard ties (D9)", () => {
  it("version 2: a faster solve still wins, but an earlier finish does not", async () => {
    seed({ scoring_version: 2 });
    const { entries } = await board();
    expect(entries.map((e: Row) => e.user_id)).toEqual(["c", "a", "b"]);
    expect(entries.map((e: Row) => e.rank)).toEqual([1, 2, 2]);
    expect(entries[0]).not.toHaveProperty("completed_at");
  });

  it("version 1: equal scores share a rank, listed in user id order", async () => {
    seed({});
    const { entries } = await board();
    expect(entries.map((e: Row) => e.user_id)).toEqual(["c", "a", "b"]);
    expect(entries.map((e: Row) => e.rank)).toEqual([1, 1, 1]);
  });

  it("a player who finished first is told they are tied, not ahead", async () => {
    h.user = { id: "b", role: "adult" };
    seed({ scoring_version: 2 });
    expect((await board()).me).toEqual({ rank: 2, score: 3000, gap_to_next: 0, tied: true });
  });

  it("the order is the same on every load", async () => {
    seed({ scoring_version: 2 });
    const first = (await board()).entries.map((e: Row) => e.user_id);
    seed({ scoring_version: 2 });
    expect((await board()).entries.map((e: Row) => e.user_id)).toEqual(first);
  });
});

describe("hunt leaderboard: one row per player", () => {
  it("a player who finished twice is listed once, at their best run", async () => {
    installDouble(
      {
        hunts: [{ id: HUNT, identity_mode: "codename_assigned", created_by: "owner", metadata: {} }],
        play_sessions: [
          { ...session("a", 0, 0, ago(30 * MIN)), id: "s-a-first" },
          { ...session("a", 120, 200_000, ago(5 * MIN)), id: "s-a-second" },
          session("b", 90, 300_000, ago(20 * MIN)),
        ],
        users: ["a", "b"].map((id) => ({ id, display_name: id, avatar_url: null, role: "adult", profile_visibility: {} })),
      },
      { embeds: { play_sessions: { users: { table: "users", localKey: "user_id" } } } }
    );
    const { entries } = await board();
    expect(entries.map((e: Row) => [e.user_id, e.score])).toEqual([["a", 120], ["b", 90]]);
  });
});
