import { describe, it, expect } from "vitest";
import {
  UTAH_APP_STORE_ACT_EFFECTIVE_AT,
  UTAH_APP_STORE_ACT_EFFECTIVE_DATE,
  minorBindingMetadata,
  termsBindingForAccount,
} from "@/lib/legal/age-assurance";

/** Decision D21: Utah Code 13-76 is enforced from 2027-05-06. */
const EFFECTIVE = UTAH_APP_STORE_ACT_EFFECTIVE_AT.getTime();
const DAY = 86_400_000;
const before = EFFECTIVE - 1;
const onTheDay = EFFECTIVE;
const after = EFFECTIVE + 30 * DAY;

const verified = { age_category: "16_17", parental_consent: "verified" };
const notVerified = { age_category: "13_15", parental_consent: "not_verified" };

describe("the Utah app-store law date", () => {
  it("starts at midnight on 2027-05-06 in Utah", () => {
    expect(UTAH_APP_STORE_ACT_EFFECTIVE_DATE).toBe("2027-05-06");
    expect(UTAH_APP_STORE_ACT_EFFECTIVE_AT.toISOString()).toBe("2027-05-06T06:00:00.000Z");
  });
});

describe("termsBindingForAccount", () => {
  it("adults are bound before and after the date", () => {
    for (const role of ["adult", "parent", "teacher", "hunt_creator", "admin", "researcher"]) {
      expect(termsBindingForAccount(role, null, before)).toMatchObject({ binding: true, reason: "adult" });
      expect(termsBindingForAccount(role, null, after)).toMatchObject({ binding: true, reason: "adult" });
    }
  });

  it("teens are bound before the date with no signal at all", () => {
    expect(termsBindingForAccount("teen", null, before)).toEqual({
      binding: true,
      reason: "teen_before_app_store_law",
      treatedAs: "teen",
    });
  });

  it("from the first moment of the date, a teen without verified consent is not bound", () => {
    expect(termsBindingForAccount("teen", null, onTheDay)).toMatchObject({
      binding: false,
      reason: "teen_no_verified_parental_consent",
    });
    expect(termsBindingForAccount("teen", notVerified, after).binding).toBe(false);
    expect(
      termsBindingForAccount("teen", { age_category: "16_17", parental_consent: "unknown" }, after).binding
    ).toBe(false);
  });

  it("after the date, a teen with verified parental consent is bound", () => {
    expect(termsBindingForAccount("teen", verified, onTheDay)).toMatchObject({
      binding: true,
      reason: "teen_parental_consent_verified",
    });
    expect(termsBindingForAccount("teen", verified, new Date(after)).binding).toBe(true);
  });

  it("children are never bound: the adult's agreement covers them", () => {
    for (const now of [before, after]) {
      expect(termsBindingForAccount("child", null, now)).toMatchObject({
        binding: false,
        reason: "child_covered_by_adult_agreement",
      });
      expect(termsBindingForAccount("child", { age_category: "under_13", parental_consent: "verified" }, now).binding).toBe(false);
    }
  });

  it("a store signal that says the person is a minor wins over an adult role, never the other way", () => {
    expect(termsBindingForAccount("adult", notVerified, after)).toMatchObject({ binding: false, treatedAs: "teen" });
    expect(termsBindingForAccount("adult", notVerified, before)).toMatchObject({ binding: true, treatedAs: "teen" });
    expect(termsBindingForAccount("adult", { age_category: "under_13", parental_consent: "unknown" }, before)).toMatchObject({
      binding: false,
      treatedAs: "child",
    });
    // An "adult" signal does not make a teen account an adult.
    expect(termsBindingForAccount("teen", { age_category: "adult", parental_consent: "unknown" }, after)).toMatchObject({
      binding: false,
      treatedAs: "teen",
    });
  });
});

describe("minorBindingMetadata", () => {
  it("is stored for teens only", () => {
    expect(minorBindingMetadata(termsBindingForAccount("teen", null, after))).toEqual({
      minor_binding: false,
      minor_binding_reason: "teen_no_verified_parental_consent",
    });
    expect(minorBindingMetadata(termsBindingForAccount("adult", null, after))).toEqual({});
    expect(minorBindingMetadata(termsBindingForAccount("child", null, after))).toEqual({});
  });
});
