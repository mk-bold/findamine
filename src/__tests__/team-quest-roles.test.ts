import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  TEAM_QUEST_ROLES,
  parseTeamQuestRole,
  readTeamQuestRoles,
  teamRoleCoverage,
  teamRolesEnabled,
  withUpdatedTeamQuestRole,
} from "@/lib/teams/quest-roles";

const { getAuthUser, isActiveMember, loadHunt, teamRow, updateTeam, memberRows } = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  isActiveMember: vi.fn(),
  loadHunt: vi.fn(),
  teamRow: vi.fn(),
  updateTeam: vi.fn(),
  memberRows: vi.fn(),
}));

vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: vi.fn() }));
vi.mock("@/lib/utils/api-auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/utils/api-auth")>("@/lib/utils/api-auth");
  return { ...actual, getAuthUser };
});
vi.mock("@/app/api/v1/teams/team-rules", () => ({
  canManageHunt: (user: { id: string; role: string }, hunt: { created_by: string | null }) =>
    hunt.created_by === user.id || ["admin", "researcher"].includes(user.role),
  isActiveMember,
  loadHunt,
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: vi.fn(async () => ({
    from: (table: string) => {
      if (table === "teams") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: teamRow }) }),
          update: (payload: unknown) => ({ eq: () => updateTeam(payload) }),
        };
      }
      if (table === "team_members") {
        return {
          select: () => ({ eq: () => ({ eq: memberRows }) }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  })),
}));

import { GET, POST } from "@/app/api/v1/teams/[id]/quest-role/route";

describe("team quest roles pure helpers", () => {
  it("validates canonical role ids and null", () => {
    expect(TEAM_QUEST_ROLES.map((r) => r.id)).toEqual(["navigator", "spotter", "solver", "chronicler"]);
    expect(parseTeamQuestRole("navigator")).toEqual({ ok: true, role: "navigator" });
    expect(parseTeamQuestRole(null)).toEqual({ ok: true, role: null });
    expect(parseTeamQuestRole("hacker").ok).toBe(false);
  });

  it("reads and updates metadata.quest_roles defensively without touching other metadata", () => {
    const meta = withUpdatedTeamQuestRole(
      { color: "blue", quest_roles: { u1: "navigator", u2: "bogus" } },
      "u3",
      "solver"
    );
    expect(meta.color).toBe("blue");
    expect(readTeamQuestRoles(meta)).toEqual({ u1: "navigator", u3: "solver" });
    expect(teamRoleCoverage(readTeamQuestRoles(meta), ["u1", "u3"])).toEqual({
      covered: ["navigator", "solver"],
      open: ["spotter", "chronicler"],
    });
  });

  it("is off unless FINDAMINE_TEAM_ROLES_ENABLED=1", () => {
    const prev = process.env.FINDAMINE_TEAM_ROLES_ENABLED;
    delete process.env.FINDAMINE_TEAM_ROLES_ENABLED;
    expect(teamRolesEnabled()).toBe(false);
    process.env.FINDAMINE_TEAM_ROLES_ENABLED = "1";
    expect(teamRolesEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_TEAM_ROLES_ENABLED;
    else process.env.FINDAMINE_TEAM_ROLES_ENABLED = prev;
  });
});

describe("GET/POST /api/v1/teams/[id]/quest-role", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("FINDAMINE_TEAM_ROLES_ENABLED", "1");
  });

  it("returns enabled: false on GET and 404 on POST when feature is off", async () => {
    vi.stubEnv("FINDAMINE_TEAM_ROLES_ENABLED", "");
    const getRes = await GET(new NextRequest("https://findamine.app/api/v1/teams/t1/quest-role"), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(await getRes.json()).toEqual({ enabled: false });

    const postRes = await POST(
      new NextRequest("https://findamine.app/api/v1/teams/t1/quest-role", {
        method: "POST",
        body: JSON.stringify({ quest_role: "spotter" }),
      }),
      { params: Promise.resolve({ id: "t1" }) }
    );
    expect(postRes.status).toBe(404);
  });

  it("lets an active teammate pick their own role, and blocks non-captains from assigning others", async () => {
    getAuthUser.mockResolvedValue({ id: "u1", role: "player" });
    teamRow.mockResolvedValue({ data: { id: "t1", hunt_id: "h1", metadata: {} }, error: null });
    loadHunt.mockResolvedValue({ id: "h1", created_by: "teacher1" });
    isActiveMember.mockImplementation(async (_sb: unknown, _tid: unknown, uid: string, role?: string) =>
      role === "captain" ? false : uid === "u1"
    );
    updateTeam.mockResolvedValue({ error: null });
    memberRows.mockResolvedValue({ data: [{ user_id: "u1" }, { user_id: "u2" }], error: null });

    const ownRes = await POST(
      new NextRequest("https://findamine.app/api/v1/teams/t1/quest-role", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quest_role: "spotter" }),
      }),
      { params: Promise.resolve({ id: "t1" }) }
    );
    expect(ownRes.status).toBe(200);
    expect(await ownRes.json()).toEqual({
      quest_roles: { u1: "spotter" },
      coverage: { covered: ["spotter"], open: ["navigator", "solver", "chronicler"] },
    });

    const otherRes = await POST(
      new NextRequest("https://findamine.app/api/v1/teams/t1/quest-role", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quest_role: "solver", target_user_id: "u2" }),
      }),
      { params: Promise.resolve({ id: "t1" }) }
    );
    expect(otherRes.status).toBe(403);
  });
});
