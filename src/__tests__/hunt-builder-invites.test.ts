import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { installDouble, type Row, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/**
 * Invite codes, the redeem route, and the admin routes for invites and access.
 * The redeem function itself is SQL (migration 104); here it is played by a
 * stand-in with the same outcomes, so these tests cover the routes around it.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  limited: false,
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", async () => {
  const { ApiError } = await import("@/lib/utils/api-auth");
  return {
    inviteRedeemLimiter: {
      check: async (_request: unknown, userId?: string) => {
        if (!userId) throw new Error("the limiter must count the user");
        if (h.limited) throw new ApiError(429, "Too many attempts.");
      },
    },
  };
});
vi.mock("@/lib/utils/logger", () => ({ logger: h.log }));

import { POST as redeem } from "@/app/api/v1/hunt-builder/redeem/route";
import { GET as listInvites, POST as createInvite } from "@/app/api/v1/admin/hunt-invites/route";
import { DELETE as revokeInvite } from "@/app/api/v1/admin/hunt-invites/[id]/route";
import { GET as listPeople } from "@/app/api/v1/admin/hunt-builders/route";
import { PUT as grantAccess, DELETE as revokeAccess } from "@/app/api/v1/admin/hunt-builders/[userId]/route";
import {
  generateInviteCode,
  hashInviteCode,
  invitePath,
  inviteStatus,
  normalizeInviteCode,
} from "@/lib/hunts/builder-invites";

const DAY = 24 * 60 * 60 * 1000;
const FUTURE = new Date(Date.now() + DAY).toISOString();
const PAST = new Date(Date.now() - DAY).toISOString();
const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const ANN = "aaaaaaaa-0000-4000-8000-000000000002";
const BEN = "aaaaaaaa-0000-4000-8000-000000000003";
const TEEN = "aaaaaaaa-0000-4000-8000-000000000004";
const RESEARCHER = "aaaaaaaa-0000-4000-8000-000000000005";
const INVITE = "bbbbbbbb-0000-4000-8000-000000000001";
const CODE = "ABCD-EFGH-JKLM-NPQR";
const HASH = hashInviteCode("ABCDEFGHJKLMNPQR");

const invite = (over: Row = {}): Row => ({
  id: INVITE, code_hash: HASH, label: "Spring class", max_uses: 1, use_count: 0, expires_at: FUTURE,
  created_by: ADMIN, created_at: PAST, revoked_at: null, revoked_by: null, ...over,
});
const person = (id: string, role: string, over: Row = {}): Row => ({
  id, role, display_name: `Name ${role}`, email: `${role}@example.test`, status: "active", deleted_at: null, ...over,
});

/** Same outcomes as public.redeem_hunt_builder_invite, for the routes to handle. */
function redeemStandIn(db: () => SupabaseDouble) {
  return ({ p_user_id, p_code_hash }: Row) => {
    const user = db().table("users").find((u) => u.id === p_user_id && !u.deleted_at);
    if (!user || ["teen", "child"].includes(user.role as string)) return "ineligible";
    if (["admin", "researcher"].includes(user.role as string)) return "already";
    const grant = db().table("hunt_builder_grants").find((g) => g.user_id === p_user_id);
    if (grant) return grant.revoked_at ? "invalid" : "already";
    const found = db().table("hunt_builder_invites").find((i) => i.code_hash === p_code_hash);
    if (!found || inviteStatus(found as never) !== "active") return "invalid";
    found.use_count = (found.use_count as number) + 1;
    db().table("hunt_builder_grants").push({ user_id: p_user_id, source: "invite", invite_id: found.id, granted_at: FUTURE, revoked_at: null });
    return "granted";
  };
}

function seed(tables: Record<string, Row[]> = {}): SupabaseDouble {
  const db: SupabaseDouble = installDouble(
    {
      users: [person(ADMIN, "admin"), person(ANN, "adult"), person(BEN, "teacher"), person(TEEN, "teen"), person(RESEARCHER, "researcher")],
      hunt_builder_invites: [invite()],
      hunt_builder_grants: [],
      ...tables,
    },
    { rpc: { redeem_hunt_builder_invite: (args) => redeemStandIn(() => db)(args) } }
  );
  return db;
}

function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost:3000/api/v1/${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const use = (code: unknown, headers?: Record<string, string>) => redeem(req("POST", "hunt-builder/redeem", { code }, headers));
const inviteParams = (id = INVITE) => ({ params: Promise.resolve({ id }) });
const userParams = (userId: string) => ({ params: Promise.resolve({ userId }) });
const grantOf = (db: SupabaseDouble, id: string) => db.table("hunt_builder_grants").find((g) => g.user_id === id);
const EVIL = { origin: "https://evil.example" };

beforeEach(() => {
  h.limited = false;
  h.user = { id: ANN, role: "adult" };
  Object.values(h.log).forEach((fn) => fn.mockClear());
  seed();
});

describe("codes", () => {
  it("are 16 unambiguous letters in groups of four, and don't repeat", () => {
    const codes = Array.from({ length: 200 }, generateInviteCode);
    for (const code of codes) expect(code).toMatch(/^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/);
    expect(new Set(codes).size).toBe(200);
  });

  it("are read whatever the case, spaces and dashes", () => {
    for (const typed of [CODE, "abcdefghjklmnpqr", "  abcd efgh jklm npqr "]) {
      expect(normalizeInviteCode(typed)).toBe("ABCDEFGHJKLMNPQR");
    }
    for (const bad of ["", "ABCD", `${CODE}-ABCD`, "ABCD-EFGH-JKLM-NPQ0", "A".repeat(5000), null, 7, { a: 1 }]) {
      expect(normalizeInviteCode(bad)).toBeNull();
    }
  });

  it("are hashed with SHA-256, and a link carries them to the builder page", () => {
    expect(HASH).toBe(createHash("sha256").update("ABCDEFGHJKLMNPQR").digest("hex"));
    expect(invitePath(CODE)).toBe("/dashboard/hunts/new?invite=ABCD-EFGH-JKLM-NPQR");
  });
});

describe("POST /hunt-builder/redeem", () => {
  it("grants access and leaves the role alone", async () => {
    const db = seed();
    const res = await use(CODE);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ access: true, already: false });
    expect(grantOf(db, ANN)).toMatchObject({ source: "invite", revoked_at: null });
    expect(db.table("users").find((u) => u.id === ANN)!.role).toBe("adult");
  });

  it("succeeds again for the same person without using the code up", async () => {
    const db = seed({ hunt_builder_invites: [invite({ max_uses: 5 })] });
    await use(CODE);
    const again = await use(CODE);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ access: true, already: true });
    expect(db.table("hunt_builder_invites")[0].use_count).toBe(1);
  });

  it("gives one identical answer for unknown, malformed, expired, revoked and used-up codes", async () => {
    const answers: string[] = [];
    for (const [code, row] of [
      ["ZZZZ-ZZZZ-ZZZZ-ZZZZ", invite()],
      ["nonsense", invite()],
      [undefined, invite()],
      [CODE, invite({ expires_at: PAST })],
      [CODE, invite({ revoked_at: PAST })],
      [CODE, invite({ use_count: 1 })],
    ] as [unknown, Row][]) {
      const db = seed({ hunt_builder_invites: [row] });
      const res = await use(code);
      expect(res.status).toBe(400);
      answers.push(await res.text());
      expect(grantOf(db, ANN)).toBeUndefined();
    }
    expect(new Set(answers).size).toBe(1);
  });

  it("does not let a code undo a revocation", async () => {
    const db = seed({ hunt_builder_grants: [{ user_id: ANN, source: "invite", revoked_at: PAST }] });
    expect((await use(CODE)).status).toBe(400);
    expect(grantOf(db, ANN)!.revoked_at).toBe(PAST);
  });

  it("needs a sign-in, an eligible account and a trusted origin, and is rate limited", async () => {
    h.user = null;
    expect((await use(CODE)).status).toBe(401);
    for (const role of ["teen", "child"]) {
      h.user = { id: TEEN, role };
      expect((await use(CODE)).status).toBe(403);
      // The same answer for a bad code: it says nothing about the code.
      expect((await use("nonsense")).status).toBe(403);
    }
    h.user = { id: ANN, role: "adult" };
    expect((await use(CODE, EVIL)).status).toBe(403);
    h.limited = true;
    expect((await use(CODE)).status).toBe(429);
  });

  it("reports a database failure without details, and never logs the code", async () => {
    installDouble({}, { rpc: { redeem_hunt_builder_invite: () => { throw new Error("secret table detail"); } } });
    const res = await use(CODE);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
    seed();
    await use(CODE);
    const logged = JSON.stringify(Object.values(h.log).flatMap((fn) => fn.mock.calls));
    expect(logged).not.toContain("ABCD");
    expect(logged).not.toContain(HASH);
  });
});

