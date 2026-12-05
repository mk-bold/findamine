import { logger } from "@/lib/utils/logger";
import type { HazardFlag } from "@/lib/safety/hazards";

/**
 * Automatic OpenStreetMap check when placing or checking a stop pin.
 *
 * Uses the free Overpass API to flag pins on rail lines or highways (blocked)
 * and pins near water, on school grounds, or within 40 m of homes (requires a
 * safety note). Fails open (`status: "unavailable"`) when Overpass cannot be
 * reached or during automated tests without an injected fetcher.
 */

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const DEFAULT_TIMEOUT_MS = 4_500;
const EARTH_RADIUS_M = 6_371_000;

export const OSM_RAIL_MAX_M = 15;
export const OSM_HIGHWAY_MAX_M = 20;
export const OSM_WATER_MAX_M = 35;
export const OSM_SCHOOL_MAX_M = 25;
export const OSM_HOMES_MAX_M = 40;

export type OsmBlockKind = "rail_line" | "highway";
export type OsmWarningKind = "near_water" | "school_grounds" | "near_homes";

export interface OsmBlock {
  kind: OsmBlockKind;
  distanceM: number;
  message: string;
}

export interface OsmWarning {
  kind: OsmWarningKind;
  distanceM: number;
  message: string;
  suggestedFlag?: HazardFlag;
}

export interface OsmCheckResult {
  status: "ok" | "unavailable";
  blocked: boolean;
  blocks: OsmBlock[];
  warnings: OsmWarning[];
}

export interface OsmGeometryPoint {
  lat: number;
  lon: number;
}

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: OsmGeometryPoint[];
  members?: Array<{ geometry?: OsmGeometryPoint[] }>;
  tags?: Record<string, string>;
}

const RAIL_VALUES = new Set(["rail", "light_rail", "subway", "tram", "narrow_gauge", "monorail", "preserved"]);
const HIGHWAY_VALUES = new Set(["motorway", "motorway_link", "trunk", "trunk_link"]);
const WATERWAY_VALUES = new Set(["river", "canal", "stream", "drain", "ditch"]);
const WATER_LANDUSE = new Set(["reservoir", "basin"]);
const SCHOOL_AMENITIES = new Set(["school", "kindergarten"]);
const HOME_BUILDINGS = new Set([
  "house",
  "residential",
  "detached",
  "apartments",
  "terrace",
  "semidetached_house",
  "bungalow",
]);

export function buildOverpassQuery(lat: number, lng: number): string {
  const c = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return [
    "[out:json][timeout:4];",
    "(",
    `  way["railway"~"^(rail|light_rail|subway|tram|narrow_gauge|monorail|preserved)$"](around:${OSM_RAIL_MAX_M + 5},${c});`,
    `  way["highway"~"^(motorway|motorway_link|trunk|trunk_link)$"](around:${OSM_HIGHWAY_MAX_M + 5},${c});`,
    `  nwr["natural"="water"](around:${OSM_WATER_MAX_M},${c});`,
    `  way["waterway"~"^(river|canal|stream|drain|ditch)$"](around:${OSM_WATER_MAX_M},${c});`,
    `  nwr["landuse"~"^(reservoir|basin)$"](around:${OSM_WATER_MAX_M},${c});`,
    `  nwr["amenity"~"^(school|kindergarten)$"](around:${OSM_SCHOOL_MAX_M},${c});`,
    `  nwr["landuse"="education"](around:${OSM_SCHOOL_MAX_M},${c});`,
    `  nwr["building"~"^(house|residential|detached|apartments|terrace|semidetached_house|bungalow)$"](around:${OSM_HOMES_MAX_M},${c});`,
    ");",
    "out tags geom;",
  ].join("\n");
}

function toLocalMeters(lat: number, lng: number, refLat: number, refLng: number): { x: number; y: number } {
  const rad = Math.PI / 180;
  const x = (lng - refLng) * rad * Math.cos(refLat * rad) * EARTH_RADIUS_M;
  const y = (lat - refLat) * rad * EARTH_RADIUS_M;
  return { x, y };
}

function pointToSegmentMeters(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function isClosedRing(points: ReadonlyArray<OsmGeometryPoint>): boolean {
  if (points.length < 4) return false;
  const first = points[0];
  const last = points[points.length - 1];
  return Math.abs(first.lat - last.lat) < 1e-7 && Math.abs(first.lon - last.lon) < 1e-7;
}

function pointInRing(lat: number, lng: number, ring: ReadonlyArray<OsmGeometryPoint>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lon;
    const yi = ring[i].lat;
    const xj = ring[j].lon;
    const yj = ring[j].lat;
    const intersects = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function distanceToPoints(lat: number, lng: number, points: ReadonlyArray<OsmGeometryPoint>): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY;
  if (isClosedRing(points) && pointInRing(lat, lng, points)) return 0;
  if (points.length === 1) {
    const p = toLocalMeters(points[0].lat, points[0].lon, lat, lng);
    return Math.hypot(p.x, p.y);
  }
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length - 1; i++) {
    const a = toLocalMeters(points[i].lat, points[i].lon, lat, lng);
    const b = toLocalMeters(points[i + 1].lat, points[i + 1].lon, lat, lng);
    const d = pointToSegmentMeters(0, 0, a.x, a.y, b.x, b.y);
    if (d < min) min = d;
  }
  return min;
}

