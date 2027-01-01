import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Group routes against the in-memory Supabase double. Role rules, the
 * 50-member limit and RLS live in the database (migration 105) and are tested
 * against a real Postgres by scripts/verify-groups-migration.sh. Here: who
 * gets through the door, what each route asks the database for (always as the
 * signed-in user), and what a reader is shown.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; effective_band?: string | null },
  limited: [] as string[],
}));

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
// Signing is tested in group-screens.test.ts; here a photo is whatever was stored.
vi.mock("@/lib/media/avatar-display", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/media/avatar-display")>()),
  displayAvatarUrls: async (_client: unknown, values: (string | null)[]) =>
    new Map(values.flatMap((v) => (v ? [[v, v]] : []))),
}));
vi.mock("@/lib/utils/rate-limit", () => {
  const limiter = (name: string) => ({ check: async () => void h.limited.push(name) });
  return { socialLimiter: limiter("write"), generalLimiter: limiter("read"), groupInviteLimiter: limiter("invite") };
});

import { GET as listGroups, POST as create } from "@/app/api/v1/groups/route";
import { GET as readGroup, PATCH as rename } from "@/app/api/v1/groups/[id]/route";
import { POST as archive } from "@/app/api/v1/groups/[id]/archive/route";
import { POST as leave } from "@/app/api/v1/groups/[id]/leave/route";
import { POST as transfer } from "@/app/api/v1/groups/[id]/transfer/route";
import { DELETE as remove, PATCH as setRole } from "@/app/api/v1/groups/[id]/members/[memberId]/route";
import { joinGroup } from "@/lib/groups/membership";
import { GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ME, ADA, BO, CY, OUTSIDER, YOUNG] = [1, 2, 3, 4, 5, 6].map(id);
const [GROUP, OLD_GROUP, OTHER_GROUP] = [101, 102, 103].map(id);

const RPCS = [
  "create_group_agreed", "join_group", "rename_group", "archive_group",
  "set_group_member_role", "remove_group_member", "leave_group", "transfer_group_ownership",
];

let db: SupabaseDouble;
let calls: { name: string; args: Row }[];
let failWith: string | null;

const person = (userId: string, name: string, extra: Row = {}): Row => ({
  id: userId, role: "adult", display_name: name, avatar_url: `${name}.png`, date_of_birth: null, deleted_at: null,
  email: `${name}@example.test`, profile_visibility: {}, profile_visibility_overrides: {}, ...extra,
});
const member = (group: string, userId: string, role: string, extra: Row = {}): Row => ({
  id: id(Number(group.slice(-3)) * 10 + Number(userId.slice(-1))),
  group_id: group, user_id: userId, role, status: "active", joined_at: `2026-12-0${role === "owner" ? 1 : 2}T00:00:00Z`,
  left_at: null, removed_by: null, ...extra,
});

beforeEach(() => {
  vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "1");
  h.user = { id: ME, role: "adult" };
  h.limited = [];
  calls = [];
  failWith = null;
  const rpc = Object.fromEntries(
    RPCS.map((name) => [
      name,
      (args: Row) => {
        calls.push({ name, args });
        if (failWith) throw new Error(failWith);
        return { id: GROUP, name: args.p_name, status: "active", user_id: args.p_user_id, role: args.p_role ?? "member", created_by: ME };
      },
    ])
  );
  db = installDouble(
    {
      users: [
        person(ME, "Me"), person(ADA, "Ada"), person(BO, "Bo", { profile_visibility: { display_name: "nobody", avatar: "team" } }),
        person(CY, "Cy", { profile_visibility_overrides: { [ME]: { display_name: "nobody" } } }),
        person(OUTSIDER, "Outsider"), person(YOUNG, "Young", { date_of_birth: "2015-01-01" }),
      ],
      groups: [
        { id: GROUP, name: "Trail Crew", status: "active", created_by: ADA, created_at: "2026-12-01", archived_at: null },
        { id: OLD_GROUP, name: "Old Crew", status: "archived", created_by: ADA, created_at: "2026-11-01", archived_at: "2026-12-01" },
        { id: OTHER_GROUP, name: "Secret Crew", status: "active", created_by: OUTSIDER, created_at: "2026-12-01", archived_at: null },
      ],
      group_members: [
        member(GROUP, ADA, "owner"), member(GROUP, ME, "member"), member(GROUP, BO, "member"), member(GROUP, CY, "moderator"),
        member(GROUP, OUTSIDER, "member", { status: "removed", left_at: "2026-12-03", removed_by: ADA }),
        member(OLD_GROUP, ME, "member"),
        member(OTHER_GROUP, OUTSIDER, "owner"),
      ],
      user_blocks: [], team_members: [], roster_entries: [], player_follows: [], minion_links: [],
      group_board_settings: [],
    },
    { rpc: { ...rpc, get_finished_hunt_counts: () => [], users_in_running_study: () => [] } }
  );
});

