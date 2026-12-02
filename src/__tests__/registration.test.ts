import { describe, it, expect } from "vitest";
import {
  resolveSelfRegisterRole,
  UNDER_13_REFUSAL,
  ageInYears,
  normalizeEmail,
  isPlausibleEmail,
  escapeLikePattern,
  wasCreatedDuringRequest,
  asksFullName,
  resolveSignupFullName,
  normalizeFullName,
  FULL_NAME_MAX,
} from "@/lib/utils/registration";

const NOW = new Date("2026-09-14T12:00:00Z").getTime();

describe("resolveSelfRegisterRole", () => {
  const confirmed = { ageConfirmed: true };

  it("accepts an adult or teen who confirms their age, with no date of birth", () => {
    expect(resolveSelfRegisterRole("adult", confirmed, NOW)).toEqual({ ok: true, role: "adult" });
    expect(resolveSelfRegisterRole("teen", confirmed, NOW)).toEqual({ ok: true, role: "teen" });
  });

  it("requires an age confirmation (or a date of birth) for teen and adult", () => {
    expect(resolveSelfRegisterRole("adult", {}, NOW)).toMatchObject({ ok: false, status: 400 });
    expect(resolveSelfRegisterRole("teen", { ageConfirmed: false, dateOfBirth: "" }, NOW)).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(resolveSelfRegisterRole("adult", { ageConfirmed: "yes" }, NOW)).toMatchObject({ ok: false, status: 400 });
  });

  it("still honors an optional date of birth from older clients", () => {
    expect(resolveSelfRegisterRole("adult", { dateOfBirth: "2005-01-01" }, NOW)).toEqual({ ok: true, role: "adult" });
    const r = resolveSelfRegisterRole("adult", { dateOfBirth: "2010-01-01", ageConfirmed: true }, NOW);
    expect(r.ok === false && r.status).toBe(403);
    expect(resolveSelfRegisterRole("teen", { dateOfBirth: "2011-01-01" }, NOW)).toEqual({ ok: true, role: "teen" });
    expect(resolveSelfRegisterRole("teen", { dateOfBirth: "2016-01-01" }, NOW)).toMatchObject({ ok: false, status: 403 });
    expect(resolveSelfRegisterRole("teen", { dateOfBirth: "2000-01-01" }, NOW)).toEqual({ ok: true, role: "adult" });
  });

  it("requires 18 or older for parent, teacher and hunt creator", () => {
    for (const role of ["parent", "teacher", "hunt_creator"]) {
      expect(resolveSelfRegisterRole(role, {}, NOW)).toMatchObject({
        ok: false,
        status: 400,
        message: "Please confirm you are 18 or older",
      });
      expect(resolveSelfRegisterRole(role, confirmed, NOW)).toEqual({ ok: true, role });
      expect(resolveSelfRegisterRole(role, { dateOfBirth: "2000-01-01" }, NOW)).toEqual({ ok: true, role });
      expect(resolveSelfRegisterRole(role, { dateOfBirth: "2010-01-01", ageConfirmed: true }, NOW)).toMatchObject({
        ok: false,
        status: 403,
      });
    }
  });

  it("refuses anyone under 13 with the same neutral message, whatever role they pick", () => {
    for (const role of ["teen", "adult", "parent", "teacher", "hunt_creator"]) {
      expect(resolveSelfRegisterRole(role, { dateOfBirth: "2016-01-01", ageConfirmed: true }, NOW)).toEqual({
        ok: false,
        status: 403,
        message: UNDER_13_REFUSAL,
      });
    }
    expect(UNDER_13_REFUSAL).not.toMatch(/13|age|older/i);
  });

  it("falls back to parent for unknown roles, which still needs the 18+ confirmation", () => {
    expect(resolveSelfRegisterRole("admin", confirmed, NOW)).toEqual({ ok: true, role: "parent" });
    expect(resolveSelfRegisterRole(undefined, confirmed, NOW)).toEqual({ ok: true, role: "parent" });
    expect(resolveSelfRegisterRole("admin", {}, NOW)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("ageInYears", () => {
  it("floors to whole years", () => {
    expect(ageInYears("2008-09-15", NOW)).toBe(17);
    expect(ageInYears("2008-09-13", NOW)).toBe(18);
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases, and tolerates non-strings", () => {
    expect(normalizeEmail("  Ana.Lopez@BYU.edu ")).toBe("ana.lopez@byu.edu");
    expect(normalizeEmail(undefined)).toBe("");
    expect(normalizeEmail(42)).toBe("");
  });
});

describe("isPlausibleEmail", () => {
  it("accepts ordinary addresses and refuses obvious non-addresses", () => {
    expect(isPlausibleEmail("a@byu.edu")).toBe(true);
    expect(isPlausibleEmail("not-an-email")).toBe(false);
    expect(isPlausibleEmail("a b@byu.edu")).toBe(false);
    expect(isPlausibleEmail("a@byu")).toBe(false);
  });
});

describe("escapeLikePattern", () => {
  it("escapes wildcards so an address only matches itself", () => {
    expect(escapeLikePattern("first_last%x@byu.edu")).toBe("first\\_last\\%x@byu.edu");
    expect(escapeLikePattern("plain@byu.edu")).toBe("plain@byu.edu");
  });
});

describe("wasCreatedDuringRequest", () => {
  const STARTED = new Date("2026-10-05T12:00:00Z").getTime();

  it("is true only for a user created at or after the request began (allowing clock skew)", () => {
    expect(wasCreatedDuringRequest("2026-10-05T12:00:01Z", STARTED)).toBe(true);
    expect(wasCreatedDuringRequest("2026-10-05T11:59:45Z", STARTED)).toBe(true);
  });

  it("is false for an account that already existed, and for missing or bad timestamps", () => {
    expect(wasCreatedDuringRequest("2026-10-05T11:50:00Z", STARTED)).toBe(false);
    expect(wasCreatedDuringRequest("2026-09-01T00:00:00Z", STARTED)).toBe(false);
    expect(wasCreatedDuringRequest(undefined, STARTED)).toBe(false);
    expect(wasCreatedDuringRequest("not a date", STARTED)).toBe(false);
  });
});
describe("full name at sign-up", () => {
  it("is asked of every adult role and never of a teen or child", () => {
    for (const role of ["adult", "parent", "teacher", "hunt_creator"]) expect(asksFullName(role)).toBe(true);
    expect(asksFullName("teen")).toBe(false);
    expect(asksFullName("child")).toBe(false);
  });

  it("is required for adult roles, trimmed, with inner spacing collapsed", () => {
    expect(resolveSignupFullName("adult", "  Ana   Lima ")).toEqual({ ok: true, value: "Ana Lima" });
    expect(resolveSignupFullName("teacher", "Pat Doe")).toEqual({ ok: true, value: "Pat Doe" });
    for (const missing of [undefined, null, "", "   ", 42]) {
      expect(resolveSignupFullName("adult", missing)).toEqual({ ok: false, message: "Please enter your full name" });
    }
  });

  it("treats a name made only of invisible format characters as empty", () => {
    for (const invisible of ["​‌‍⁠﻿", " ​ ­‮ ", "⁡⁢⁣⁤"]) {
      expect(normalizeFullName(invisible)).toBe("");
      expect(resolveSignupFullName("adult", invisible)).toEqual({ ok: false, message: "Please enter your full name" });
    }
  });

  it("strips invisible characters from a real name before trimming and collapsing", () => {
    expect(normalizeFullName("﻿ Ana​ ​ Lima⁠ ")).toBe("Ana Lima");
    expect(resolveSignupFullName("adult", "​Ana Lima")).toEqual({ ok: true, value: "Ana Lima" });
    expect(normalizeFullName(undefined)).toBe("");
    expect(normalizeFullName(42)).toBe("");
  });

  it("caps the length", () => {
    expect(resolveSignupFullName("adult", "x".repeat(FULL_NAME_MAX)).ok).toBe(true);
    expect(resolveSignupFullName("adult", "x".repeat(FULL_NAME_MAX + 1)).ok).toBe(false);
  });

  it("drops anything a teen client sends", () => {
    expect(resolveSignupFullName("teen", "Tia Moss")).toEqual({ ok: true, value: null });
    expect(resolveSignupFullName("teen", undefined)).toEqual({ ok: true, value: null });
  });
});

describe("normalizeFullName keeps joiners that real names need", () => {
  it("keeps ZWNJ inside a Persian name, but a joiner-only name is empty", async () => {
    const { normalizeFullName } = await import("@/lib/utils/registration");
    const persian = "می‌رزا"; // mi‌rza with ZWNJ
    expect(normalizeFullName(persian)).toBe(persian);
    expect(normalizeFullName("‍‌ ​")).toBe("");
    expect(normalizeFullName("Ann​ Lee")).toBe("Ann Lee");
  });
});
