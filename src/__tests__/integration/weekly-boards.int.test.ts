import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * The weekly boards (issue #62) against the in-memory double: who sees whom on
 * each board, last week's results, the switches and the weekly job. What the
 * database functions do is tested on a real Postgres by
 * scripts/verify-weekly-results-migration.sh.
 */

type Person = { id: string; role: string; effective_band?: string | null };
const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string; effective_band?: string | null } }));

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
vi.mock("@/lib/auth/viewer", () => ({ getViewerRow: async () => h.user }));
vi.mock("@/lib/utils/rate-limit", () => ({
  generalLimiter: { check: async () => {} }, socialLimiter: { check: async () => {} }, groupInviteLimiter: { check: async () => {} },
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
// The all-time board has its own tests; here it only matters whether it is drawn.
vi.mock("@/components/social/leaderboard", () => ({ default: () => "ALL-TIME" }));
vi.mock("@/components/social/league-panel", () => ({ LeaguePanel: () => null }));

import { GET as weekly } from "@/app/api/v1/leaderboard/weekly/route";
import { GET as cron } from "@/app/api/cron/weekly-results/route";
import { GET as badgeProgress } from "@/app/api/v1/gamification/badges/progress/route";
import LeaderboardPage from "@/app/(app)/leaderboard/page";
import { GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";
import type { WeekBoard } from "@/lib/social/weekly-boards";
import { nonParticipantDefaults } from "@/lib/utils/non-participant-defaults";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ME, ADA, BO, CY, TIM] = [1, 2, 3, 4, 5].map(id);
const [GROUP, SOLO, OTHER] = [101, 102, 103].map(id);
const NOW = new Date("2026-12-30T18:00:00Z"); // week of Monday 2026-12-28
const LAST_WEEK = "2026-12-21";

let db: SupabaseDouble;
let xp: Record<string, number>;
let inStudy: string[];
let calls: { name: string; args: Row }[];

const person = (userId: string, name: string, role = "adult"): Row => ({
  id: userId, role, display_name: name, avatar_url: null, date_of_birth: null, deleted_at: null,
  profile_visibility: {}, profile_visibility_overrides: {},
});
const member = (group: string, userId: string, role = "member"): Row => ({
  id: `${group}/${userId}`, group_id: group, user_id: userId, role, status: "active", joined_at: "2026-12-01T00:00:00Z",
});
const usable = (userId: unknown) =>
  !inStudy.includes(userId as string) && db.where("users", (u) => u.id === userId)[0]?.role === "adult";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("FINDAMINE_WEEKLY_BOARDS_ENABLED", "1");
  vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "1");
  vi.stubEnv("CRON_SECRET", "test-secret");
  h.user = { id: ME, role: "adult" };
  xp = { [ADA]: 90, [BO]: 60, [ME]: 60, [CY]: 20, [TIM]: 500 };
  inStudy = [];
  calls = [];
  db = installDouble(
    {
      users: [person(ME, "Me"), person(ADA, "Ada"), person(BO, "Bo"), person(CY, "Cy"), person(TIM, "Tim Teen", "teen")],
      groups: [GROUP, SOLO, OTHER].map((g, i) => ({ id: g, name: ["Trail Crew", "Just Me", "Theirs"][i], status: "active" })),
      group_members: [
        member(GROUP, ADA, "owner"), member(GROUP, ME), member(GROUP, BO), member(GROUP, CY),
        member(SOLO, ME, "owner"), member(OTHER, ADA, "owner"),
      ],
      group_board_settings: [], group_sharing_agreements: [], friend_connections: [], player_follows: [], user_blocks: [],
      team_members: [], roster_entries: [], minion_links: [], user_badges: [], group_weeks: [], results: [],
      badge_types: [{ id: "b1", code: "FIRST_HUNT", category: "learning" }, { id: "b2", code: "WEEKLY_WINNER", category: "competition" }],
    },
    {
      rpc: Object.fromEntries(
        Object.entries<(args: Row) => unknown>({
          users_in_running_study: (a) => (a.p_user_ids as string[]).filter((u) => inStudy.includes(u)).map((user_id) => ({ user_id })),
          can_use_weekly_boards: (a) => usable(a.p_user_id),
          get_weekly_board_xp: (a) =>
            Object.entries(xp)
              .filter(([u]) => usable(u) && (a.p_user_ids === null || (a.p_user_ids as string[]).includes(u)))
              .map(([user_id, score]) => ({ user_id, xp: score }))
              .sort((x, y) => y.xp - x.xp),
          get_group_week_results: (a) =>
            db.where("results", (r) =>
              r.group_id === a.p_group_id && r.week_start === a.p_week_start && (a.p_user_ids as string[]).includes(r.user_id as string)),
          close_group_week: (a) => {
            if (db.where("group_weeks", (w) => w.week_start === a.p_week_start).length) return [{ closed: false, results: 0, badges: 0 }];
            db.table("group_weeks").push({ week_start: a.p_week_start });
            return [{ closed: true, results: a.p_with_results ? 3 : 0, badges: a.p_with_results ? 1 : 0 }];
          },
        }).map(([name, run]) => [name, (args: Row) => (calls.push({ name, args }), run(args))])
      ),
    }
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const get = (query: string) => weekly(new NextRequest(`http://localhost/api/v1/leaderboard/weekly?${query}`));
async function board(query: string, viewer: Person = { id: ME, role: "adult" }): Promise<WeekBoard> {
  h.user = viewer;
  const res = await get(query);
  expect(res.status).toBe(200);
  return (await res.json()).data;
}
const group = (viewer = ME, g = GROUP) => board(`group_id=${g}`, { id: viewer, role: "adult" });
const drawn = (b: Pick<WeekBoard, "entries">) => b.entries.map((e) => [e.rank, e.display_name, e.xp]);
const setUser = (userId: string, fields: Row) => Object.assign(db.where("users", (u) => u.id === userId)[0], fields);
const share = (userId: string, visibility: Record<string, string>) => setUser(userId, { profile_visibility: visibility });
const hide = (userId: string) => db.table("group_board_settings").push({ group_id: GROUP, user_id: userId, board_visibility: "hidden" });
const block = (blocker_id: string, blocked_id: string) => db.table("user_blocks").push({ blocker_id, blocked_id });
const friend = (a: string, b: string, status = "accepted") =>
  db.table("friend_connections").push({ requester_id: a, addressee_id: b, status });
const follow = (follower_id: string, followee_id: string) => db.table("player_follows").push({ follower_id, followee_id });

describe("a group's board", () => {
  it("ranks the members this week, with shared ranks and the viewer's gap", async () => {
    const b = await group();
    expect(drawn(b)).toEqual([[1, "Ada", 90], [2, "Me", 60], [2, "Bo", 60], [4, "Cy", 20]]);
    expect(b.me).toEqual({ rank: 2, score: 60, gap_to_next: 30, tied: true });
    expect(b.week).toEqual({ starts_at: "2026-12-28T07:00:00.000Z", ends_at: "2027-01-04T07:00:00.000Z" });
    expect(b).toMatchObject({ your_row_hidden: false, group: { just_you: false, can_invite: false, last_week: null } });
  });

  it("turns over at Monday midnight in Mountain Time", async () => {
    vi.setSystemTime(new Date("2027-01-04T06:59:59Z"));
    expect((await group()).week.ends_at).toBe("2027-01-04T07:00:00.000Z");
    vi.setSystemTime(new Date("2027-01-04T07:00:00Z"));
    expect((await group()).week.starts_at).toBe("2027-01-04T07:00:00.000Z");
  });

  it.each<[string, () => void]>([
    ["hid themselves", () => hide(ADA)],
    ["restricted their score", () => share(ADA, { total_score: "nobody" })],
    ["was blocked by the viewer", () => block(ME, ADA)],
    ["blocked the viewer", () => block(ADA, ME)],
    ["is in a running study", () => inStudy.push(ADA)],
  ])("reads the same as if Ada hadn't played when she %s, and never loads her XP", async (_, change) => {
    delete xp[ADA];
    const without = await group();
    xp[ADA] = 90;
    change();
    calls = [];
    expect(await group()).toEqual(without);
    expect(calls.filter((c) => c.name !== "users_in_running_study").flatMap((c) => c.args.p_user_ids ?? [])).not.toContain(ADA);
  });

  it("tells a hidden member their own place, and nobody else", async () => {
    hide(BO);
    const own = await group(BO);
    expect(own).toMatchObject({ your_row_hidden: true, me: { rank: 2, score: 60 } });
    expect(own.entries.some((e) => e.is_you)).toBe(false);
    expect(drawn(await group())).toEqual([[1, "Ada", 90], [2, "Me", 60], [3, "Cy", 20]]);
  });

  it("sends no id with a row it can't name", async () => {
    share(ADA, { display_name: "nobody" });
    expect((await group()).entries[0]).toEqual({ user_id: null, display_name: null, avatar_url: null, rank: 1, xp: 90, is_you: false });
  });

  it("knows a group of one, and who may invite", async () => {
    const b = await group(ME, SOLO);
    expect(drawn(b)).toEqual([[1, "Me", 60]]);
    expect(b.group).toEqual({ just_you: true, can_invite: true, last_week: null });
    xp = {};
    expect(await group(ME, SOLO)).toMatchObject({ entries: [], me: null });
  });

  it("is not found for someone who isn't in it", async () => {
    for (const g of [OTHER, id(999), "nonsense"]) expect((await get(`group_id=${g}`)).status).toBe(404);
  });
});

describe("photos", () => {
  const photo = (userId: string) => `${userId}/pic.webp`;
  const signed = (userId: string) => `https://signed.test/${photo(userId)}?token=t`;
  beforeEach(() => {
    for (const u of [ME, ADA, BO, CY]) setUser(u, { avatar_url: photo(u) });
  });

  it("are sent as signed links, never as the stored path", async () => {
    expect((await group()).entries.map((e) => e.avatar_url)).toEqual([ADA, ME, BO, CY].map(signed));
  });

  it.each(["group", "friends", "everyone"])("on the %s board, signs only those the viewer may see", async (kind) => {
    for (const u of [ADA, BO, CY]) friend(ME, u);
    share(ADA, { avatar: "nobody" });
    share(BO, { display_name: "nobody" });
    share(CY, { total_score: "nobody" });
    const b = kind === "group" ? await group() : await board(`board=${kind}`);
    expect(b.entries.map((e) => [e.display_name, e.avatar_url])).toEqual([["Ada", null], ["Me", signed(ME)], [null, null]]);
    expect(db.signed).toEqual([photo(ME)]);
    // The path holds the person's id, so a row without a name must not carry it.
    expect(JSON.stringify(b)).not.toContain(BO);
  });

  it("are signed on last week's results too", async () => {
    db.replace("results", [{ group_id: GROUP, week_start: LAST_WEEK, user_id: ADA, xp: 5 }]);
    expect((await group()).group!.last_week!.entries[0].avatar_url).toBe(signed(ADA));
  });
});

describe("last week's results", () => {
  const stored = (scores: Record<string, number>) =>
    db.replace("results", Object.entries(scores).map(([user_id, score]) => ({
      group_id: GROUP, week_start: LAST_WEEK, user_id, xp: score,
    })));
  const lastWeek = async (viewer = ME) => (await group(viewer)).group!.last_week;

  beforeEach(() => stored({ [ADA]: 200, [ME]: 150, [CY]: 10 }));

  it("shows the final standings", async () => {
    const mine = await lastWeek();
    expect(drawn(mine!)).toEqual([[1, "Ada", 200], [2, "Me", 150], [3, "Cy", 10]]);
    expect(mine).toMatchObject({ me: { rank: 2, score: 150 } });
  });

  it.each<[string, () => void]>([
    ["hidden", () => hide(ADA)],
    ["left", () => Object.assign(db.where("group_members", (m) => m.id === `${GROUP}/${ADA}`)[0], { status: "left" })],
    ["been blocked", () => block(ME, ADA)],
    ["entered a study", () => inStudy.push(ADA)],
    ["restricted their score", () => share(ADA, { total_score: "nobody" })],
  ])("leaves out someone who has since %s, with nothing to show for it", async (_, change) => {
    change();
    const result = await lastWeek();
    expect(drawn(result!)).toEqual([[1, "Me", 150], [2, "Cy", 10]]);
    expect(result).toMatchObject({ me: { rank: 1 } });
    expect(Object.keys(result!).sort()).toEqual(["entries", "me"]);
    expect(JSON.stringify(result)).not.toContain(ADA);
  });

  it("does not follow this week's points", async () => {
    const before = await lastWeek();
    xp = { [CY]: 9999 };
    expect(await lastWeek()).toEqual(before);
  });

  it("is absent when nothing was stored", async () => {
    stored({});
    expect(await lastWeek()).toBeNull();
  });
});

describe("the friends board", () => {
  it("lists friends in either direction and people the viewer follows, and nobody else", async () => {
    friend(ME, ADA);
    friend(BO, ME);
    friend(ME, CY, "pending");
    expect(drawn(await board("board=friends")).map((r) => r[1])).toEqual(["Ada", "Me", "Bo"]);
    follow(ME, CY);
    expect(drawn(await board("board=friends")).map((r) => r[1])).toContain("Cy");
  });

  it("does not let someone onto it by following the viewer", async () => {
    follow(ADA, ME);
    expect(drawn(await board("board=friends"))).toEqual([[1, "Me", 60]]);
  });

  it("keeps to each friend's settings: friends on starting settings show up once they follow back", async () => {
    friend(ME, ADA);
    share(ADA, nonParticipantDefaults("adult"));
    expect(drawn(await board("board=friends"))).toEqual([[1, "Me", 60]]);
    follow(ADA, ME);
    expect(drawn(await board("board=friends"))).toEqual([[1, "Ada", 90], [2, "Me", 60]]);
  });

  it("never lists a teen friend, someone in a study, or a blocked one", async () => {
    for (const u of [TIM, ADA, BO, CY]) friend(ME, u);
    inStudy = [ADA];
    block(BO, ME);
    expect(drawn(await board("board=friends"))).toEqual([[1, "Me", 60], [2, "Cy", 20]]);
  });
});

describe("the everyone board", () => {
  it("lists adults who share their score with the viewer, closing the ranks over the rest", async () => {
    share(ADA, { total_score: "class" });
    share(CY, { display_name: "class" });
    const b = await board("board=everyone");
    expect(drawn(b)).toEqual([[1, "Me", 60], [1, "Bo", 60], [3, null, 20]]);
    expect(b).toMatchObject({ me: { rank: 1, gap_to_next: null, tied: true }, your_row_hidden: false, group: null });
  });

  it("shows only the viewer when everybody has starting settings, and says their row is private", async () => {
    for (const u of [ME, ADA, BO, CY]) share(u, nonParticipantDefaults("adult"));
    const b = await board("board=everyone");
    expect(drawn(b)).toEqual([[1, "Me", 60]]);
    expect(b.your_row_hidden).toBe(true);
  });

  it("applies exceptions made for one person, and blocks", async () => {
    setUser(ADA, { profile_visibility_overrides: { [ME]: { total_score: "nobody" } } });
    block(ME, BO);
    expect(drawn(await board("board=everyone"))).toEqual([[1, "Me", 60], [2, "Cy", 20]]);
  });

  it("fails rather than guess when settings can't be read", async () => {
    const from = db.client.from;
    vi.spyOn(db.client, "from").mockImplementation((table: string) => {
      const query = from(table);
      if (table === "users") vi.spyOn(query, "in").mockReturnValue(Promise.resolve({ data: null, error: { message: "down" } }) as never);
      return query;
    });
    expect((await get("board=everyone")).status).toBe(500);
  });
});

describe("who gets weekly boards", () => {
  const page = async (viewer: Person, params: Record<string, string> = {}) => {
    h.user = viewer;
    return renderToStaticMarkup(await LeaderboardPage({ searchParams: Promise.resolve(params) }));
  };
  const adult = { id: ME, role: "adult" };

  it.each<[string, Person, () => void]>([
    ["a child", { id: ME, role: "child" }, () => {}],
    ["a teen", { id: ME, role: "teen" }, () => {}],
    ["an adult account in a teen band", { id: ME, role: "adult", effective_band: "teen" }, () => {}],
    ["someone in a running study", adult, () => inStudy.push(ME)],
  ])("not %s: the page is as before and the boards refuse, all in the same words", async (_, viewer, change) => {
    change();
    expect(await page(viewer)).toContain("ALL-TIME");
    expect(await page(viewer)).not.toContain("This week");
    h.user = viewer;
    for (const query of ["board=friends", "board=everyone", `group_id=${GROUP}`]) {
      const res = await get(query);
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe("Weekly boards aren't available for this account.");
    }
  });

  it.each([undefined, "", "0", "true", "1 "])("nobody while the switch is %j", async (value) => {
    vi.stubEnv("FINDAMINE_WEEKLY_BOARDS_ENABLED", value);
    calls = [];
    const html = await page(adult, { board: "everyone" });
    expect(html).toContain("ALL-TIME");
    expect(html).not.toMatch(/This week|All time/);
    expect((await get("board=everyone")).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("without groups switched on: friends and everyone only", async () => {
    vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "");
    const html = await page(adult);
    expect(html).toContain("This week");
    expect(html).not.toContain("Trail Crew");
    expect((await get(`group_id=${GROUP}`)).status).toBe(404);
    expect((await get("board=friends")).status).toBe(200);
  });

  it("opens on a group when there is one, else on friends, and follows the address", async () => {
    const pressed = (html: string) => [...html.matchAll(/aria-pressed="true"[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
    expect(pressed(await page(adult))).toEqual(["This week", expect.stringMatching(/^(Trail Crew|Just Me)$/)]);
    expect(pressed(await page(adult, { board: SOLO }))).toEqual(["This week", "Just Me"]);
    expect(pressed(await page(adult, { board: OTHER }))[1]).toMatch(/^(Trail Crew|Just Me)$/);
    const allTime = await page(adult, { view: "all-time" });
    expect(pressed(allTime)).toEqual(["All time"]);
    expect(allTime).toContain("ALL-TIME");
    db.replace("group_members", []);
    expect(pressed(await page(adult))).toEqual(["This week", "Friends"]);
  });

  it("needs signing in and a board that exists", async () => {
    expect((await get("board=teens")).status).toBe(400);
    h.user = null;
    expect((await get("board=friends")).status).toBe(401);
  });

  it("lists the winner's badge only for those who can earn it, or already have", async () => {
    const codes = async () => {
      const res = await badgeProgress(new NextRequest("http://localhost/api/v1/gamification/badges/progress"));
      return (await res.json()).badges.map((b: Row) => b.code);
    };
    expect(await codes()).toContain("WEEKLY_WINNER");
    inStudy = [ME];
    expect(await codes()).toEqual(["FIRST_HUNT"]);
    db.table("user_badges").push({ user_id: ME, badge_type_id: "b2", earned_at: "2026-12-28" });
    vi.stubEnv("FINDAMINE_WEEKLY_BOARDS_ENABLED", "");
    expect(await codes()).toContain("WEEKLY_WINNER");
  });
});

describe("the weekly job", () => {
  const run = async (secret = "test-secret") => {
    const res = await cron(new NextRequest("http://localhost/api/cron/weekly-results", { headers: { authorization: `Bearer ${secret}` } }));
    return { status: res.status, body: await res.json() };
  };
  const closedWeeks = () => db.table("group_weeks").map((w) => w.week_start);
  const closes = () => calls.filter((c) => c.name === "close_group_week").map((c) => [c.args.p_week_start, c.args.p_with_results]);

  it("needs the cron secret", async () => {
    expect((await run("wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await run("")).status).toBe(401);
  });

  it("closes the week that ended, with its exact bounds and the current sharing version", async () => {
    db.table("group_weeks").push({ week_start: "2026-12-14" });
    expect((await run()).body).toEqual({ enabled: true, weeks: [{ week: LAST_WEEK, closed: true, results: 3, badges: 1 }] });
    expect(calls.at(-1)!.args).toEqual({
      p_week_start: LAST_WEEK, p_starts_at: "2026-12-21T07:00:00.000Z", p_ends_at: "2026-12-28T07:00:00.000Z",
      p_sharing_version: GROUP_SHARING_VERSION, p_with_results: true,
    });
    expect((await run()).body.weeks).toEqual([]);
  });

  it("starts by closing the week before the boards existed, without results", async () => {
    await run();
    expect(closes()).toEqual([[LAST_WEEK, false]]);
  });

  it("catches up missed weeks, oldest first, up to four", async () => {
    db.table("group_weeks").push({ week_start: "2026-12-07" });
    await run();
    expect(closes()).toEqual([["2026-12-14", true], [LAST_WEEK, true]]);
    db.replace("group_weeks", [{ week_start: "2026-06-01" }]);
    await run();
    expect(closedWeeks().slice(1)).toEqual(["2026-11-30", "2026-12-07", "2026-12-14", LAST_WEEK]);
  });

  it("stops at a failure, so that the next run starts there again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.table("group_weeks").push({ week_start: "2026-12-07" });
    const close = db.rpcHandlers.close_group_week;
    db.rpcHandlers.close_group_week = () => { throw new Error("secret detail"); };
    const failed = await run();
    expect(failed).toEqual({ status: 500, body: { error: "Could not close the week" } });
    db.rpcHandlers.close_group_week = close;
    await run();
    expect(closedWeeks()).toEqual(["2026-12-07", "2026-12-14", LAST_WEEK]);
  });

  it.each(["FINDAMINE_WEEKLY_BOARDS_ENABLED", "FINDAMINE_GROUPS_ENABLED"])("does nothing while %s is off", async (flag) => {
    vi.stubEnv(flag, "");
    expect((await run()).body).toEqual({ enabled: false, weeks: [] });
    expect(closedWeeks()).toEqual([]);
  });
});
