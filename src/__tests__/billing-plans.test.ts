import { describe, it, expect } from "vitest";
import {
  CREATOR_PRO_PLAYER_CAP,
  EVENT_PASS_PLAYER_CAP,
  FREE_PLAYER_CAP,
  PLAN_CATALOG,
  SCHOOL_DISTRICT_PLAYER_CAP,
  checkoutModeForPlan,
  getStripePriceId,
  isPaidPlanKey,
  maxPlayersForSubscription,
} from "@/lib/billing/plans";

describe("Findamine pricing & billing plans", () => {
  it("exposes all 4 tiers including free small hunts, creator pro, one-time event pass, and school district", () => {
    expect(PLAN_CATALOG.map((p) => p.tier)).toEqual([
      "free",
      "creator_pro",
      "event_pass",
      "school_district",
    ]);
    expect(FREE_PLAYER_CAP).toBe(15);
    expect(CREATOR_PRO_PLAYER_CAP).toBe(100);
    expect(EVENT_PASS_PLAYER_CAP).toBe(150);
    expect(SCHOOL_DISTRICT_PLAYER_CAP).toBe(500);
  });

  it("maps checkout mode correctly for one-time vs recurring plans", () => {
    expect(checkoutModeForPlan("event_pass")).toBe("payment");
    expect(checkoutModeForPlan("creator_pro_monthly")).toBe("subscription");
    expect(checkoutModeForPlan("creator_pro_yearly")).toBe("subscription");
    expect(checkoutModeForPlan("school_district_yearly")).toBe("subscription");
  });

  it("computes max players per hunt from active subscription or event pass", () => {
    expect(maxPlayersForSubscription("free", "inactive", false)).toBe(15);
    expect(maxPlayersForSubscription("creator_pro_monthly", "active", false)).toBe(100);
    expect(maxPlayersForSubscription("free", "inactive", true)).toBe(150);
    expect(maxPlayersForSubscription("school_district_yearly", "active", false)).toBe(500);
  });

  it("validates plan keys and resolves Stripe Price IDs", () => {
    expect(isPaidPlanKey("creator_pro_monthly")).toBe(true);
    expect(isPaidPlanKey("invalid")).toBe(false);
    expect(getStripePriceId("event_pass")).toMatch(/^price_/);
  });
});
