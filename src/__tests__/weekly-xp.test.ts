import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWeeklyXp, shiftXpWeek, xpWeekAt } from "@/lib/social/weekly-xp";

/** Weekly XP (issue #61): week boundaries and the database call. The SQL itself is tested in integration/weekly-xp-sql.int.test.ts. */

const HOUR_MS = 3_600_000;
const hours = (week: { startsAt: string; endsAt: string }) =>
  (Date.parse(week.endsAt) - Date.parse(week.startsAt)) / HOUR_MS;
const at = (iso: string) => xpWeekAt(new Date(iso));

describe("xpWeekAt", () => {
  it("runs from Monday 00:00 to the next Monday 00:00 Mountain Time", () => {
    expect(at("2026-10-21T18:00:00Z")).toEqual({
      key: "2026-10-19",
      startsAt: "2026-10-19T06:00:00.000Z",
      endsAt: "2026-10-26T06:00:00.000Z",
    });
  });

  it("puts the last moment of Sunday in the old week and Monday midnight in the new one", () => {
    expect(at("2026-10-26T05:59:59.999Z").key).toBe("2026-10-19");
    expect(at("2026-10-26T06:00:00.000Z").key).toBe("2026-10-26");
  });

  it("is 169 hours long when the clocks go back (Sunday 2026-11-01)", () => {
    const week = at("2026-10-28T12:00:00Z");
    expect(week).toEqual({
      key: "2026-10-26",
      startsAt: "2026-10-26T06:00:00.000Z", // MDT
      endsAt: "2026-11-02T07:00:00.000Z", // MST
    });
    expect(hours(week)).toBe(169);
    expect(at("2026-11-02T06:59:59Z").key).toBe("2026-10-26");
    expect(at("2026-11-02T07:00:00Z").key).toBe("2026-11-02");
  });

  it("is 167 hours long when the clocks go forward (Sunday 2027-03-14)", () => {
    const week = at("2027-03-10T12:00:00Z");
    expect(week).toEqual({
      key: "2027-03-08",
      startsAt: "2027-03-08T07:00:00.000Z", // MST
      endsAt: "2027-03-15T06:00:00.000Z", // MDT
    });
    expect(hours(week)).toBe(167);
    expect(at("2027-03-15T05:59:59Z").key).toBe("2027-03-08");
    expect(at("2027-03-15T06:00:00Z").key).toBe("2027-03-15");
  });

  it("carries a week across the new year", () => {
    const week = { key: "2026-12-28", startsAt: "2026-12-28T07:00:00.000Z", endsAt: "2027-01-04T07:00:00.000Z" };
    expect(at("2026-12-31T23:00:00Z")).toEqual(week);
    expect(at("2027-01-01T12:00:00Z")).toEqual(week);
  });

  it("leaves no gap or overlap between weeks over two years", () => {
    let week = at("2026-01-01T12:00:00Z");
    for (let i = 0; i < 104; i += 1) {
      const next = shiftXpWeek(week, 1);
      expect(next.startsAt).toBe(week.endsAt);
      expect(xpWeekAt(new Date(week.startsAt))).toEqual(week);
      expect(shiftXpWeek(next, -1)).toEqual(week);
      week = next;
    }
  });
});

describe("fetchWeeklyXp", () => {
  const week = at("2026-10-21T18:00:00Z");
  type Page = { data: { user_id: string; xp: number }[] | null; error: { message: string } | null };
  const client = (reply: (args: Record<string, unknown>) => Page) => {
    const rpc = vi.fn(async (_name: string, args: Record<string, unknown>) => reply(args));
    return { rpc, supabase: { rpc } as unknown as SupabaseClient };
  };

  it("passes the week and the players, and maps the rows", async () => {
    const { rpc, supabase } = client(() => ({ data: [{ user_id: "a", xp: 120 }], error: null }));
    expect(await fetchWeeklyXp(supabase, week, ["a", "b"])).toEqual([{ userId: "a", xp: 120 }]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("get_weekly_xp", {
      p_week_start: week.startsAt,
      p_week_end: week.endsAt,
      p_user_ids: ["a", "b"],
      p_limit: 1000,
      p_offset: 0,
    });
  });

  it("returns nobody for an empty list, without asking the database", async () => {
    const { rpc, supabase } = client(() => ({ data: [{ user_id: "a", xp: 1 }], error: null }));
    expect(await fetchWeeklyXp(supabase, week, [])).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads every player when there are more than 1,000", async () => {
    const all = Array.from({ length: 2300 }, (_, i) => ({ user_id: `u${i}`, xp: 5000 - i }));
    const { rpc, supabase } = client((args) => {
      const from = args.p_offset as number;
      return { data: all.slice(from, from + (args.p_limit as number)), error: null };
    });
    const totals = await fetchWeeklyXp(supabase, week, "everyone");
    expect(totals).toEqual(all.map((r) => ({ userId: r.user_id, xp: r.xp })));
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc.mock.calls[0][1].p_user_ids).toBeNull();
  });

  it("throws when the database call fails, rather than reporting no XP", async () => {
    const { supabase } = client(() => ({ data: null, error: { message: "boom" } }));
    await expect(fetchWeeklyXp(supabase, week, ["a"])).rejects.toThrow("boom");
  });
});
