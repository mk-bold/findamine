import { describe, it, expect } from "vitest";
import {
  darknessDuring,
  isSunDown,
  lastSunset,
  nextSunset,
  solarZenith,
  sunTimes,
  sunsetPassedDuring,
} from "@/lib/play/daylight";

/**
 * Sunrise and sunset (lib/play/daylight.ts) against published values.
 *
 * Reference: timeanddate.com sun tables, read 2026-12-01:
 *   https://www.timeanddate.com/sun/usa/new-york?month=6&year=2026   Jun 21: 5:25 am, 8:30 pm EDT (UTC-4)
 *   https://www.timeanddate.com/sun/usa/new-york?month=12&year=2026  Dec 21: 7:16 am, 4:31 pm EST (UTC-5)
 *   https://www.timeanddate.com/sun/uk/london?month=3&year=2026      Mar 20: 6:03 am, 6:13 pm GMT
 *   https://www.timeanddate.com/sun/norway/tromso?month=12&year=2026 Dec 21: down all day (polar night)
 *   https://www.timeanddate.com/sun/norway/tromso?month=6&year=2026  Jun 21: up all day (midnight sun)
 * Those tables round to the minute, so the check allows 3 minutes.
 */

const NYC = { lat: 40.7128, lng: -74.006 };
const LONDON = { lat: 51.5074, lng: -0.1278 };
const TROMSO = { lat: 69.6492, lng: 18.9553 };
const MINUTE = 60_000;
const TOLERANCE = 3 * MINUTE;

function expectNear(actual: Date | null, expectedIso: string) {
  expect(actual).not.toBeNull();
  expect(Math.abs(actual!.getTime() - Date.parse(expectedIso))).toBeLessThanOrEqual(TOLERANCE);
}

describe("sunTimes against published values", () => {
  it("New York, June solstice", () => {
    const t = sunTimes(NYC.lat, NYC.lng, new Date("2026-06-21T16:00:00Z"));
    expect(t.polar).toBeNull();
    expectNear(t.sunrise, "2026-06-21T09:25:00Z");
    expectNear(t.sunset, "2026-06-22T00:30:00Z"); // 8:30 pm EDT is after midnight UTC
  });

  it("New York, December solstice", () => {
    const t = sunTimes(NYC.lat, NYC.lng, new Date("2026-12-21T17:00:00Z"));
    expectNear(t.sunrise, "2026-12-21T12:16:00Z");
    expectNear(t.sunset, "2026-12-21T21:31:00Z");
  });

  it("London, March equinox", () => {
    const t = sunTimes(LONDON.lat, LONDON.lng, new Date("2026-03-20T12:00:00Z"));
    expectNear(t.sunrise, "2026-03-20T06:03:00Z");
    expectNear(t.sunset, "2026-03-20T18:13:00Z");
  });

  it("gives the same day's times for any instant of that local day", () => {
    const morning = sunTimes(NYC.lat, NYC.lng, new Date("2026-12-21T12:30:00Z"));
    const evening = sunTimes(NYC.lat, NYC.lng, new Date("2026-12-21T23:30:00Z"));
    expect(evening.sunset?.getTime()).toBe(morning.sunset?.getTime());
  });

  it("polar night and polar day in Tromsø", () => {
    expect(sunTimes(TROMSO.lat, TROMSO.lng, new Date("2026-12-21T12:00:00Z"))).toEqual({
      sunrise: null,
      sunset: null,
      polar: "night",
    });
    expect(sunTimes(TROMSO.lat, TROMSO.lng, new Date("2026-06-21T12:00:00Z"))).toEqual({
      sunrise: null,
      sunset: null,
      polar: "day",
    });
  });

  it("returns nothing for a bad point", () => {
    expect(sunTimes(Number.NaN, 0, new Date())).toEqual({ sunrise: null, sunset: null, polar: null });
    expect(sunTimes(91, 0, new Date())).toEqual({ sunrise: null, sunset: null, polar: null });
    expect(Number.isNaN(solarZenith(0, 200, new Date()))).toBe(true);
  });
});

