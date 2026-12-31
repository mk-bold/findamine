/**
 * The referral points switch (FINDAMINE_REFERRAL_POINTS_ENABLED): with it off
 * nothing new is paid, forfeited or offered, while codes and crews keep working.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { installDouble, type SupabaseDouble } from "@/__tests__/support/supabase-double";

/** Initial state to swap in while rendering, by position among a page's useState calls. */
const h = vi.hoisted(() => ({ stateOverrides: new Map<number, unknown>(), stateCall: 0 }));

// There is no DOM in this suite, so effects never run: start pages in the state
// they would reach after loading.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const call = h.stateCall++;
      return actual.useState(h.stateOverrides.has(call) ? h.stateOverrides.get(call) : initial);
    },
  };
});
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => ({ id: "rec", role: "adult" }),
}));
vi.mock("@/lib/utils/run-after", () => ({ runAfter: (_label: string, work: () => unknown) => void work() }));

import { GET as referralsGet } from "@/app/api/v1/social/referrals/route";
import SocialPage from "@/app/(app)/dashboard/social/page";
import WithdrawControl from "@/components/study/withdraw-control";
import { ClientFlagsProvider } from "@/lib/features/client-flags";
import { awardReferralPoints, redeemReferral, referralPointsEnabled } from "@/lib/services/referral";
import { referralCopy } from "@/lib/utils/referral-rewards";

const FLAG = "FINDAMINE_REFERRAL_POINTS_ENABLED";
const EARNED = { user_id: "rec", amount: 65, source_type: "referral", created_at: "2026-12-01T00:00:00Z", description: "Earned earlier" };
const OLD_FORFEIT = { user_id: "rec", event_type: "referral_bonus_forfeited", payload: { amount: 15 } };

let db: SupabaseDouble;

beforeEach(() => {
  vi.stubEnv(FLAG, undefined);
  h.stateOverrides = new Map();
  // "rec" is an active study participant with a hidden score: the case that
  // forfeits and is shown the notice while points are on.
  db = installDouble({
    users: [
      { id: "rec", role: "adult", display_name: "Rec", profile_visibility: { total_score: "nobody" }, metadata: {} },
      { id: "min", role: "adult", display_name: "Min", profile_visibility: {}, metadata: {} },
    ],
    referral_codes: [{ user_id: "rec", code: "ABCD2345" }],
    minion_links: [],
    study_enrollments: [{ study_id: "s1", user_id: "rec", withdrawn_at: null }],
    consent_records: [{ user_id: "rec", consent_type: "research", granted: true, revoked_at: null }],
    points_ledger: [{ ...EARNED }],
    behavioral_events: [{ ...OLD_FORFEIT }],
  });
});
afterEach(() => vi.unstubAllEnvs());

const events = (type: string) => db.where("behavioral_events", (e) => e.event_type === type);
const showScore = () => {
  db.table("users").find((u) => u.id === "rec")!.profile_visibility = {};
};

describe("referralPointsEnabled", () => {
  it('is on only for exactly "1"', () => {
    expect(referralPointsEnabled()).toBe(false);
    for (const value of ["", "0", "true"]) {
      vi.stubEnv(FLAG, value);
      expect(referralPointsEnabled()).toBe(false);
    }
    vi.stubEnv(FLAG, "1");
    expect(referralPointsEnabled()).toBe(true);
  });
});

describe("awards", () => {
  it("off: joins the crew without a welcome bonus", async () => {
    expect(await redeemReferral("min", "ABCD2345")).toEqual({ ok: true, recruiterId: "rec" });
    expect(db.table("minion_links")).toHaveLength(1);
    expect(db.where("points_ledger", (r) => r.user_id === "min")).toHaveLength(0);
    expect(events("referral_redeemed")[0].payload).toMatchObject({ welcome_bonus: 0 });
  });

  it("off: pays no share or recruit bonus, records no forfeit, and leaves earned points alone", async () => {
    await redeemReferral("min", "ABCD2345");
    await awardReferralPoints("min", 100, "find-1", "hunt-1"); // hidden recruiter
    showScore();
    await awardReferralPoints("min", 100, "find-2", "hunt-1"); // visible recruiter

    expect(db.table("points_ledger")).toEqual([expect.objectContaining(EARNED)]);
    expect(events("referral_bonus_paid")).toHaveLength(0);
    expect(events("referral_bonus_forfeited")).toHaveLength(1); // only the old one
    expect(db.table("minion_links")[0].first_score_bonus_at ?? null).toBeNull();
  });

  it("on: pays the welcome bonus, recruit bonus and share", async () => {
    vi.stubEnv(FLAG, "1");
    showScore();
    await redeemReferral("min", "ABCD2345");
    await awardReferralPoints("min", 100, "find-1", "hunt-1");
    await awardReferralPoints("min", 100, "find-2", "hunt-1");
    expect(db.table("points_ledger").map((r) => r.amount)).toEqual([65, 25, 65, 15]);
    expect(events("referral_redeemed")[0].payload).toMatchObject({ welcome_bonus: 25 });
  });
});

