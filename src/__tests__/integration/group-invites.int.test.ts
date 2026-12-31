import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Invite routes against the in-memory Supabase double. What makes a link work
 * or fail is decided in the database (migration 107) and tested against a real
 * Postgres by scripts/verify-group-invites-migration.sh. Here: who gets
 * through the door, what each route asks for, and what each reader is shown.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; effective_band?: string | null },
  limited: [] as string[],
  refuse: null as null | string,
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
vi.mock("@/lib/utils/rate-limit", async () => {
  const { ApiError } = await import("@/lib/utils/api-auth");
  const limiter = (name: string) => ({
    check: async () => {
      h.limited.push(name);
      if (h.refuse === name) throw new ApiError(429, "Too many attempts.");
    },
  });
  return { socialLimiter: limiter("write"), generalLimiter: limiter("read"), groupInviteLimiter: limiter("invite") };
});

import { GET as list, POST as create } from "@/app/api/v1/groups/[id]/invites/route";
import { DELETE as cancel } from "@/app/api/v1/groups/[id]/invites/[inviteId]/route";
import { GET as preview } from "@/app/api/v1/groups/invites/[code]/route";
import { POST as join } from "@/app/api/v1/groups/invites/[code]/join/route";
import { GROUPS_STUDY_MESSAGE } from "@/lib/groups/invite-rules";
import { GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ME, ADA, BO, OUTSIDER, YOUNG] = [1, 2, 3, 4, 5].map(id);
const [GROUP, INVITE] = [101, 201].map(id);
const CODE = "0123456789abcdef0123456789abcdef";
const AGREED = { sharing_version: GROUP_SHARING_VERSION };
const LATER = "2099-01-01T00:00:00Z";

let db: SupabaseDouble;
let calls: { name: string; args: Row }[];
let failWith: string | null;
/** What the database says about CODE; anything else is not_found. */
let answer: Row;
/** Who is in a running study. */
let inStudy: string[];

const person = (userId: string, name: string, extra: Row = {}): Row => ({
  id: userId, role: "adult", display_name: name, avatar_url: null, date_of_birth: null, deleted_at: null,
  profile_visibility: {}, profile_visibility_overrides: {}, ...extra,
});
const invite = (n: number, extra: Row = {}): Row => ({
  id: id(n), group_id: GROUP, code: String(n).padStart(32, "0"), created_by: ADA,
  created_at: `2026-12-0${n - 200}T00:00:00Z`, expires_at: LATER, cancelled_at: null, ...extra,
});

beforeEach(() => {
  vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "1");
  h.user = { id: ME, role: "adult" };
  h.limited = [];
  h.refuse = null;
  calls = [];
  failWith = null;
  inStudy = [];
  answer = { state: "open", group_name: "Trail Crew", member_count: 4, invited_by: ADA };
  const rpc = (name: string, result: (args: Row) => unknown) => ({
    [name]: (args: Row) => {
      calls.push({ name, args });
      if (failWith) throw new Error(failWith);
      return result(args);
    },
  });
  db = installDouble(
    {
      users: [
        person(ME, "Me"), person(ADA, "Ada"), person(BO, "Bo", { profile_visibility: { display_name: "team" } }),
        person(OUTSIDER, "Outsider"), person(YOUNG, "Young", { date_of_birth: "2015-01-01" }),
      ],
      groups: [{ id: GROUP, name: "Trail Crew", status: "active" }],
      group_members: [
        { group_id: GROUP, user_id: ADA, role: "owner", status: "active" },
        { group_id: GROUP, user_id: ME, role: "moderator", status: "active" },
        { group_id: GROUP, user_id: BO, role: "member", status: "active" },
        { group_id: GROUP, user_id: OUTSIDER, role: "moderator", status: "removed" },
      ],
      group_invites: [
        invite(201), invite(202, { created_by: ME }), invite(203, { created_by: BO }),
        invite(204, { cancelled_at: "2026-12-05T00:00:00Z" }), invite(205, { expires_at: "2020-01-01T00:00:00Z" }),
        invite(206, { group_id: id(102) }),
      ],
      user_blocks: [], team_members: [], roster_entries: [], player_follows: [], minion_links: [],
    },
    {
      rpc: {
        ...rpc("create_group_invite", (args) => ({
          id: INVITE, code: args.p_code, created_by: ME, created_at: "2026-12-31T00:00:00Z", expires_at: LATER,
        })),
        users_in_running_study: (args: Row) =>
          (args.p_user_ids as string[]).filter((u) => inStudy.includes(u)).map((user_id) => ({ user_id })),
        ...rpc("cancel_group_invite", () => ({ id: INVITE })),
        ...rpc("join_group_with_invite_agreed", () => ({ id: GROUP, name: "Trail Crew", status: "active", created_by: ADA })),
        ...rpc("preview_group_invite", (args) => [
          args.p_code === CODE ? answer : { state: "not_found", group_name: null, member_count: null, invited_by: null },
        ]),
      },
    }
  );
});
afterEach(() => vi.unstubAllEnvs());

