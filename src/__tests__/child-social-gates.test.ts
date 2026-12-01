import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type Row } from "@/__tests__/support/supabase-double";

/**
 * Social features are off for child accounts (COPPA). These tests cover the
 * gates added in the compliance audit: children get empty social lists, nobody
 * can send kudos or shoutouts to a child, team chat is closed to children,
 * children only join teams for a hunt their own class runs, and recruiting
 * links are off for children. All data is invented.
 */

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  getOrCreateReferralCode: vi.fn(),
  redeemReferral: vi.fn(),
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
vi.mock("@/lib/utils/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/rate-limit")>()),
  socialLimiter: { check: async () => {} },
}));
vi.mock("@/lib/moderation/blocks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/moderation/blocks")>()),
  assertNotBlocked: async () => {},
}));
vi.mock("@/lib/social/connections", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/social/connections")>()),
  areConnected: async () => true,
}));
vi.mock("@/lib/services/referral", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/referral")>()),
  getOrCreateReferralCode: h.getOrCreateReferralCode,
  redeemReferral: h.redeemReferral,
}));

import { GET as wallGet } from "@/app/api/v1/social/wall/route";
import { GET as kudosGet, POST as kudosPost } from "@/app/api/v1/social/kudos/route";
import { GET as shoutoutsGet, POST as shoutoutsPost } from "@/app/api/v1/social/shoutouts/route";
import { GET as friendsGet } from "@/app/api/v1/social/friends/route";
import { GET as referralsGet, POST as referralsPost } from "@/app/api/v1/social/referrals/route";
import { GET as chatGet, POST as chatPost } from "@/app/api/v1/teams/[id]/chat/route";
import { POST as joinTeam } from "@/app/api/v1/teams/[id]/join/route";
import { assertChildInHuntClass, type ServiceClient } from "@/app/api/v1/teams/team-rules";

const KID = "11111111-1111-4111-8111-111111111111";
const ADULT = "22222222-2222-4222-8222-222222222222";
const TEACHER = "teacher-1";
const HUNT = "hunt-1";
const TEAM = "team-1";

const embeds = { roster_entries: { "rosters!inner": { table: "rosters", localKey: "roster_id" } } };

function seed(extra: Record<string, Row[]> = {}) {
  return installDouble(
    {
      users: [
        { id: KID, role: "child", display_name: "Kid", avatar_url: null, profile_visibility: {} },
        { id: ADULT, role: "adult", display_name: "Grown", avatar_url: null, profile_visibility: {} },
      ],
      hunts: [
        { id: HUNT, title: "Park Quest", play_mode: "team_self_select", status: "published", review_status: "approved", created_by: TEACHER, max_team_size: 4, max_teams: null, deleted_at: null },
      ],
      teams: [{ id: TEAM, hunt_id: HUNT, name: "Owls", status: "forming", max_size: 4 }],
      team_members: [],
      rosters: [{ id: "roster-1", teacher_id: TEACHER, deleted_at: null }],
      roster_entries: [],
      kudos: [],
      shoutouts: [],
      ...extra,
    },
    { embeds }
  );
}

/** A roster row the double can filter on (it reads dotted keys literally). */
function rosterRow(studentId: string): Row {
  return { roster_id: "roster-1", student_id: studentId, "rosters.teacher_id": TEACHER, "rosters.deleted_at": null };
}

function req(method: string, path: string, body?: unknown): NextRequest {
  return new NextRequest(`https://findamine.test${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const teamParams = { params: Promise.resolve({ id: TEAM }) };

beforeEach(() => {
  seed();
  h.getOrCreateReferralCode.mockReset().mockResolvedValue("ABC123");
  h.redeemReferral.mockReset();
});

describe("child accounts see no social lists", () => {
  beforeEach(() => {
    h.user = { id: KID, role: "child" };
  });

  it("wall returns no posts", async () => {
    const res = await wallGet(req("GET", "/api/v1/social/wall?team_id=t-1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ posts: [] });
  });

  it("kudos returns no kudos", async () => {
    const res = await kudosGet(req("GET", "/api/v1/social/kudos"));
    expect(await res.json()).toEqual({ kudos: [] });
  });

  it("shoutouts returns no shoutouts", async () => {
    const res = await shoutoutsGet(req("GET", "/api/v1/social/shoutouts"));
    expect(await res.json()).toEqual({ shoutouts: [] });
  });

  it("friends returns no friends", async () => {
    const res = await friendsGet(req("GET", "/api/v1/social/friends"));
    expect(await res.json()).toEqual({ friends: [] });
  });
});

describe("nobody can send kudos or shoutouts to a child", () => {
  beforeEach(() => {
    h.user = { id: ADULT, role: "adult" };
  });

  it("refuses kudos to a child and stores nothing", async () => {
    const res = await kudosPost(req("POST", "/api/v1/social/kudos", { receiver_id: KID, message: "Nice find" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Kudos aren't available for this account.");
  });

  it("refuses a shoutout to a child", async () => {
    const res = await shoutoutsPost(req("POST", "/api/v1/social/shoutouts", { receiver_id: KID, message: "Great job" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Shoutouts aren't available for this account.");
  });
});

describe("team chat is closed to children", () => {
  beforeEach(() => {
    h.user = { id: KID, role: "child" };
  });

  it("refuses to read team chat", async () => {
    const res = await chatGet(req("GET", `/api/v1/teams/${TEAM}/chat`), teamParams);
    expect(res.status).toBe(403);
  });

  it("refuses to post in team chat", async () => {
    const res = await chatPost(req("POST", `/api/v1/teams/${TEAM}/chat`, { content: "hi" }), teamParams);
    expect(res.status).toBe(403);
  });
});

describe("children only join teams for their own class's hunt", () => {
  it("refuses a child who is not on the hunt creator's roster", async () => {
    h.user = { id: KID, role: "child" };
    const res = await joinTeam(req("POST", `/api/v1/teams/${TEAM}/join`), teamParams);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Teams for this hunt are only open to the class that runs it.");
  });

  it("lets a child on the creator's roster through the class check", async () => {
    const db = seed({ roster_entries: [rosterRow(KID)] });
    await expect(
      assertChildInHuntClass(db.client as unknown as ServiceClient, { id: KID, role: "child" }, { created_by: TEACHER })
    ).resolves.toBeUndefined();
  });

  it("does not apply the class check to adults", async () => {
    const db = seed();
    await expect(
      assertChildInHuntClass(db.client as unknown as ServiceClient, { id: ADULT, role: "adult" }, { created_by: TEACHER })
    ).resolves.toBeUndefined();
  });
});

describe("recruiting links are off for children", () => {
  beforeEach(() => {
    h.user = { id: KID, role: "child" };
  });

  it("issues no code and shows no crew", async () => {
    const res = await referralsGet(req("GET", "/api/v1/social/referrals"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.code).toBeNull();
    expect(body.minions).toEqual([]);
    expect(h.getOrCreateReferralCode).not.toHaveBeenCalled();
  });

  it("refuses to redeem a code", async () => {
    const res = await referralsPost(req("POST", "/api/v1/social/referrals", { code: "ABC123" }));
    expect(res.status).toBe(403);
    expect(h.redeemReferral).not.toHaveBeenCalled();
  });
});
