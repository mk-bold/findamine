import { describe, it, expect, vi } from "vitest";
import { canShowAdsForUser, AD_POLICY_CONFIG, HOUSE_ADS, getTextAdForDisplay, SPONSOR_INQUIRY_HREF } from "@/lib/ads/policy";
import { initGatedAdMobBanner } from "@/lib/ads/mobile-admob";
import { PLAN_CATALOG } from "@/lib/billing/plans";
import { GET as getAdsTxt } from "@/app/ads.txt/route";

describe("COPPA & Free/Paid Ad Policy", () => {
  it("never shows ads to signed-out visitors", () => {
    expect(
      canShowAdsForUser({
        userId: null,
        role: "adult",
        ageBand: "adult",
      })
    ).toBe(false);
  });

  it("enforces zero ads for registered children and under-13 users", () => {
    expect(
      canShowAdsForUser({
        userId: "u-child",
        role: "child",
        ageBand: "intermediate",
      })
    ).toBe(false);

    expect(
      canShowAdsForUser({
        userId: "u-primary",
        role: "adult",
        ageBand: "primary",
      })
    ).toBe(false);

    const now = new Date("2026-12-31T00:00:00Z").getTime();
    expect(
      canShowAdsForUser({
        userId: "u-dob-12",
        role: "teen",
        ageBand: "teen",
        dateOfBirth: "2014-06-15",
        now,
      })
    ).toBe(false);
  });

  it("allows quiet ads for free users age 13+ and adults", () => {
    const now = new Date("2026-12-31T00:00:00Z").getTime();
    expect(
      canShowAdsForUser({
        userId: "u-teen",
        role: "teen",
        ageBand: "teen",
        dateOfBirth: "2012-01-01",
        subscriptionPlanKey: "free",
        subscriptionStatus: "inactive",
        now,
      })
    ).toBe(true);

    expect(
      canShowAdsForUser({
        userId: "u-adult",
        role: "adult",
        ageBand: "adult",
        subscriptionPlanKey: "free",
        subscriptionStatus: "inactive",
        now,
      })
    ).toBe(true);
  });

  it("removes all ads for paid subscription or active event pass users", () => {
    expect(
      canShowAdsForUser({
        userId: "u-pro",
        role: "adult",
        ageBand: "adult",
        subscriptionPlanKey: "creator_pro_monthly",
        subscriptionStatus: "active",
      })
    ).toBe(false);

    expect(
      canShowAdsForUser({
        userId: "u-district",
        role: "teacher",
        ageBand: "adult",
        subscriptionPlanKey: "school_district_yearly",
        subscriptionStatus: "trialing",
      })
    ).toBe(false);

    expect(
      canShowAdsForUser({
        userId: "u-pass",
        role: "adult",
        ageBand: "adult",
        subscriptionPlanKey: "free",
        subscriptionStatus: "inactive",
        hasActiveEventPass: true,
      })
    ).toBe(false);
  });

  it("advertises Ad-free experience in every paid plan tier", () => {
    const paidTiers = PLAN_CATALOG.filter((p) => p.tier !== "free");
    expect(paidTiers.length).toBe(3);
    for (const plan of paidTiers) {
      expect(plan.features).toContain("Ad-free experience");
    }
  });

  it("strictly gates mobile AdMob initialization and enforces G rating", async () => {
    const initialize = vi.fn(async () => {});
    const showBanner = vi.fn(async () => {});

    const blocked = await initGatedAdMobBanner(false, { initialize, showBanner }, "ca-app-pub-test/1");
    expect(blocked).toBe(false);
    expect(initialize).not.toHaveBeenCalled();
    expect(showBanner).not.toHaveBeenCalled();

    const allowed = await initGatedAdMobBanner(true, { initialize, showBanner }, "ca-app-pub-test/1");
    expect(allowed).toBe(true);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(showBanner).toHaveBeenCalledWith(
      expect.objectContaining({
        maxAdContentRating: AD_POLICY_CONFIG.maxAdContentRating,
        npa: true,
      })
    );
  });

  it("serves /ads.txt with owner domain and contact", async () => {
    const res = await getAdsTxt();
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("OWNERDOMAIN=findamine.app");
    expect(body).toContain("CONTACT=support@findamine.app");
  });

  it("provides House Ads fallback (FacultaStudio, Skilled Graph, SEALED Research) and sponsor link", () => {
    const domains = HOUSE_ADS.map((a) => a.domain);
    expect(domains).toEqual(["facultastudio.com", "skilledgraph.com", "sealedresearch.org"]);
    expect(getTextAdForDisplay("user-1").domain).toMatch(/facultastudio\.com|skilledgraph\.com|sealedresearch\.org/);
    expect(SPONSOR_INQUIRY_HREF).toContain("mailto:sponsors@agenticlearning.one");
  });
});
