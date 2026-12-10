import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  leagueTierForPoints,
  leaguesEnabled,
  mayJoinLeague,
  readLeagueOptIn,
  withLeagueOptIn,
} from "@/lib/social/leagues";

const { getAuthUser, meLookup, updateMe } = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  meLookup: vi.fn(),
  updateMe: vi.fn(),
}));

vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: vi.fn() }));
vi.mock("@/lib/utils/api-auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/utils/api-auth")>("@/lib/utils/api-auth");
  return { ...actual, getAuthUser };
});
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: meLookup }) }),
      update: (payload: unknown) => ({ eq: () => updateMe(payload) }),
    }),
  })),
}));

import { GET, POST } from "@/app/api/v1/leagues/route";

describe("leagues pure helpers", () => {
  it("assigns deterministic tiers by points", () => {
    expect(leagueTierForPoints(0).id).toBe("trailhead");
    expect(leagueTierForPoints(250).id).toBe("ridge");
    expect(leagueTierForPoints(900).id).toBe("summit");
    expect(leagueTierForPoints(2000).id).toBe("skyline");
  });

  it("excludes child accounts and preserves existing user metadata on opt-in/out", () => {
    expect(mayJoinLeague("child")).toBe(false);
    expect(mayJoinLeague("teen")).toBe(true);
    expect(mayJoinLeague("adult")).toBe(true);

    const updated = withLeagueOptIn({ real_name: "Sam", study: "A" }, true, "2026-12-09T00:00:00Z");
    expect(updated).toEqual({
      real_name: "Sam",
      study: "A",
      league_opt_in: true,
      league_opted_at: "2026-12-09T00:00:00Z",
    });
    expect(readLeagueOptIn(updated)).toBe(true);
    expect(readLeagueOptIn(withLeagueOptIn(updated, false))).toBe(false);
  });

  it("is off unless FINDAMINE_LEAGUES_ENABLED=1", () => {
    const prev = process.env.FINDAMINE_LEAGUES_ENABLED;
    delete process.env.FINDAMINE_LEAGUES_ENABLED;
    expect(leaguesEnabled()).toBe(false);
    process.env.FINDAMINE_LEAGUES_ENABLED = "1";
    expect(leaguesEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_LEAGUES_ENABLED;
    else process.env.FINDAMINE_LEAGUES_ENABLED = prev;
  });
});

describe("GET/POST /api/v1/leagues", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("FINDAMINE_LEAGUES_ENABLED", "1");
  });

  it("returns enabled: false on GET and 404 on POST when flag is off", async () => {
    vi.stubEnv("FINDAMINE_LEAGUES_ENABLED", "");
    const getRes = await GET(new NextRequest("https://findamine.app/api/v1/leagues"));
    expect(await getRes.json()).toEqual({ enabled: false });

    const postRes = await POST(
      new NextRequest("https://findamine.app/api/v1/leagues", {
        method: "POST",
        body: JSON.stringify({ opted_in: true }),
      })
    );
    expect(postRes.status).toBe(404);
  });

  it("blocks child accounts from opting in", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "c1", role: "child" });
    const res = await POST(
      new NextRequest("https://findamine.app/api/v1/leagues", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ opted_in: true }),
      })
    );
    expect(res.status).toBe(403);
    expect(updateMe).not.toHaveBeenCalled();
  });

  it("saves opt-in preference for eligible users", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "u1", role: "adult" });
    meLookup.mockResolvedValueOnce({ data: { id: "u1", metadata: { real_name: "A" } }, error: null });
    updateMe.mockResolvedValueOnce({ error: null });

    const res = await POST(
      new NextRequest("https://findamine.app/api/v1/leagues", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ opted_in: true }),
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ opted_in: true });
    expect(updateMe).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ real_name: "A", league_opt_in: true }),
      })
    );
  });
});
