/**
 * Sunrise, sunset and "is it dark" for a point on the map (decision D15).
 *
 * The NOAA solar position algorithm (the equations behind NOAA's Solar
 * Calculator, after Jean Meeus, "Astronomical Algorithms"), with the standard
 * sunrise and sunset zenith of 90.833 degrees: the sun's upper edge on the
 * horizon, allowing for refraction. Good to about a minute between the polar
 * circles, which is far finer than anything here needs.
 *
 * Pure and dependency free, so the start route (server) and the play screen
 * (device) compute the same thing. Nothing here sends a position anywhere.
 *
 * Polar day and night: on a day the sun never sets `sunTimes` returns
 * polar "day" and no times; on a day it never rises, polar "night".
 */

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Sunrise and sunset zenith: 90 degrees plus 34' refraction plus 16' semi-diameter. */
const SUNRISE_ZENITH_DEG = 90.833;

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface SunTimes {
  /** Null on a polar day or polar night. */
  sunrise: Date | null;
  sunset: Date | null;
  /** "day": the sun never sets that day. "night": it never rises. */
  polar: "day" | "night" | null;
}

interface SolarParams {
  /** Solar declination, radians. */
  decl: number;
  /** Equation of time, minutes. */
  eqTime: number;
}

/** Declination and equation of time at an instant (NOAA spreadsheet formulas). */
function solarParams(ms: number): SolarParams {
  const jd = ms / DAY_MS + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(rad(m)) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(rad(2 * m)) * (0.019993 - 0.000101 * t) +
    Math.sin(rad(3 * m)) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const meanObliq = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(rad(omega));
  const decl = Math.asin(Math.sin(rad(obliq)) * Math.sin(rad(appLong)));
  const y = Math.tan(rad(obliq / 2)) ** 2;
  const eqTime =
    4 *
    deg(
      y * Math.sin(2 * rad(l0)) -
        2 * e * Math.sin(rad(m)) +
        4 * e * y * Math.sin(rad(m)) * Math.cos(2 * rad(l0)) -
        0.5 * y * y * Math.sin(4 * rad(l0)) -
        1.25 * e * e * Math.sin(2 * rad(m))
    );
  return { decl, eqTime };
}

/**
 * The cosine argument of the sunrise hour angle. Above 1 the sun stays below
 * the horizon all day; below -1 it stays above.
 */
function hourAngleArg(lat: number, decl: number): number {
  return Math.cos(rad(SUNRISE_ZENITH_DEG)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
}

/** Validates a coordinate pair; latitudes at the poles are nudged so the trig stays finite. */
function point(lat: number, lng: number): { lat: number; lng: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.max(-89.9999, Math.min(89.9999, lat)), lng };
}

/**
 * The UTC midnight that starts the "local solar day" containing `ms` at
 * longitude `lng`: the calendar day of the instant shifted by the longitude
 * (15 degrees an hour). No time zone database is needed, and sunrise and
 * sunset of that day fall around the instant's own day and night.
 */
function solarDayStart(ms: number, lng: number): number {
  return Math.floor((ms + (lng / 15) * 3_600_000) / DAY_MS) * DAY_MS;
}

/**
 * One event (sunrise sign -1, sunset +1) for the solar day starting at
 * `dayStart`, refined twice with the sun's position at the estimate.
 */
function sunEvent(lat: number, lng: number, dayStart: number, sign: -1 | 1): number | null {
  // First estimate from local noon.
  let at = dayStart + (720 - 4 * lng) * MINUTE_MS;
  for (let pass = 0; pass < 3; pass += 1) {
    const { decl, eqTime } = solarParams(at);
    const arg = hourAngleArg(lat, decl);
    if (arg > 1 || arg < -1) return pass === 0 ? null : at;
    const ha = deg(Math.acos(arg));
    at = dayStart + (720 - 4 * (lng - sign * ha) - eqTime) * MINUTE_MS;
  }
  return at;
}

