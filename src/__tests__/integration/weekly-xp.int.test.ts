import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble } from "@/__tests__/support/supabase-double";

/** GET /api/v1/gamification/weekly-xp returns the caller's own XP and nothing about anyone else. */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  const client = async () => m.current().client;
  return { createSupabaseServiceClient: client, createSupabaseServerClient: client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({ generalLimiter: { check: async () => {} } }));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET } from "@/app/api/v1/gamification/weekly-xp/route";

const ME = "00000000-0000-4000-8000-000000000001";
const ADA = "00000000-0000-4000-8000-000000000002";
const get = (query = "") => GET(new NextRequest(`http://localhost:3000/api/v1/gamification/weekly-xp${query}`));

describe("GET /api/v1/gamification/weekly-xp", () => {
  let calls: Record<string, unknown>[];
  const install = (rows: { user_id: string; xp: number }[]) =>
    installDouble({}, { rpc: { get_weekly_xp: (args) => (calls.push(args), rows) } });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T18:00:00Z"));
    calls = [];
    h.user = { id: ME, role: "adult" };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("needs a signed-in user", async () => {
    install([]);
    h.user = null;
    expect((await get()).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("returns the caller's XP with the week's start and end", async () => {
    install([{ user_id: ME, xp: 340 }]);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      data: { xp: 340, week_starts_at: "2026-10-26T06:00:00.000Z", week_ends_at: "2026-11-02T07:00:00.000Z" },
    });
  });

  it("asks only for the caller, whatever the query string says", async () => {
    install([]);
    await get(`?user_id=${ADA}&user_ids=${ADA}`);
    expect(calls.map((c) => c.p_user_ids)).toEqual([[ME]]);
  });

  it("is zero for a player with no XP this week, even if another player's row came back", async () => {
    install([{ user_id: ADA, xp: 900 }]);
    const body = await (await get()).text();
    expect(JSON.parse(body).data.xp).toBe(0);
    expect(body).not.toContain(ADA);
  });

  it("answers 500 without database details when the function fails", async () => {
    installDouble({}, { rpc: { get_weekly_xp: () => { throw new Error("function get_weekly_xp does not exist"); } } });
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("get_weekly_xp");
  });
});