describe("GET /api/v1/social/referrals", () => {
  const get = async () =>
    (await referralsGet(new NextRequest("https://findamine.test/api/v1/social/referrals"))).json();

  it("off: keeps the code and earned points, with no forfeit notice or exposure events", async () => {
    const body = await get();
    expect(body).toMatchObject({ code: "ABCD2345", referral_points: 65, forfeit_notice: "silent" });
    expect(body.recent_earnings).toHaveLength(1);
    expect(body).not.toHaveProperty("disclosure_eligible");
    expect(body).not.toHaveProperty("forfeited_points");
    expect(events("forfeit_notice_eligible")).toHaveLength(0);
    expect(events("forfeit_notice_viewed")).toHaveLength(0);
  });

  it("on: tells a hidden participant what they missed and logs the exposure", async () => {
    vi.stubEnv(FLAG, "1");
    expect(await get()).toMatchObject({
      code: "ABCD2345", referral_points: 65, forfeit_notice: "shown", disclosure_eligible: false, forfeited_points: 15,
    });
    expect(events("forfeit_notice_eligible")).toHaveLength(1);
    expect(events("forfeit_notice_viewed")).toHaveLength(1);
  });
});

describe("copy", () => {
  function render(el: ReactElement, referralPoints: boolean): string {
    h.stateCall = 0;
    const props = { flags: { journal: false, referralPoints } } as ComponentProps<typeof ClientFlagsProvider>;
    const page = createElement(ClientFlagsProvider, props, el);
    return renderToStaticMarkup(page).replace(/&#x27;/g, "'").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  }
  function socialPage(referralPoints: boolean, earned: number): string {
    h.stateOverrides = new Map<number, unknown>([
      [6, false], // loading
      [10, {
        code: "ABCD2345", minion_count: 0, referral_points: earned, minions: [], recent_earnings: [],
        recruiter: { created_at: "2026-12-01T00:00:00Z", user: null }, forfeit_notice: "silent",
      }], // referral
    ]);
    return render(createElement(SocialPage), referralPoints);
  }

  it("off: the social page keeps the code and offers no points", () => {
    const text = socialPage(false, 0);
    expect(text).toContain("ABCD2345");
    expect(text).toContain("Friends who join with it become part of your crew.");
    expect(text).toMatch(/Recruited by your recruiter ?\./);
    expect(text).not.toMatch(/points|bonus|reward|earn/i);
  });

  it("off: the social page still shows points already earned", () => {
    expect(socialPage(false, 65)).toContain("65 points earned");
  });

  it("on: the social page makes today's offer", () => {
    const text = socialPage(true, 0);
    expect(text).toContain(
      "Friends who join with it start with 25 bonus points and become part of your crew. You earn 50 points when they finish their first find, plus a share every time they score."
    );
    expect(text).toContain("score well to reward them.");
    expect(text).toContain("Recruit &amp; earn");
    expect(text).toContain("0 points earned");
  });

  it("the withdraw confirmation mentions crew points only while on", () => {
    h.stateOverrides = new Map([[0, true]]); // confirming
    expect(render(createElement(WithdrawControl), true)).toContain(
      "you leave your recruiter's, so crew points stop in both directions. You can keep playing"
    );
    expect(render(createElement(WithdrawControl), false)).toContain("you leave your recruiter's. You can keep playing");
  });

  it("offers points in every message while on, and in none while off", () => {
    for (const text of Object.values(referralCopy(true))) expect(text).toMatch(/points|reward|earn/i);
    for (const text of Object.values(referralCopy(false))) expect(text).not.toMatch(/points|bonus|reward|earn/i);
  });
});