function req(method: string, body?: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost/api/v1/groups", {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const at = (groupId = GROUP) => ({ params: Promise.resolve({ id: groupId }) });
const seat = (inviteId = INVITE) => ({ params: Promise.resolve({ id: GROUP, inviteId }) });
const by = (code = CODE) => ({ params: Promise.resolve({ code }) });

type Call = (headers?: Record<string, string>) => Promise<Response>;
const LIST: [string, Call] = ["list", (hd) => list(req("GET", undefined, hd), at())];
const PREVIEW: [string, Call] = ["preview", (hd) => preview(req("GET", undefined, hd), by())];
const WRITES: [string, Call][] = [
  ["create", (hd) => create(req("POST", {}, hd), at())],
  ["cancel", (hd) => cancel(req("DELETE", undefined, hd), seat())],
  ["join", (hd) => join(req("POST", AGREED, hd), by())],
];

describe("the door", () => {
  it.each([LIST, PREVIEW, ...WRITES])("%s: is not found while groups are switched off", async (_name, call) => {
    for (const value of ["", "0", "true"]) {
      vi.stubEnv("FINDAMINE_GROUPS_ENABLED", value);
      const res = await call();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Not found" });
    }
    expect(calls).toEqual([]);
    expect(h.limited).toEqual([]);
  });

  it.each([LIST, ...WRITES])("%s: signed-out visitors get 401, under-18s 403", async (_name, call) => {
    h.user = null;
    expect((await call()).status).toBe(401);
    for (const user of [{ id: ME, role: "child" }, { id: ME, role: "adult", effective_band: "teen" }, { id: YOUNG, role: "adult" }]) {
      h.user = user;
      expect((await call()).status).toBe(403);
    }
    expect(calls).toEqual([]);
  });

  it.each([LIST, ...WRITES])("%s: is paused for someone in a running study", async (_name, call) => {
    inStudy = [ME];
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(GROUPS_STUDY_MESSAGE);
    expect(calls).toEqual([]);
  });

  it.each(WRITES)("%s: refuses another site's request", async (_name, call) => {
    expect((await call({ origin: "https://evil.example" })).status).toBe(403);
    expect(calls).toEqual([]);
    expect((await call()).status).toBeLessThan(300);
  });

  it("limits code lookups for everyone, signed out included, before asking the database", async () => {
    h.refuse = "invite";
    expect((await join(req("POST", AGREED), by())).status).toBe(429);
    h.user = null;
    expect((await preview(req("GET"), by())).status).toBe(429);
    expect((await preview(req("GET"), by("nonsense"))).status).toBe(429);
    expect(calls).toEqual([]);
  });
});

describe("managing links", () => {
  it("makes a link with a fresh random code and a 7-day default", async () => {
    const first = await create(req("POST", { code: "mine", created_by: ADA }), at());
    await create(req("POST", { expires_in_days: 30 }), at());
    expect(first.status).toBe(201);
    const [a, b] = calls.map((c) => c.args);
    expect(a).toEqual({ p_group_id: GROUP, p_actor_id: ME, p_code: expect.stringMatching(/^[0-9a-f]{32}$/), p_days: 7 });
    expect(b.p_days).toBe(30);
    expect(b.p_code).not.toBe(a.p_code);
    const body = await first.json();
    expect(body.invite.url).toMatch(new RegExp(`^https?://[^/]+/join/${a.p_code}$`));
    expect(body.invite).toMatchObject({ id: INVITE, expires_at: LATER });
  });

  it.each([0, 8, "7", 1.5, null])("refuses a lifetime of %s", async (days) => {
    expect((await create(req("POST", { expires_in_days: days }), at())).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("cancels as the signed-in user", async () => {
    expect(await (await cancel(req("DELETE"), seat())).json()).toEqual({ cancelled: true });
    expect(calls).toEqual([{ name: "cancel_group_invite", args: { p_group_id: GROUP, p_actor_id: ME, p_invite_id: INVITE } }]);
    expect((await cancel(req("DELETE"), seat("nope"))).status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  it("lists the live links, newest first, to owners and moderators", async () => {
    const { invites } = await (await list(req("GET"), at())).json();
    expect(invites.map((i: Row) => i.id)).toEqual([203, 202, 201].map(id));
    // Bo shows their name to teammates only.
    expect(invites.map((i: Row) => i.created_by)).toEqual([
      { name: null, is_you: false }, { name: "Me", is_you: true }, { name: "Ada", is_you: false },
    ]);
    expect(Object.keys(invites[0]).sort()).toEqual(["created_at", "created_by", "expires_at", "id", "url"]);
  });

  it("leaves out links of people in a running study, which don't work for now", async () => {
    inStudy = [ADA];
    const { invites } = await (await list(req("GET"), at())).json();
    expect(invites.map((i: Row) => i.id)).toEqual([203, 202].map(id));
  });

  it("keeps the list from plain members, and the group from everyone else", async () => {
    h.user = { id: BO, role: "adult" };
    expect((await list(req("GET"), at())).status).toBe(403);
    h.user = { id: OUTSIDER, role: "adult" };
    expect((await list(req("GET"), at())).status).toBe(404);
  });
});

describe("previewing a link", () => {
  const read = async (code = CODE) => {
    const res = await preview(req("GET"), by(code));
    return { status: res.status, body: await res.json() };
  };

  it("shows a signed-in adult the group, its size and who invited them, and joins nothing", async () => {
    expect(await read()).toEqual({
      status: 200,
      body: { state: "open", group: { name: "Trail Crew", member_count: 4 }, invited_by: "Ada" },
    });
    expect(calls).toEqual([{ name: "preview_group_invite", args: { p_code: CODE, p_user_id: ME } }]);
  });

  it("asks as a signed-out visitor when there is no session", async () => {
    h.user = null;
    answer = { state: "open", group_name: "Trail Crew", member_count: null, invited_by: null };
    expect((await read()).body).toEqual({ state: "open", group: { name: "Trail Crew", member_count: null }, invited_by: null });
    expect(calls[0].args.p_user_id).toBeNull();
  });

  it("leaves out the name of someone who hides it, or where either blocked the other", async () => {
    answer = { ...answer, invited_by: BO };
    expect((await read()).body.invited_by).toBeNull();
    answer = { ...answer, invited_by: ADA };
    db.table("user_blocks").push({ blocker_id: ADA, blocked_id: ME });
    expect((await read()).body.invited_by).toBeNull();
  });

  it.each(["expired", "cancelled", "removed", "archived", "not_eligible", "in_study"])("%s: says so and nothing about the group", async (state) => {
    answer = { state, group_name: null, member_count: null, invited_by: null };
    const { body } = await read();
    expect(body).toEqual({ state, group: null, invited_by: null, message: expect.any(String) });
    expect(body.message).not.toContain("_");
  });

  it("answers every unknown code alike, without asking about a malformed one", async () => {
    const answers = [await read("f".repeat(32)), await read("nonsense"), await read("' or 1=1 --")];
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(answers[0].status).toBe(404);
    expect(calls).toHaveLength(1);
  });
});

describe("joining", () => {
  it("joins as the signed-in user and returns only the group's id and name", async () => {
    const res = await join(req("POST", { ...AGREED, user_id: ADA }), by());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ group: { id: GROUP, name: "Trail Crew" } });
    expect(calls).toEqual([{
      name: "join_group_with_invite_agreed",
      args: { p_code: CODE, p_user_id: ME, p_sharing_version: GROUP_SHARING_VERSION },
    }]);
    expect(h.limited).toContain("invite");
  });

  it.each([undefined, {}, { sharing_version: "v0" }, { sharing_version: true }, { sharing_version: null }])(
    "refuses to join without agreeing to the current sharing notice (%o)",
    async (body) => {
      expect((await join(req("POST", body), by())).status).toBe(400);
      expect(calls).toEqual([]);
    }
  );

  it("gives each refusal its own message", async () => {
    const seen = new Set<string>();
    for (const [state, status] of [
      ["not_found", 404], ["expired", 410], ["cancelled", 410], ["archived", 410],
      ["full", 409], ["already_member", 409], ["removed", 403], ["not_eligible", 403], ["in_study", 403],
    ] as const) {
      failWith = `group_invite_${state}`;
      const res = await join(req("POST", AGREED), by());
      expect(res.status).toBe(status);
      const { error } = await res.json();
      expect(error).not.toContain("_");
      seen.add(error);
    }
    expect(seen.size).toBe(9);
  });

  it("answers a malformed code like an unknown one", async () => {
    failWith = "group_invite_not_found";
    const unknown = await join(req("POST", AGREED), by());
    const malformed = await join(req("POST", AGREED), by("x"));
    expect([malformed.status, await malformed.json()]).toEqual([unknown.status, await unknown.json()]);
    expect(calls).toHaveLength(1);
  });
});