describe("admin routes", () => {
  const calls: [string, (headers?: Record<string, string>) => Promise<Response>][] = [
    ["list invites", (o) => listInvites(req("GET", "admin/hunt-invites", undefined, o))],
    ["create an invite", (o) => createInvite(req("POST", "admin/hunt-invites", {}, o))],
    ["revoke an invite", (o) => revokeInvite(req("DELETE", `admin/hunt-invites/${INVITE}`, undefined, o), inviteParams())],
    ["list people", (o) => listPeople(req("GET", "admin/hunt-builders", undefined, o))],
    ["grant access", (o) => grantAccess(req("PUT", `admin/hunt-builders/${ANN}`, undefined, o), userParams(ANN))],
    ["revoke access", (o) => revokeAccess(req("DELETE", `admin/hunt-builders/${ANN}`, undefined, o), userParams(ANN))],
  ];

  it.each(calls)("%s: admins only", async (name, run) => {
    const db = seed();
    h.user = null;
    expect((await run()).status).toBe(401);
    for (const role of ["researcher", "teacher", "hunt_creator", "adult", "parent", "teen", "child"]) {
      h.user = { id: ANN, role };
      expect((await run()).status, role).toBe(403);
    }
    if (!name.startsWith("list")) {
      h.user = { id: ADMIN, role: "admin" };
      expect((await run(EVIL)).status).toBe(403);
    }
    expect(db.log.filter((entry) => entry.op !== "select")).toEqual([]);
  });
});

