import { describe, expect, it } from "vitest";
import { bandForUser } from "@/lib/utils/age-band";
import { defaultLookFor } from "@/lib/themes/looks";

describe("automatic skin progression from recorded birth date", () => {
  const now = Date.UTC(2026, 11, 11); // 2026-12-11

  it("keeps a 12-year-old on Explorer even if stored band is primary/intermediate", () => {
    const band = bandForUser("intermediate", "child", "2014-05-01", now);
    expect(band).toBe("intermediate");
    expect(defaultLookFor(band)).toBe("kid");
  });

  it("advances a child to Pulse automatically once they reach 13", () => {
    const band = bandForUser("intermediate", "child", "2013-12-01", now);
    expect(band).toBe("teen");
    expect(defaultLookFor(band)).toBe("teen");
  });

  it("advances a teen to Field Guide automatically once they reach 18", () => {
    const band = bandForUser("teen", "teen", "2008-12-01", now);
    expect(band).toBe("adult");
    expect(defaultLookFor(band)).toBe("classic");
  });

  it("falls back to storedBand and role when date_of_birth is omitted", () => {
    expect(bandForUser("teen", "teen", null, now)).toBe("teen");
    expect(bandForUser(null, "child", null, now)).toBe("intermediate");
    expect(bandForUser(null, "adult", null, now)).toBe("adult");
  });
});
