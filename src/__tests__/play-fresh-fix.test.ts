import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const geo = vi.hoisted(() => ({
  getCurrentLocation: vi.fn(),
  locationSupported: vi.fn(() => true),
}));
vi.mock("@/lib/native/geolocation", () => geo);

import { FIX_GRACE_MS, FIX_TIMEOUT_MS, freshPosition } from "@/lib/play/fresh-fix";

describe("the fresh GPS fix behind \"I'm here\"", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    geo.getCurrentLocation.mockReset();
    geo.locationSupported.mockReturnValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the position when the phone answers", async () => {
    geo.getCurrentLocation.mockResolvedValue({ latitude: 40.25, longitude: -111.65, accuracy: 6 });
    await expect(freshPosition("granted")).resolves.toEqual({ lat: 40.25, lng: -111.65, accuracy: 6 });
    expect(geo.getCurrentLocation).toHaveBeenCalledWith({ enableHighAccuracy: true, maximumAge: 0, timeout: FIX_TIMEOUT_MS });
  });

  it("returns nothing when the phone reports an error", async () => {
    geo.getCurrentLocation.mockRejectedValue(new Error("Timeout expired"));
    await expect(freshPosition("granted")).resolves.toBeNull();
  });

  it("stops waiting when the phone never answers at all", async () => {
    geo.getCurrentLocation.mockReturnValue(new Promise(() => {}));
    let settled: unknown = "waiting";
    void freshPosition("granted").then((value) => {
      settled = value;
    });

    await vi.advanceTimersByTimeAsync(FIX_TIMEOUT_MS + FIX_GRACE_MS - 1);
    expect(settled).toBe("waiting");

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
  });

  it("does not ask the phone before the player has agreed to share location", async () => {
    await expect(freshPosition("pending")).resolves.toBeNull();
    expect(geo.getCurrentLocation).not.toHaveBeenCalled();
  });

  it("does not ask a device that has no GPS", async () => {
    geo.locationSupported.mockReturnValue(false);
    await expect(freshPosition("granted")).resolves.toBeNull();
    expect(geo.getCurrentLocation).not.toHaveBeenCalled();
  });
});
