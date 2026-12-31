import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * What members of a group see of each other (issue #60): the setting route,
 * the member list and the board rules #62 uses, against the in-memory double.
 * Who may change a setting is enforced in the database (migration 108) and
 * tested on a real Postgres by scripts/verify-group-privacy-migration.sh.
 */

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string }, limited: [] as string[] }));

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
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = (name: string) => ({ check: async () => void h.limited.push(name) });
  return { socialLimiter: limiter("write"), generalLimiter: limiter("read") };
});

import { GET as listGroups } from "@/app/api/v1/groups/route";
import { GET as readGroup } from "@/app/api/v1/groups/[id]/route";
import { GET as readSetting, PATCH as changeSetting } from "@/app/api/v1/groups/[id]/board-visibility/route";
import { loadGroupAudience } from "@/lib/groups/audience";
import { buildGroupBoard, type GroupBoard, type GroupScore } from "@/lib/groups/board";
import type { GroupMemberView } from "@/lib/groups/read";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { resolveLeaderboardVisibility } from "@/lib/utils/leaderboard-visibility";
import { nonParticipantDefaults } from "@/lib/utils/non-participant-defaults";
import { VISIBILITY_LEVEL_VALUES } from "@/lib/utils/privacy";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ME, ADA, BO, CY, GONE] = [1, 2, 3, 4, 5].map(id);
const [GROUP, SOLO, OTHER] = [101, 102, 103].map(id);

let db: SupabaseDouble;

const person = (userId: string, name: string): Row => ({
  id: userId, role: "adult", display_name: name, avatar_url: `${name}.png`, date_of_birth: null, deleted_at: null,
  email: `${name}@example.test`, profile_visibility: {}, profile_visibility_overrides: {},
  metadata: { real_name: `${name} Secret` },
});
const member = (group: string, userId: string, role = "member", extra: Row = {}): Row => ({
  group_id: group, user_id: userId, role, status: "active", joined_at: "2026-12-01T00:00:00Z", ...extra,
});
const finished = (userId: string, hunt: string): Row => ({ user_id: userId, hunt_id: hunt, status: "completed" });

beforeEach(() => {
  h.user = { id: ME, role: "adult" };
  h.limited = [];
  db = installDouble(
    {
      users: [person(ME, "Me"), person(ADA, "Ada"), person(BO, "Bo"), person(CY, "Cy"), person(GONE, "Gone")],
      groups: [
        { id: GROUP, name: "Trail Crew", status: "active", created_at: "2026-12-01", archived_at: null },
        { id: SOLO, name: "Just Me", status: "active", created_at: "2026-12-01", archived_at: null },
        { id: OTHER, name: "Theirs", status: "active", created_at: "2026-12-01", archived_at: null },
      ],
      group_members: [
        member(GROUP, ADA, "owner"), member(GROUP, ME), member(GROUP, BO), member(GROUP, CY),
        member(GROUP, GONE, "member", { status: "removed" }),
        member(SOLO, ME, "owner"), member(OTHER, ADA, "owner"),
      ],
      play_sessions: [finished(ADA, "h1"), finished(ADA, "h1"), finished(ADA, "h2"), finished(ME, "h1")],
      group_board_settings: [], user_blocks: [], team_members: [], roster_entries: [], player_follows: [], minion_links: [],
    },
    {
      rpc: {
        set_group_board_visibility: (args) => {
          const key = { group_id: args.p_group_id, user_id: args.p_actor_id };
          const rest = db.where("group_board_settings", (r) => r.group_id !== key.group_id || r.user_id !== key.user_id);
          db.replace("group_board_settings", [...rest, { ...key, board_visibility: args.p_visibility }]);
          return args.p_visibility;
        },
        get_finished_hunt_counts: (args) =>
          (args.p_user_ids as string[]).flatMap((userId) => {
            const hunts = new Set(db.where("play_sessions", (s) => s.user_id === userId).map((s) => s.hunt_id));
            return hunts.size ? [{ user_id: userId, finished_hunts: hunts.size }] : [];
          }),
      },
    }
  );
});