/** Closest distance in meters from `(lat, lng)` to an Overpass element. */
export function distanceToElementMeters(el: OsmElement, lat: number, lng: number): number {
  if (el.geometry && el.geometry.length > 0) {
    return distanceToPoints(lat, lng, el.geometry);
  }
  if (el.members && el.members.length > 0) {
    let min = Number.POSITIVE_INFINITY;
    for (const member of el.members) {
      if (member.geometry?.length) {
        const d = distanceToPoints(lat, lng, member.geometry);
        if (d < min) min = d;
      }
    }
    if (Number.isFinite(min)) return min;
  }
  const pt = el.lat != null && el.lon != null ? { lat: el.lat, lon: el.lon } : el.center;
  if (pt) {
    const m = toLocalMeters(pt.lat, pt.lon, lat, lng);
    return Math.hypot(m.x, m.y);
  }
  return Number.POSITIVE_INFINITY;
}

/** Classify Overpass elements around `(lat, lng)` into hard blocks and safety-note warnings. */
export function evaluateOsmElements(elements: ReadonlyArray<OsmElement>, lat: number, lng: number): OsmCheckResult {
  const bestBlocks = new Map<OsmBlockKind, OsmBlock>();
  const bestWarnings = new Map<OsmWarningKind, OsmWarning>();

  const recordBlock = (kind: OsmBlockKind, distanceM: number, message: string) => {
    const prev = bestBlocks.get(kind);
    if (!prev || distanceM < prev.distanceM) {
      bestBlocks.set(kind, { kind, distanceM: Math.round(distanceM), message });
    }
  };
  const recordWarning = (kind: OsmWarningKind, distanceM: number, message: string, suggestedFlag?: HazardFlag) => {
    const prev = bestWarnings.get(kind);
    if (!prev || distanceM < prev.distanceM) {
      bestWarnings.set(kind, { kind, distanceM: Math.round(distanceM), message, suggestedFlag });
    }
  };

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;
    const dist = distanceToElementMeters(el, lat, lng);
    if (!Number.isFinite(dist)) continue;

    if (tags.railway && RAIL_VALUES.has(tags.railway) && dist <= OSM_RAIL_MAX_M) {
      recordBlock(
        "rail_line",
        dist,
        "This pin is on or right next to a rail line. Move it back from the tracks."
      );
    }

    if (tags.highway && HIGHWAY_VALUES.has(tags.highway) && dist <= OSM_HIGHWAY_MAX_M) {
      recordBlock(
        "highway",
        dist,
        "This pin is on a highway or freeway ramp. Move it to a spot with sidewalk or park access."
      );
    }

    const isWater =
      tags.natural === "water" ||
      (tags.waterway && WATERWAY_VALUES.has(tags.waterway)) ||
      (tags.landuse && WATER_LANDUSE.has(tags.landuse));
    if (isWater && dist <= OSM_WATER_MAX_M) {
      recordWarning(
        "near_water",
        dist,
        "OpenStreetMap shows water nearby. Add a safety note so players know to stay back from the edge.",
        "near_water"
      );
    }

    const isSchool = (tags.amenity && SCHOOL_AMENITIES.has(tags.amenity)) || tags.landuse === "education";
    if (isSchool && dist <= OSM_SCHOOL_MAX_M) {
      recordWarning(
        "school_grounds",
        dist,
        "OpenStreetMap shows school grounds here. Only use a K-12 school for your own approved class hunt, and add a safety note."
      );
    }

    if (tags.building && HOME_BUILDINGS.has(tags.building) && dist <= OSM_HOMES_MAX_M) {
      recordWarning(
        "near_homes",
        dist,
        "OpenStreetMap shows homes within 40 meters. Confirm the spot is on public ground (not a private yard) and add a safety note."
      );
    }
  }

  const blocks = [...bestBlocks.values()];
  const warnings = [...bestWarnings.values()];
  return {
    status: "ok",
    blocked: blocks.length > 0,
    blocks,
    warnings,
  };
}

export interface OsmCheckOptions {
  fetcher?: typeof fetch | null;
  timeoutMs?: number;
}

const UNAVAILABLE_RESULT: OsmCheckResult = {
  status: "unavailable",
  blocked: false,
  blocks: [],
  warnings: [],
};

/**
 * Check `(lat, lng)` against OpenStreetMap Overpass. Never throws: returns
 * `status: "unavailable"` when Overpass fails, times out, or is skipped in tests.
 */
export async function checkStopLocationOsm(
  lat: number,
  lng: number,
  options: OsmCheckOptions = {}
): Promise<OsmCheckResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return UNAVAILABLE_RESULT;
  const fetcher = options.fetcher === undefined ? (process.env.NODE_ENV === "test" ? null : globalThis.fetch) : options.fetcher;
  if (!fetcher) return UNAVAILABLE_RESULT;

  const query = buildOverpassQuery(lat, lng);
  try {
    const res = await fetcher(OVERPASS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "FindamineSafetyCheck/1.0 (+https://findamine.app)",
      },
      body: new URLSearchParams({ data: query }).toString(),
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) {
      logger.warn("osm_check.http_error", { status: res.status });
      return UNAVAILABLE_RESULT;
    }
    const payload = (await res.json()) as { elements?: OsmElement[] };
    return evaluateOsmElements(Array.isArray(payload.elements) ? payload.elements : [], lat, lng);
  } catch (err) {
    logger.warn("osm_check.unavailable", { error: err instanceof Error ? err.message : String(err) });
    return UNAVAILABLE_RESULT;
  }
}