afterEach(() => vi.unstubAllEnvs());

function req(method: string, body?: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost/api/v1/groups", {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const at = (groupId: string) => ({ params: Promise.resolve({ id: groupId }) });
const seat = (groupId: string, memberId: string) => ({ params: Promise.resolve({ id: groupId, memberId }) });
/** The id of someone's current membership, which is how the API names a member. */
const seatOf = (userId: string, groupId = GROUP) =>
  db.where("group_members", (m) => m.group_id === groupId && m.user_id === userId && m.status === "active")[0].id as string;

const ROUTES: [string, (headers?: Record<string, string>) => Promise<Response>][] = [
  ["list", (hd) => listGroups(req("GET", undefined, hd))],
  ["read", (hd) => readGroup(req("GET", undefined, hd), at(GROUP))],
  ["create", (hd) => create(req("POST", { name: "Crew", sharing_version: GROUP_SHARING_VERSION }, hd))],
  ["rename", (hd) => rename(req("PATCH", { name: "Crew" }, hd), at(GROUP))],
  ["archive", (hd) => archive(req("POST", undefined, hd), at(GROUP))],
  ["leave", (hd) => leave(req("POST", undefined, hd), at(GROUP))],
  ["transfer", (hd) => transfer(req("POST", { member_id: seatOf(ADA) }, hd), at(GROUP))],
  ["set role", (hd) => setRole(req("PATCH", { role: "moderator" }, hd), seat(GROUP, seatOf(ADA)))],
  ["remove", (hd) => remove(req("DELETE", undefined, hd), seat(GROUP, seatOf(ADA)))],
];
const WRITES = ROUTES.slice(2);

describe("the door, on every route", () => {
  it.each(ROUTES)("%s: is not found unless the switch is exactly 1", async (_name, call) => {
    for (const value of ["", "0", "true"]) {
      vi.stubEnv("FINDAMINE_GROUPS_ENABLED", value);
      const res = await call();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Not found" });
    }
    expect(calls).toEqual([]);
  });

  it.each(ROUTES)("%s: signed-out visitors get 401", async (_name, call) => {
    h.user = null;
    expect((await call()).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it.each(ROUTES)("%s: children, teens and under-18s on file get 403", async (_name, call) => {
    for (const user of [
      { id: ME, role: "child" }, { id: ME, role: "teen" }, { id: ME, role: "unknown_role" },
      { id: ME, role: "adult", effective_band: "teen" }, { id: YOUNG, role: "adult" },
    ]) {
      h.user = user;
      const res = await call();
      expect(res.status).toBe(403);
      expect(JSON.stringify(await res.json())).not.toContain("Trail Crew");
    }
    expect(calls).toEqual([]);
  });

  it.each(WRITES)("%s: refuses another site's request and is rate limited", async (_name, call) => {
    expect((await call({ origin: "https://evil.example" })).status).toBe(403);
    expect(calls).toEqual([]);
    expect((await call()).status).toBeLessThan(300);
    expect(h.limited).toEqual(["write"]);
  });
});

describe("writes", () => {
  it("creates a group owned by the caller, whatever the body claims", async () => {
    const res = await create(req("POST", { name: "  Trail   Crew ", owner_id: ADA, role: "admin", sharing_version: GROUP_SHARING_VERSION }));
    expect(res.status).toBe(201);
    expect(calls).toEqual([{ name: "create_group_agreed", args: { p_owner_id: ME, p_name: "Trail Crew", p_sharing_version: GROUP_SHARING_VERSION } }]);
    const { group } = await res.json();
    expect(group).toMatchObject({ id: GROUP, name: "Trail Crew", your_role: "owner", member_count: 1 });
    expect(group).not.toHaveProperty("created_by");
  });

  it("needs the owner to agree to the current sharing notice", async () => {
    for (const sharing_version of [undefined, null, "", "v0", true]) {
      expect((await create(req("POST", { name: "Trail Crew", sharing_version }))).status).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it("runs names through the word filter on create and rename", async () => {
    expect((await create(req("POST", { name: "fuck this" }))).status).toBe(422);
    expect((await rename(req("PATCH", { name: "fuck this" }), at(GROUP))).status).toBe(422);
    expect((await create(req("POST"))).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("acts as the signed-in user in every call", async () => {
    await rename(req("PATCH", { name: "New" }), at(GROUP));
    await archive(req("POST"), at(GROUP));
    await leave(req("POST"), at(GROUP));
    await transfer(req("POST", { member_id: seatOf(ADA) }), at(GROUP));
    await setRole(req("PATCH", { role: "moderator" }), seat(GROUP, seatOf(ADA)));
    await remove(req("DELETE"), seat(GROUP, seatOf(ADA)));
    expect(calls).toEqual([
      { name: "rename_group", args: { p_group_id: GROUP, p_actor_id: ME, p_name: "New" } },
      { name: "archive_group", args: { p_group_id: GROUP, p_actor_id: ME } },
      { name: "leave_group", args: { p_group_id: GROUP, p_user_id: ME } },
      { name: "transfer_group_ownership", args: { p_group_id: GROUP, p_actor_id: ME, p_user_id: ADA } },
      { name: "set_group_member_role", args: { p_group_id: GROUP, p_actor_id: ME, p_user_id: ADA, p_role: "moderator" } },
      { name: "remove_group_member", args: { p_group_id: GROUP, p_actor_id: ME, p_user_id: ADA } },
    ]);
  });

  it("finds a member only by a current membership of that group, leaves refusing to the database, and names nobody", async () => {
    const removed = db.where("group_members", (m) => m.group_id === GROUP && m.user_id === OUTSIDER)[0].id as string;
    for (const memberId of [ADA, removed, seatOf(OUTSIDER, OTHER_GROUP), id(999)]) {
      // A role the database refuses must read the same whether or not the membership is still there.
      for (const [error, status] of [["group_not_allowed", 403], ["group_member_not_found", 404]] as const) {
        failWith = error;
        const answers = [
          await setRole(req("PATCH", { role: "moderator" }), seat(GROUP, memberId)),
          await remove(req("DELETE"), seat(GROUP, memberId)),
          await transfer(req("POST", { member_id: memberId }), at(GROUP)),
        ];
        expect(answers.map((a) => a.status)).toEqual([status, status, status]);
      }
    }
    expect(calls).toHaveLength(24);
    expect(new Set(calls.map((c) => c.args.p_user_id))).toEqual(new Set(["00000000-0000-0000-0000-000000000000"]));
    failWith = null;
    for (const res of [
      await setRole(req("PATCH", { role: "moderator" }), seat(GROUP, seatOf(ADA))),
      await remove(req("DELETE"), seat(GROUP, seatOf(ADA))),
      await transfer(req("POST", { member_id: seatOf(ADA) }), at(GROUP)),
    ]) {
      expect(res.status).toBe(200);
      expect(await res.text()).not.toContain(ADA);
    }
  });

  it("refuses bad input before asking the database", async () => {
    expect((await setRole(req("PATCH", { role: "owner" }), seat(GROUP, seatOf(ADA)))).status).toBe(400);
    expect((await transfer(req("POST", { member_id: "ada" }), at(GROUP))).status).toBe(400);
    expect((await archive(req("POST"), at("nope"))).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it.each([
    ["group_not_allowed", 403], ["group_not_found", 404], ["group_owner_must_transfer", 409], ["group_archived", 409],
  ])("turns %s into a %i with a readable message", async (message, status) => {
    failWith = message;
    const res = await leave(req("POST"), at(GROUP));
    expect(res.status).toBe(status);
    expect((await res.json()).error).not.toContain("group_");
  });
});

describe("joinGroup (no route)", () => {
  it("passes when the invite was made, and null when there is none", async () => {
    const supabase = await createSupabaseServiceClient();
    await joinGroup(supabase, GROUP, ADA);
    await joinGroup(supabase, GROUP, ADA, { invitedAt: "2026-12-31T00:00:00Z" });
    expect(calls.map((c) => c.args.p_invited_at)).toEqual([null, "2026-12-31T00:00:00Z"]);
    failWith = "group_full";
    await expect(joinGroup(supabase, GROUP, ADA)).rejects.toMatchObject({ statusCode: 409, message: "This group is full." });
    failWith = "group_member_was_removed";
    await expect(joinGroup(supabase, GROUP, ADA)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("reading", () => {
  it("lists only the caller's current, unarchived groups", async () => {
    const { groups } = await (await listGroups(req("GET"))).json();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: GROUP, name: "Trail Crew", your_role: "member", member_count: 4 });
  });

  it("gives outsiders, removed members and unknown ids the same 404", async () => {
    const answers = [];
    h.user = { id: OUTSIDER, role: "admin" };
    answers.push(await readGroup(req("GET"), at(GROUP)));
    h.user = { id: ME, role: "adult" };
    answers.push(await readGroup(req("GET"), at(OTHER_GROUP)), await readGroup(req("GET"), at(id(999))));
    const bodies = await Promise.all(answers.map((a) => a.json()));
    expect(answers.map((a) => a.status)).toEqual([404, 404, 404]);
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
  });

  it("shows current members, each through their own privacy settings, and nothing else about them", async () => {
    const body = await (await readGroup(req("GET"), at(GROUP))).json();
    expect(body.group).toMatchObject({ name: "Trail Crew", your_role: "member", member_count: 4 });
    const byId = new Map(body.members.map((m: Row) => [m.member_id, m]));
    const seen = (userId: string) => byId.get(seatOf(userId));
    expect([...byId.keys()].sort()).toEqual([ME, ADA, BO, CY].map((u) => seatOf(u)).sort());
    expect(seen(ADA)).toMatchObject({ user_id: ADA, role: "owner", display_name: "Ada", avatar_url: "Ada.png" });
    // Without a sharing agreement, being in a group together is not a "team" audience, and a per-person override holds.
    expect(seen(BO)).toMatchObject({ display_name: null, avatar_url: null });
    // A photo, its link and an account id each give a name away, so none comes without one.
    expect(seen(CY)).toMatchObject({ user_id: null, display_name: null, avatar_url: null });
    expect(JSON.stringify(body)).not.toMatch(new RegExp(`${BO}|${CY}|Cy.png`));
    for (const m of body.members) {
      expect(Object.keys(m).sort()).toEqual(["avatar_url", "display_name", "finished_hunts", "is_you", "joined_at", "member_id", "role", "user_id"]);
    }
  });

  it("keeps the reader's own photo and id when they have no name", async () => {
    db.where("users", (u) => u.id === ME)[0].display_name = null;
    const { members } = await (await readGroup(req("GET"), at(GROUP))).json();
    expect(members.find((m: Row) => m.is_you)).toMatchObject({ user_id: ME, display_name: null, avatar_url: "Me.png" });
  });

  it("marks the reader's own row and no other", async () => {
    const { members } = await (await readGroup(req("GET"), at(GROUP))).json();
    expect(members.filter((m: Row) => m.is_you).map((m: Row) => m.user_id)).toEqual([ME]);
  });

  it("hides blocked people from members, and leaves managers an unnamed row they can remove", async () => {
    db.table("user_blocks").push({ blocker_id: ADA, blocked_id: ME }, { blocker_id: CY, blocked_id: ADA });
    const mine = await (await readGroup(req("GET"), at(GROUP))).json();
    expect(mine.members.map((m: Row) => m.user_id)).not.toContain(ADA);

    h.user = { id: ADA, role: "adult" };
    const owners = await (await readGroup(req("GET"), at(GROUP))).json();
    expect(owners.members.find((m: Row) => m.member_id === seatOf(ME))).toMatchObject({ user_id: null, display_name: null, avatar_url: null });
    expect(JSON.stringify(owners)).not.toContain(ME);
  });
});
