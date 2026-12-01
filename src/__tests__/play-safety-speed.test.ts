import { describe, it, expect } from "vitest";
import {
  DERIVED_SPEED_MAX_ACCURACY_M,
  SPEED_GUARD_COPY,
  SPEED_READING_STALE_MS,
  SPEED_WATCH_IDLE,
  VEHICLE_SPEED_MPS,
  VEHICLE_SUSTAIN_MS,
  derivedSpeed,
  isSafetyEventType,
  watchSpeed,
  type SpeedWatch,
  type TimedFix,
} from "@/lib/play/safety";

/** The "Moving too fast" rule (plan 8.6): above about 25 km/h for more than 10 seconds. */

const KMH = 1 / 3.6;
const FAST = 40 * KMH;
const WALK = 5 * KMH;

/** Feeds readings [msFromStart, speed] through the rule and returns each answer. */
function run(readings: Array<[number, number | null]>, start = 1_000_000): boolean[] {
  let state: SpeedWatch = SPEED_WATCH_IDLE;
  return readings.map(([t, speed]) => {
    const step = watchSpeed(state, speed, start + t);
    state = step.state;
    return step.vehicle;
  });
}

describe("watchSpeed", () => {
  it("draws the line at about 25 km/h", () => {
    expect(VEHICLE_SPEED_MPS * 3.6).toBeCloseTo(25);
    expect(VEHICLE_SUSTAIN_MS).toBe(10_000);
  });

  it("trips only after more than 10 seconds above the line", () => {
    const answers = run([[0, FAST], [5_000, FAST], [10_000, FAST], [11_000, FAST]]);
    expect(answers).toEqual([false, false, false, true]);
  });

  it("does not trip on a short burst, like a jog to a crosswalk or a GPS jump", () => {
    expect(run([[0, FAST], [4_000, FAST], [8_000, WALK], [12_000, FAST], [16_000, FAST]])).toEqual([
      false, false, false, false, false,
    ]);
  });

  it("a slow reading ends the run, so the clock starts over", () => {
    const answers = run([[0, FAST], [9_000, FAST], [10_000, WALK], [11_000, FAST], [20_000, FAST], [21_500, FAST]]);
    expect(answers).toEqual([false, false, false, false, false, true]);
  });

  it("exactly at the line is not fast", () => {
    expect(run([[0, VEHICLE_SPEED_MPS], [11_000, VEHICLE_SPEED_MPS]])).toEqual([false, false]);
  });

  it("a missing reading neither starts nor ends a run", () => {
    expect(run([[0, null], [11_000, null]])).toEqual([false, false]);
    // A gap in the middle of a drive: the run carries on.
    expect(run([[0, FAST], [4_000, null], [8_000, FAST], [12_000, FAST]])).toEqual([false, false, false, true]);
    // Once tripped, a reading-less fix keeps it tripped.
    expect(run([[0, FAST], [6_000, FAST], [11_000, FAST], [13_000, null]])).toEqual([false, false, true, true]);
  });

  it("forgets a run when no fast reading arrives for a while", () => {
    const gap = SPEED_READING_STALE_MS + 1;
    expect(run([[0, FAST], [gap, FAST], [gap + 5_000, FAST]])).toEqual([false, false, false]);
    expect(run([[0, FAST], [6_000, FAST], [11_000, FAST], [11_000 + gap, null]])).toEqual([false, false, true, false]);
  });

  it("ignores readings that are not numbers", () => {
    expect(run([[0, Number.NaN], [11_000, Number.POSITIVE_INFINITY]])).toEqual([false, false]);
  });
});

describe("derivedSpeed (for devices that report no speed)", () => {
  const fix = (metresNorth: number, at: number, accuracy: number | null = 10): TimedFix => ({
    lat: 40 + metresNorth / 111_195,
    lng: -111,
    accuracy,
    at,
  });

  it("measures metres per second between two fixes", () => {
    expect(derivedSpeed(fix(0, 0), fix(100, 10_000))).toBeCloseTo(10, 1);
  });

  it("needs fixes 5 to 30 seconds apart, so jitter can't fake a car", () => {
    expect(derivedSpeed(fix(0, 0), fix(100, 4_999))).toBeNull();
    expect(derivedSpeed(fix(0, 0), fix(100, 30_001))).toBeNull();
    expect(derivedSpeed(fix(0, 0), fix(100, 5_000))).not.toBeNull();
  });

  it("needs accurate fixes on both ends", () => {
    expect(derivedSpeed(fix(0, 0, DERIVED_SPEED_MAX_ACCURACY_M + 1), fix(100, 10_000))).toBeNull();
    expect(derivedSpeed(fix(0, 0), fix(100, 10_000, null))).toBeNull();
    expect(derivedSpeed(fix(0, 0, DERIVED_SPEED_MAX_ACCURACY_M), fix(100, 10_000))).not.toBeNull();
  });

  it("a car at 50 km/h measured this way trips the rule", () => {
    let state = SPEED_WATCH_IDLE;
    let vehicle = false;
    let prev = fix(0, 0);
    for (let t = 6_000; t <= 24_000; t += 6_000) {
      const next = fix((50 * KMH * t) / 1000, t);
      const step = watchSpeed(state, derivedSpeed(prev, next), t);
      state = step.state;
      vehicle = step.vehicle;
      prev = next;
    }
    expect(vehicle).toBe(true);
  });
});

describe("speed guard copy and events", () => {
  it("uses the plan's wording", () => {
    expect(SPEED_GUARD_COPY).toEqual({
      message: "Looks like you're in a vehicle. Don't play while driving.",
      passenger: "I'm a passenger",
      pause: "Pause",
    });
  });

  it("records only the two taps", () => {
    expect(isSafetyEventType("speed_passenger")).toBe(true);
    expect(isSafetyEventType("speed_pause")).toBe(true);
    expect(isSafetyEventType("speed")).toBe(false);
    expect(isSafetyEventType(undefined)).toBe(false);
  });
});
