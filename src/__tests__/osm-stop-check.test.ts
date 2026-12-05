import { describe, it, expect, vi } from "vitest";
import {
  evaluateOsmElements,
  checkStopLocationOsm,
  buildOverpassQuery,
  type OsmElement,
} from "@/lib/safety/osm-stop-check";
import { assertOsmLocationSafe } from "@/app/api/v1/locations/hazard-validation";

const LAT = 40.2518;
const LNG = -111.6493;

const line = (tags: Record<string, string>, latOffset = 0): OsmElement => ({
  type: "way",
  id: 1,
  tags,
  geometry: [
    { lat: LAT + latOffset, lon: LNG - 0.0005 },
    { lat: LAT + latOffset, lon: LNG + 0.0005 },
  ],
});

const boxPolygon = (tags: Record<string, string>, latCenter: number, lngCenter: number, halfDeg = 0.0001): OsmElement => ({
  type: "way",
  id: 2,
  tags,
  geometry: [
    { lat: latCenter - halfDeg, lon: lngCenter - halfDeg },
    { lat: latCenter - halfDeg, lon: lngCenter + halfDeg },
    { lat: latCenter + halfDeg, lon: lngCenter + halfDeg },
    { lat: latCenter + halfDeg, lon: lngCenter - halfDeg },
    { lat: latCenter - halfDeg, lon: lngCenter - halfDeg },
  ],
});

describe("OSM stop safety check", () => {
  it("builds an Overpass query covering rail, highway, water, school, and homes", () => {
    const q = buildOverpassQuery(LAT, LNG);
    expect(q).toContain("railway");
    expect(q).toContain("highway");
    expect(q).toContain("waterway");
    expect(q).toContain("school");
    expect(q).toContain("building");
  });

  it("blocks pins on rail lines and highways", () => {
    const rail = evaluateOsmElements([line({ railway: "rail" }, 0.00005)], LAT, LNG);
    expect(rail.blocked).toBe(true);
    expect(rail.blocks[0].kind).toBe("rail_line");

    const hwy = evaluateOsmElements([line({ highway: "motorway" }, 0.00008)], LAT, LNG);
    expect(hwy.blocked).toBe(true);
    expect(hwy.blocks[0].kind).toBe("highway");
  });

  it("does not block pins further away from tracks or motorways", () => {
    // 0.0005 deg lat ~ 55 m
    const far = evaluateOsmElements([line({ railway: "rail" }, 0.0005)], LAT, LNG);
    expect(far.blocked).toBe(false);
    expect(far.blocks).toEqual([]);
  });

  it("warns and suggests near_water near water, school grounds, and homes within 40m", () => {
    const res = evaluateOsmElements(
      [
        line({ waterway: "river" }, 0.0002), // ~22m
        boxPolygon({ amenity: "school" }, LAT, LNG), // inside school polygon
        boxPolygon({ building: "house" }, LAT + 0.0003, LNG), // ~22m to edge
      ],
      LAT,
      LNG
    );
    expect(res.blocked).toBe(false);
    expect(res.warnings.map((w) => w.kind).sort()).toEqual(["near_homes", "near_water", "school_grounds"]);
    expect(res.warnings.find((w) => w.kind === "near_water")?.suggestedFlag).toBe("near_water");
  });

  it("fails open when Overpass returns HTTP error or throws", async () => {
    const errFetch = vi.fn(async () => new Response("busy", { status: 429 }));
    const res1 = await checkStopLocationOsm(LAT, LNG, { fetcher: errFetch as unknown as typeof fetch });
    expect(res1).toEqual({ status: "unavailable", blocked: false, blocks: [], warnings: [] });

    const throwFetch = vi.fn(async () => {
      throw new Error("timeout");
    });
    const res2 = await checkStopLocationOsm(LAT, LNG, { fetcher: throwFetch as unknown as typeof fetch });
    expect(res2).toEqual({ status: "unavailable", blocked: false, blocks: [], warnings: [] });
  });

  it("enforces block and safety-note requirement in assertOsmLocationSafe", async () => {
    const railFetch = vi.fn(async () =>
      Response.json({ elements: [line({ railway: "rail" }, 0.00002)] })
    );
    await expect(
      assertOsmLocationSafe(LAT, LNG, "Stay back", { fetcher: railFetch as unknown as typeof fetch })
    ).rejects.toThrow(/rail line/i);

    const waterFetch = vi.fn(async () =>
      Response.json({ elements: [line({ waterway: "stream" }, 0.00015)] })
    );
    await expect(
      assertOsmLocationSafe(LAT, LNG, null, { fetcher: waterFetch as unknown as typeof fetch })
    ).rejects.toThrow(/water/i);

    await expect(
      assertOsmLocationSafe(LAT, LNG, "Stay on the paved path.", { fetcher: waterFetch as unknown as typeof fetch })
    ).resolves.toBeUndefined();
  });
});