describe("isSunDown", () => {
  it("is false at midday and true at night in New York", () => {
    expect(isSunDown(NYC.lat, NYC.lng, new Date("2026-12-21T17:00:00Z"))).toBe(false);
    expect(isSunDown(NYC.lat, NYC.lng, new Date("2026-12-21T22:00:00Z"))).toBe(true);
    expect(isSunDown(NYC.lat, NYC.lng, new Date("2026-12-21T11:00:00Z"))).toBe(true);
  });

  it("flips within a few minutes of the published sunset", () => {
    expect(isSunDown(NYC.lat, NYC.lng, new Date("2026-12-21T21:27:00Z"))).toBe(false);
    expect(isSunDown(NYC.lat, NYC.lng, new Date("2026-12-21T21:35:00Z"))).toBe(true);
  });

  it("is down all through a polar night and up all through a polar day", () => {
    for (const hour of ["00", "06", "12", "18"]) {
      expect(isSunDown(TROMSO.lat, TROMSO.lng, new Date(`2026-12-21T${hour}:00:00Z`))).toBe(true);
      expect(isSunDown(TROMSO.lat, TROMSO.lng, new Date(`2026-06-21T${hour}:00:00Z`))).toBe(false);
    }
  });

  it("is never true for a bad point", () => {
    expect(isSunDown(Number.NaN, Number.NaN, new Date())).toBe(false);
  });
});

describe("nextSunset and lastSunset", () => {
  it("find the sunset on either side of an instant", () => {
    expectNear(nextSunset(NYC.lat, NYC.lng, new Date("2026-12-21T17:00:00Z")), "2026-12-21T21:31:00Z");
    expectNear(lastSunset(NYC.lat, NYC.lng, new Date("2026-12-21T23:00:00Z")), "2026-12-21T21:31:00Z");
    // After tonight's sunset the next one is tomorrow's.
    const next = nextSunset(NYC.lat, NYC.lng, new Date("2026-12-21T23:00:00Z"));
    expect(next!.getTime()).toBeGreaterThan(Date.parse("2026-12-22T21:00:00Z"));
  });

  it("are null in a polar day or night", () => {
    expect(nextSunset(TROMSO.lat, TROMSO.lng, new Date("2026-06-21T12:00:00Z"))).toBeNull();
    expect(lastSunset(TROMSO.lat, TROMSO.lng, new Date("2026-12-21T12:00:00Z"))).toBeNull();
  });
});

describe("darknessDuring (the briefing's dark line)", () => {
  it("is 'now' after sunset, 'before_finish' when it sets inside the window, else 'none'", () => {
    expect(darknessDuring(NYC.lat, NYC.lng, new Date("2026-12-21T22:00:00Z"), 60)).toBe("now");
    expect(darknessDuring(NYC.lat, NYC.lng, new Date("2026-12-21T21:00:00Z"), 60)).toBe("before_finish");
    expect(darknessDuring(NYC.lat, NYC.lng, new Date("2026-12-21T21:00:00Z"), 15)).toBe("none");
    expect(darknessDuring(NYC.lat, NYC.lng, new Date("2026-12-21T15:00:00Z"), 60)).toBe("none");
  });

  it("follows the polar day and night", () => {
    expect(darknessDuring(TROMSO.lat, TROMSO.lng, new Date("2026-12-21T12:00:00Z"), 60)).toBe("now");
    expect(darknessDuring(TROMSO.lat, TROMSO.lng, new Date("2026-06-21T23:00:00Z"), 600)).toBe("none");
  });

  it("says nothing for a bad point", () => {
    expect(darknessDuring(Number.NaN, 0, new Date(), 60)).toBe("none");
  });
});

describe("sunsetPassedDuring (the in-play banner)", () => {
  it("is true once the sun sets after the session began", () => {
    const began = new Date("2026-12-21T20:00:00Z");
    expect(sunsetPassedDuring(NYC.lat, NYC.lng, began, new Date("2026-12-21T21:00:00Z"))).toBe(false);
    expect(sunsetPassedDuring(NYC.lat, NYC.lng, began, new Date("2026-12-21T21:45:00Z"))).toBe(true);
  });

  it("is false for a session that began after dark: the briefing said so", () => {
    const began = new Date("2026-12-21T22:00:00Z");
    expect(sunsetPassedDuring(NYC.lat, NYC.lng, began, new Date("2026-12-21T23:00:00Z"))).toBe(false);
  });

  it("is false in a polar night, where there is no sunset to pass", () => {
    const began = new Date("2026-12-21T10:00:00Z");
    expect(sunsetPassedDuring(TROMSO.lat, TROMSO.lng, began, new Date("2026-12-21T14:00:00Z"))).toBe(false);
  });
});
