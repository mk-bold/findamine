import { describe, it, expect, vi } from "vitest";
import { fetchNwsWeatherAlerts } from "@/lib/safety/nws-weather";

describe("fetchNwsWeatherAlerts", () => {
  it("extracts deduplicated Extreme/Severe/Moderate alert event names (capped at 3)", async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          features: [
            { properties: { event: "Heat Advisory", severity: "Moderate", status: "Actual", messageType: "Alert" } },
            { properties: { event: "Severe Thunderstorm Warning", severity: "Severe", status: "Actual" } },
            { properties: { event: "Heat Advisory", severity: "Moderate", status: "Actual" } },
            { properties: { event: "Flash Flood Watch", severity: "Severe", status: "Actual" } },
            { properties: { event: "Red Flag Warning", severity: "Extreme", status: "Actual" } },
            { properties: { event: "Special Weather Statement", severity: "Minor", status: "Actual" } },
            { properties: { event: "Tornado Warning", severity: "Extreme", status: "Test" } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/geo+json" } }
      )
    ) as unknown as typeof fetch;

    const alerts = await fetchNwsWeatherAlerts(40.2338, -111.6585, { fetcher });
    expect(alerts).toEqual([
      "Heat Advisory",
      "Severe Thunderstorm Warning",
      "Flash Flood Watch",
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain("point=40.2338%2C-111.6585");
    expect((init as RequestInit).headers).toMatchObject({
      Accept: "application/geo+json",
      "User-Agent": expect.stringContaining("Findamine/"),
    });
  });

  it("fails open to [] when NWS returns non-200, invalid JSON, or rejects", async () => {
    const httpErr = (async () => new Response("Service Unavailable", { status: 503 })) as unknown as typeof fetch;
    expect(await fetchNwsWeatherAlerts(40.2, -111.6, { fetcher: httpErr })).toEqual([]);

    const badJson = (async () => new Response("not-json", { status: 200 })) as unknown as typeof fetch;
    expect(await fetchNwsWeatherAlerts(40.2, -111.6, { fetcher: badJson })).toEqual([]);

    const netErr = (async () => {
      throw new Error("network timeout");
    }) as unknown as typeof fetch;
    expect(await fetchNwsWeatherAlerts(40.2, -111.6, { fetcher: netErr })).toEqual([]);
  });

  it("returns [] on invalid coordinates and skips real network in test mode", async () => {
    expect(await fetchNwsWeatherAlerts(NaN, -111.6)).toEqual([]);
    expect(await fetchNwsWeatherAlerts(91, 0)).toEqual([]);
    expect(await fetchNwsWeatherAlerts(40.2, -111.6)).toEqual([]);
  });
});