const at = (groupId: string) => ({ params: Promise.resolve({ id: groupId }) });
const req = (method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost/api/v1/groups", {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });

const setUser = (userId: string, fields: Row) => Object.assign(db.where("users", (u) => u.id === userId)[0], fields);
const restrict = (userId: string, visibility: Record<string, string>) => setUser(userId, { profile_visibility: visibility });
const hide = (userId: string, group = GROUP) =>
  db.table("group_board_settings").push({ group_id: group, user_id: userId, board_visibility: "hidden" });
const block = (blocker: string, blocked: string) => db.table("user_blocks").push({ blocker_id: blocker, blocked_id: blocked });

async function board(viewer: string, scores: Record<string, number>, group = GROUP): Promise<GroupBoard> {
  const audience = await loadGroupAudience(await createSupabaseServiceClient(), group, viewer);
  const rows: GroupScore[] = Object.entries(scores).map(([user_id, score]) => ({ user_id, score }));
  return buildGroupBoard(audience, rows);
}
const drawn = (b: GroupBoard) => b.entries.map((e) => [e.rank, e.display_name, e.score]);

async function memberList(viewer: string): Promise<{ count: number; members: Map<string, GroupMemberView> }> {
  h.user = { id: viewer, role: "adult" };
  const body = await (await readGroup(req(), at(GROUP))).json();
  return { count: body.group.member_count, members: new Map(body.members.map((m: GroupMemberView) => [m.user_id, m])) };
}

const SCORES = { [ADA]: 30, [BO]: 20, [CY]: 10, [ME]: 5 };

describe("the group board", () => {
  it("ranks everyone who shares their score, and gives the viewer their standing", async () => {
    const b = await board(ME, SCORES);
    expect(drawn(b)).toEqual([[1, "Ada", 30], [2, "Bo", 20], [3, "Cy", 10], [4, "Me", 5]]);
    expect(b.me).toEqual({ rank: 4, score: 5, gap_to_next: 5, tied: false });
    expect(b).toMatchObject({ total_score: 65, viewer_hidden: false });
    expect(Object.keys(b.entries[0]).sort()).toEqual(["avatar_url", "display_name", "rank", "score", "user_id"]);
  });

  it("shares a rank between ties and skips the next one", async () => {
    const b = await board(ME, { [ADA]: 30, [BO]: 20, [CY]: 20, [ME]: 20 });
    expect(b.entries.map((e) => e.rank)).toEqual([1, 2, 2, 2]);
    expect(b.me).toEqual({ rank: 2, score: 20, gap_to_next: 10, tied: true });
  });

  it("closes the ranks over a hidden member, so the board matches one where they did not play", async () => {
    const without = await board(ME, { [BO]: 20, [CY]: 10, [ME]: 5 });
    hide(ADA);
    expect(await board(ME, SCORES)).toEqual(without);
    expect(drawn(without)).toEqual([[1, "Bo", 20], [2, "Cy", 10], [3, "Me", 5]]);
  });

  it("looks the same whether someone hid, restricted their score or earned nothing", async () => {
    const boards = [await board(ME, { ...SCORES, [ADA]: 0 })];
    hide(ADA);
    boards.push(await board(ME, SCORES));
    db.replace("group_board_settings", []);
    restrict(ADA, { total_score: "nobody" });
    boards.push(await board(ME, SCORES));
    expect(new Set(boards.map((b) => JSON.stringify(b))).size).toBe(1);
  });

  it("still tells a hidden member where they stand, without listing them", async () => {
    hide(BO);
    const b = await board(BO, SCORES);
    expect(drawn(b)).toEqual([[1, "Ada", 30], [2, "Cy", 10], [3, "Me", 5]]);
    expect(b.me).toEqual({ rank: 2, score: 20, gap_to_next: 10, tied: false });
    expect(b.viewer_hidden).toBe(true);
    expect(b.total_score).toBe(45);
  });

  it("hides from the owner and moderators too, and only in that group", async () => {
    hide(ME);
    expect((await board(ADA, SCORES)).entries.map((e) => e.user_id)).not.toContain(ME);
    expect((await board(ME, { [ME]: 5 }, SOLO)).entries).toHaveLength(1);
  });

  it("leaves a blocked pair out for each other only, owners included", async () => {
    block(BO, ADA);
    expect(drawn(await board(ADA, SCORES))).toEqual([[1, "Ada", 30], [2, "Cy", 10], [3, "Me", 5]]);
    expect(drawn(await board(BO, SCORES))).toEqual([[1, "Bo", 20], [2, "Cy", 10], [3, "Me", 5]]);
    expect((await board(ME, SCORES)).entries).toHaveLength(4);
  });

  it("keeps a restricted name off a score that is shared", async () => {
    restrict(ADA, { display_name: "team", avatar: "nobody" });
    expect((await board(ME, SCORES)).entries[0]).toEqual({ user_id: ADA, rank: 1, score: 30, display_name: null, avatar_url: null });
    expect((await board(ADA, SCORES)).entries[0]).toMatchObject({ display_name: "Ada" });
  });

  it("applies per-person exceptions in both directions", async () => {
    setUser(ADA, { profile_visibility_overrides: { [ME]: { total_score: "nobody" } } });
    setUser(BO, { profile_visibility: { total_score: "nobody" }, profile_visibility_overrides: { [ME]: { total_score: "everyone" } } });
    expect((await board(ME, SCORES)).entries.map((e) => e.display_name)).toEqual(["Bo", "Cy", "Me"]);
    expect((await board(CY, SCORES)).entries.map((e) => e.display_name)).toEqual(["Ada", "Cy", "Me"]);
  });

  it("ignores scores of removed members and strangers", async () => {
    const b = await board(ME, { ...SCORES, [GONE]: 99, [id(77)]: 98 });
    expect(b.entries).toHaveLength(4);
    expect(b.total_score).toBe(65);
  });

  it("refuses a viewer who was removed or never joined", async () => {
    await expect(board(GONE, SCORES)).rejects.toMatchObject({ statusCode: 404 });
    await expect(board(ME, SCORES, OTHER)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("works for a group of one, before and after they play", async () => {
    expect(await board(ME, {}, SOLO)).toEqual({ entries: [], me: null, total_score: 0, viewer_hidden: false });
    const b = await board(ME, { [ME]: 5 }, SOLO);
    expect(drawn(b)).toEqual([[1, "Me", 5]]);
    expect(b.me).toEqual({ rank: 1, score: 5, gap_to_next: null, tied: false });
  });
});

describe("the same person inside and outside the group", () => {
  it.each(VISIBILITY_LEVEL_VALUES)("level %s shows no more in the group than on other boards", async (level) => {
    restrict(ADA, { display_name: level, total_score: level });
    for (const follows of [false, true]) {
      if (follows) db.table("player_follows").push({ follower_id: ADA, followee_id: ME });
      const outside = await resolveLeaderboardVisibility(ME, [ADA]);
      const row = (await board(ME, SCORES)).entries.find((e) => e.user_id === ADA);
      expect(Boolean(row)).toBe(!outside.drop.has(ADA));
      expect(Boolean(row?.display_name)).toBe(outside.nameAllowed.get(ADA) === true);
    }
  });

  // Open question on #60: the settings a new account starts with are narrower
  // than "group members see this". They are kept, not overridden.
  it("an adult on untouched starting settings is unnamed and unranked until they follow the viewer", async () => {
    restrict(ADA, nonParticipantDefaults("adult"));
    expect((await board(ME, SCORES)).entries.map((e) => e.user_id)).not.toContain(ADA);
    expect((await memberList(ME)).members.get(ADA)).toMatchObject({ display_name: null, finished_hunts: null });
    db.table("player_follows").push({ follower_id: ADA, followee_id: ME });
    expect((await board(ME, SCORES)).entries[0]).toMatchObject({ user_id: ADA, display_name: "Ada" });
  });
});

describe("the member list", () => {
  it("shows finished hunts, a replay counted once, in one query for the people allowed", async () => {
    const { members } = await memberList(ME);
    expect(members.get(ADA)?.finished_hunts).toBe(2);
    expect(members.get(ME)?.finished_hunts).toBe(1);
    expect(JSON.stringify([...members.values()])).not.toMatch(/Secret|location|latitude|visibility|email/);
  });

  it("gives the same empty count for none finished, a private history and a hidden member", async () => {
    restrict(ADA, { hunt_history: "class" });
    db.table("play_sessions").push(finished(CY, "h1"));
    hide(CY);
    const { members } = await memberList(ME);
    expect([ADA, BO, CY].map((u) => members.get(u)?.finished_hunts)).toEqual([null, null, null]);
    // Your own is always there, and hiding never removes you from the list.
    expect((await memberList(CY)).members.get(CY)?.finished_hunts).toBe(1);
    expect(members.get(CY)?.display_name).toBe("Cy");
  });

  it("never says who is hidden, to owners either", async () => {
    hide(BO);
    const { members } = await memberList(ADA);
    expect(members.get(BO)).toEqual({ ...members.get(CY), user_id: BO, display_name: "Bo", avatar_url: "Bo.png" });
  });

  it("counts the members the viewer can see, the same in the list of groups", async () => {
    block(BO, ME);
    hide(CY);
    const counts = async (viewer: string) => {
      const { count, members } = await memberList(viewer);
      const { groups } = await (await listGroups(req())).json();
      return [count, members.size, groups.find((g: Row) => g.id === GROUP).member_count];
    };
    expect(await counts(ME)).toEqual([3, 3, 3]);
    expect(await counts(CY)).toEqual([4, 4, 4]);
    block(BO, ADA); // Owners keep the row, so they keep the count.
    expect(await counts(ADA)).toEqual([4, 4, 4]);
    expect((await memberList(ADA)).members.get(BO)).toMatchObject({ display_name: null, finished_hunts: null });
  });
});

describe("changing your own setting", () => {
  const change = (body: unknown, group = GROUP, headers = {}) => changeSetting(req("PATCH", body, headers), at(group));

  it("starts shown, and a change holds from the next request, both ways", async () => {
    expect(await (await readSetting(req(), at(GROUP))).json()).toEqual({ board_visibility: "shown" });
    for (const [value, listed] of [["hidden", false], ["shown", true]] as const) {
      const res = await change({ board_visibility: value });
      expect(await res.json()).toEqual({ board_visibility: value });
      expect(await (await readSetting(req(), at(GROUP))).json()).toEqual({ board_visibility: value });
      expect((await board(ADA, SCORES)).entries.some((e) => e.user_id === ME)).toBe(listed);
    }
  });

  it("only ever changes the caller's own", async () => {
    await change({ board_visibility: "hidden", user_id: ADA, p_actor_id: ADA });
    expect(db.table("group_board_settings")).toEqual([{ group_id: GROUP, user_id: ME, board_visibility: "hidden" }]);
  });

  it("refuses anything else without writing", async () => {
    for (const bad of [{}, { board_visibility: true }, { board_visibility: "nobody" }, [], null]) {
      expect((await change(bad)).status).toBe(400);
    }
    expect((await change({ board_visibility: "hidden" }, GROUP, { origin: "https://evil.example" })).status).toBe(403);
    h.user = { id: ME, role: "teen" };
    expect((await change({ board_visibility: "hidden" })).status).toBe(403);
    expect((await readSetting(req(), at(GROUP))).status).toBe(403);
    h.user = null;
    expect((await change({ board_visibility: "hidden" })).status).toBe(401);
    expect(db.table("group_board_settings")).toEqual([]);
  });

  it("gives outsiders and removed members the usual 404", async () => {
    expect((await readSetting(req(), at(OTHER))).status).toBe(404);
    h.user = { id: GONE, role: "adult" };
    expect((await readSetting(req(), at(GROUP))).status).toBe(404);
  });

  it("writes no privacy research data", async () => {
    await change({ board_visibility: "hidden" });
    expect(db.log.filter((l) => /^privacy_|^behavioral/.test(l.table))).toEqual([]);
    expect(db.log.filter((l) => l.table === "users" && l.op !== "select")).toEqual([]);
  });
});