/** Sunrise and sunset of the local solar day containing `date` at the point. */
export function sunTimes(lat: number, lng: number, date: Date): SunTimes {
  const p = point(lat, lng);
  const ms = date.getTime();
  if (!p || !Number.isFinite(ms)) return { sunrise: null, sunset: null, polar: null };
  const dayStart = solarDayStart(ms, p.lng);
  const { decl } = solarParams(dayStart + (720 - 4 * p.lng) * MINUTE_MS);
  const arg = hourAngleArg(p.lat, decl);
  if (arg > 1) return { sunrise: null, sunset: null, polar: "night" };
  if (arg < -1) return { sunrise: null, sunset: null, polar: "day" };
  const rise = sunEvent(p.lat, p.lng, dayStart, -1);
  const set = sunEvent(p.lat, p.lng, dayStart, 1);
  return {
    sunrise: rise === null ? null : new Date(rise),
    sunset: set === null ? null : new Date(set),
    polar: null,
  };
}

/** The sun's zenith angle in degrees at an instant (0 overhead, 90 on the horizon). */
export function solarZenith(lat: number, lng: number, at: Date): number {
  const p = point(lat, lng);
  const ms = at.getTime();
  if (!p || !Number.isFinite(ms)) return Number.NaN;
  const { decl, eqTime } = solarParams(ms);
  const utcMinutes = (((ms % DAY_MS) + DAY_MS) % DAY_MS) / MINUTE_MS;
  const trueSolarMinutes = (((utcMinutes + eqTime + 4 * p.lng) % 1440) + 1440) % 1440;
  const hourAngle = trueSolarMinutes / 4 - 180;
  const cosZenith =
    Math.sin(rad(p.lat)) * Math.sin(decl) + Math.cos(rad(p.lat)) * Math.cos(decl) * Math.cos(rad(hourAngle));
  return deg(Math.acos(Math.max(-1, Math.min(1, cosZenith))));
}

/** True between sunset and sunrise (and all through a polar night). False for a bad point. */
export function isSunDown(lat: number, lng: number, at: Date): boolean {
  const zenith = solarZenith(lat, lng, at);
  return Number.isFinite(zenith) && zenith > SUNRISE_ZENITH_DEG;
}

/** Sunsets on the solar days from `fromDay` to `toDay` days away from `at`'s day. */
function sunsetsAround(lat: number, lng: number, at: Date, fromDay: number, toDay: number): Date[] {
  const out: Date[] = [];
  for (let k = fromDay; k <= toDay; k += 1) {
    const set = sunTimes(lat, lng, new Date(at.getTime() + k * DAY_MS)).sunset;
    if (set) out.push(set);
  }
  return out;
}

/** The first sunset after `from`, looking up to two days ahead; null in a polar day or night. */
export function nextSunset(lat: number, lng: number, from: Date): Date | null {
  const later = sunsetsAround(lat, lng, from, -1, 2).filter((d) => d.getTime() > from.getTime());
  if (later.length === 0) return null;
  return later.reduce((a, b) => (b.getTime() < a.getTime() ? b : a));
}

/** The last sunset at or before `at`, looking up to two days back; null in a polar day or night. */
export function lastSunset(lat: number, lng: number, at: Date): Date | null {
  const earlier = sunsetsAround(lat, lng, at, -2, 1).filter((d) => d.getTime() <= at.getTime());
  if (earlier.length === 0) return null;
  return earlier.reduce((a, b) => (b.getTime() > a.getTime() ? b : a));
}

/**
 * How dark a play window is:
 *   "now"            the sun is already down at `start`
 *   "before_finish"  it sets before `start + minutes`
 *   "none"           daylight the whole way
 */
export type Darkness = "none" | "now" | "before_finish";

export function darknessDuring(lat: number, lng: number, start: Date, minutes: number): Darkness {
  if (point(lat, lng) === null) return "none";
  if (isSunDown(lat, lng, start)) return "now";
  const set = nextSunset(lat, lng, start);
  if (!set) return "none";
  return set.getTime() <= start.getTime() + Math.max(0, minutes) * MINUTE_MS ? "before_finish" : "none";
}

/**
 * The in-play banner's rule: the sun is down now, and it went down after the
 * session began (a session started in the dark was told so at the briefing).
 */
export function sunsetPassedDuring(lat: number, lng: number, startedAt: Date, now: Date): boolean {
  if (!isSunDown(lat, lng, now)) return false;
  const set = lastSunset(lat, lng, now);
  return !!set && set.getTime() > startedAt.getTime();
}