describe("invites", () => {
  beforeEach(() => {
    h.user = { id: ADMIN, role: "admin" };
  });

  it("shows a new code once and stores only its hash", async () => {
    const db = seed({ hunt_builder_invites: [] });
    const res = await createInvite(req("POST", "admin/hunt-invites", { label: "  Ms. Lee  ", max_uses: 3, expires_in_days: 7 }));
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const { code, path, invite: made } = await res.json();
    expect(path).toBe(invitePath(code));
    expect(made).toMatchObject({ label: "Ms. Lee", max_uses: 3, use_count: 0, status: "active" });

    const stored = db.table("hunt_builder_invites")[0];
    expect(stored.code_hash).toBe(hashInviteCode(normalizeInviteCode(code)!));
    expect(Date.parse(stored.expires_at as string)).toBeCloseTo(Date.now() + 7 * DAY, -4);
    // Not in any table (audit log included), nor in the list afterwards.
    const everything = JSON.stringify([...db.tables.values()]);
    expect(everything).not.toContain(code);
    expect(everything).not.toContain(code.replace(/-/g, ""));
    const list = await (await listInvites(req("GET", "admin/hunt-invites"))).text();
    expect(list).toContain("Ms. Lee");
    expect(list).not.toContain(code);
    expect(list).not.toContain("code_hash");
    expect(list).not.toContain(stored.code_hash);

    h.user = { id: ANN, role: "adult" };
    expect((await use(code)).status).toBe(200);
  });

  it("defaults to one use and 30 days, and refuses out-of-range values", async () => {
    const db = seed({ hunt_builder_invites: [] });
    expect((await createInvite(req("POST", "admin/hunt-invites"))).status).toBe(201);
    const stored = db.table("hunt_builder_invites")[0];
    expect(stored).toMatchObject({ max_uses: 1, label: null });
    expect(Date.parse(stored.expires_at as string)).toBeCloseTo(Date.now() + 30 * DAY, -4);
    for (const bad of [
      { max_uses: 0 }, { max_uses: 1.5 }, { max_uses: "3" }, { max_uses: 501 }, { max_uses: null },
      { expires_in_days: 0 }, { expires_in_days: 366 }, { expires_in_days: "x" },
      { label: "x".repeat(81) }, { label: 7 },
    ]) {
      expect((await createInvite(req("POST", "admin/hunt-invites", bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(db.table("hunt_builder_invites")).toHaveLength(1);
  });

  it("lists each invite's state", async () => {
    seed({
      hunt_builder_invites: [
        invite({ id: "a" }), invite({ id: "e", expires_at: PAST }), invite({ id: "u", use_count: 1 }),
        invite({ id: "r", revoked_at: PAST, use_count: 1 }),
      ],
    });
    const { invites } = await (await listInvites(req("GET", "admin/hunt-invites"))).json();
    expect(Object.fromEntries(invites.map((i: Row) => [i.id, i.status]))).toEqual({
      a: "active", e: "expired", u: "used_up", r: "revoked",
    });
  });

  it("revokes a code, keeps the access it already gave, and can be repeated", async () => {
    const db = seed({
      hunt_builder_invites: [invite({ max_uses: 5, use_count: 1 })],
      hunt_builder_grants: [{ user_id: BEN, source: "invite", invite_id: INVITE, revoked_at: null }],
    });
    expect((await revokeInvite(req("DELETE", "x"), inviteParams())).status).toBe(200);
    const first = db.table("hunt_builder_invites")[0].revoked_at;
    expect(first).toBeTruthy();
    expect((await revokeInvite(req("DELETE", "x"), inviteParams())).status).toBe(200);
    expect(db.table("hunt_builder_invites")[0].revoked_at).toBe(first);
    expect(grantOf(db, BEN)!.revoked_at).toBeNull();
    h.user = { id: ANN, role: "adult" };
    expect((await use(CODE)).status).toBe(400);

    h.user = { id: ADMIN, role: "admin" };
    for (const id of ["bbbbbbbb-0000-4000-8000-000000000009", "not-an-id"]) {
      expect((await revokeInvite(req("DELETE", "x"), inviteParams(id))).status).toBe(404);
    }
  });
});

describe("access", () => {
  beforeEach(() => {
    h.user = { id: ADMIN, role: "admin" };
  });
  const give = (id: string) => grantAccess(req("PUT", "x"), userParams(id));
  const turnOff = (id: string) => revokeAccess(req("DELETE", "x"), userParams(id));

  it("gives, revokes and restores access without touching the role", async () => {
    const db = seed();
    expect((await give(ANN)).status).toBe(200);
    expect(grantOf(db, ANN)).toMatchObject({ source: "admin", granted_by: ADMIN, revoked_at: null });

    expect((await turnOff(ANN)).status).toBe(200);
    expect(grantOf(db, ANN)).toMatchObject({ revoked_by: ADMIN });
    const revokedAt = grantOf(db, ANN)!.revoked_at;
    expect(revokedAt).toBeTruthy();
    expect((await turnOff(ANN)).status).toBe(200);
    expect(grantOf(db, ANN)!.revoked_at).toBe(revokedAt);

    expect((await give(ANN)).status).toBe(200);
    expect(grantOf(db, ANN)).toMatchObject({ revoked_at: null, revoked_by: null });
    expect(db.table("hunt_builder_grants")).toHaveLength(1);
    expect(db.table("users").find((u) => u.id === ANN)!.role).toBe("adult");
    expect(db.table("audit_log").map((a) => (a.new_values as Row).op)).toEqual([
      "hunt_builder_grant", "hunt_builder_revoke", "hunt_builder_restore",
    ]);
  });

  it("leaves an active grant as it was", async () => {
    const existing = { user_id: BEN, source: "existing_creator", granted_at: PAST, revoked_at: null };
    const db = seed({ hunt_builder_grants: [existing] });
    expect((await give(BEN)).status).toBe(200);
    expect(grantOf(db, BEN)).toEqual(existing);
  });

  it("refuses minors, staff, deleted and unknown accounts", async () => {
    const db = seed({ users: [person(TEEN, "teen"), person(RESEARCHER, "researcher"), person(ANN, "adult", { deleted_at: PAST })] });
    expect((await give(TEEN)).status).toBe(400);
    expect((await give(RESEARCHER)).status).toBe(400);
    expect((await give(ANN)).status).toBe(404);
    expect((await give("not-an-id")).status).toBe(404);
    expect((await turnOff(BEN)).status).toBe(404);
    expect(db.table("hunt_builder_grants")).toEqual([]);
  });

  it("lists everyone who has or had access", async () => {
    seed({
      hunt_builder_grants: [
        { user_id: BEN, source: "existing_creator", granted_at: PAST, revoked_at: null },
        { user_id: ANN, source: "invite", granted_at: FUTURE, revoked_at: PAST },
      ],
    });
    const body = await (await listPeople(req("GET", "admin/hunt-builders"))).json();
    expect(body.total).toBe(2);
    expect(body.people).toEqual([
      { id: ANN, display_name: "Name adult", email: "adult@example.test", role: "adult", status: "active", grant: { source: "invite", granted_at: FUTURE, revoked_at: PAST } },
      { id: BEN, display_name: "Name teacher", email: "teacher@example.test", role: "teacher", status: "active", grant: { source: "existing_creator", granted_at: PAST, revoked_at: null } },
    ]);
  });
});
