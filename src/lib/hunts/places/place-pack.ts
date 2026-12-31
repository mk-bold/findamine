import { z } from "zod";

/**
 * A place pack is a JSON file of checked facts and map pins for one area. A
 * hunt writer, human or AI, may only use what is in the pack.
 * How to fill one in: docs/PLACE_PACKS.md.
 *
 * This file imports nothing from the app, so scripts/check-place-pack.mjs can
 * load it with plain Node.
 */

/** Same list as HAZARD_FLAGS in lib/safety/hazards.ts; a test keeps them equal. */
export const PIN_HAZARD_FLAGS = [
  "near_traffic",
  "near_water",
  "steep_or_uneven",
  "unlit_at_night",
  "limited_hours",
  "permission_obtained",
] as const;

/** Two pins closer than this can both unlock from the same spot. */
export const MIN_PIN_SPACING_M = 25;

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "use lowercase words joined by hyphens");
const text = z.string().trim().min(1);
const link = z.string().url().startsWith("https://", "use an https link");
const links = z.array(link).min(1);
const day = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}, "use a real date, YYYY-MM-DD");

const crossCheckSchema = z.strictObject({
  source: text,
  url: link,
  /** `description`: the second source says where it is in words, so there is no distance to measure. */
  method: z.enum(["coordinates", "description"]),
  /** What was compared, e.g. "Main door" or "Middle of the building". */
  compared: text,
  /** Metres between the two sources. */
  disagreementM: z.number().min(0).nullable(),
  note: text.optional(),
});

const pinSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().int().min(15).max(100),
  /** `walked` only after a person has stood there with a phone. */
  status: z.enum(["mapped", "walked"]),
  walkedOn: day.optional(),
  standAt: text,
  source: z.strictObject({ name: text, ref: text, url: link }),
  crossChecks: z.array(crossCheckSchema).min(1),
});

const accessSchema = z.strictObject({
  setting: z.enum(["outdoors", "indoors", "both"]),
  /** Null when current public hours could not be confirmed. */
  hours: z.strictObject({ text, sources: links, checked: day }).nullable(),
  sensitivity: z.enum(["none", "quiet_study", "worship", "respectful"]),
  /** Things a hunt must not send players to do or enter here. */
  avoid: z.array(text),
  hazardFlags: z.array(z.enum(PIN_HAZARD_FLAGS)),
  notes: text,
});

const factSchema = z.strictObject({
  id: slug,
  /** In our own words, never copied. */
  text,
  sources: links,
  checked: day,
  /** high: a strong source says it plainly. medium: old, or sources differ on a detail. low: hearsay; don't grade on it. */
  confidence: z.enum(["high", "medium", "low"]),
  note: text.optional(),
});

const visibleThingSchema = z.strictObject({
  text,
  action: z.enum(["see", "count", "read", "hear"]),
  sources: links,
  checked: day,
  /** True until someone confirms it is still there. */
  needsWalk: z.boolean(),
  note: text.optional(),
});

const placeSchema = z.strictObject({
  id: slug,
  name: text,
  aliases: z.array(text),
  namedFor: z.strictObject({ who: text, sources: links }).nullable(),
  kind: z.enum(["building", "museum", "sculpture", "monument", "garden", "food"]),
  /** Places in one cluster are an easy walk apart. */
  cluster: slug,
  /** Set while something about the place is in doubt. Planned hunts leave it out until a person has checked and removed this. */
  hold: z.strictObject({ reason: text, since: day }).optional(),
  pin: pinSchema,
  access: accessSchema,
  facts: z.array(factSchema).min(1),
  /** The details worth building a stop on. Each rests on facts above. */
  oddDetails: z.array(z.strictObject({ text, basedOn: z.array(slug).min(1) })).min(1),
  visibleThings: z.array(visibleThingSchema),
});

export const placePackSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: slug,
  name: text,
  audience: text,
  updated: day,
  bounds: z.strictObject({ south: z.number(), west: z.number(), north: z.number(), east: z.number() }),
  attribution: z.array(z.strictObject({ source: text, text, license: text, url: link })).min(1),
  /** Gone, moved or closed things that older pages still describe. */
  doNotUse: z.array(z.strictObject({ name: text, reason: text, sources: links, checked: day })),
  places: z.array(placeSchema).min(1),
});

export type PlacePack = z.infer<typeof placePackSchema>;
export type Place = PlacePack["places"][number];

export interface PackReport {
  /** Null when the file does not have the right shape. */
  pack: PlacePack | null;
  errors: string[];
  warnings: string[];
}

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

const repeated = (ids: string[]) => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];

function pinErrors(place: Place, { bounds, attribution }: PlacePack): string[] {
  const { pin } = place;
  const inside = pin.lat >= bounds.south && pin.lat <= bounds.north && pin.lng >= bounds.west && pin.lng <= bounds.east;
  const credited = attribution.some((a) => a.license.startsWith("ODbL"));
  return [
    ...(inside ? [] : ["the pin is outside the pack's bounds"]),
    ...((pin.status === "walked") === (pin.walkedOn !== undefined) ? [] : ["give walkedOn for a walked pin, and only for a walked pin"]),
    ...(pin.source.name === "OpenStreetMap" && !credited ? ["the pin comes from OpenStreetMap, so attribution must list its ODbL license"] : []),
    ...pin.crossChecks.flatMap(({ source, method, disagreementM, note }) => [
      ...((method === "description") === (disagreementM === null) ? [] : [`cross-check "${source}": disagreementM must be a number, or null for a description`]),
      ...((disagreementM ?? 0) > pin.radiusM && !note ? [`cross-check "${source}" is off by more than the radius; explain why in a note`] : []),
    ]),
  ];
}

function contentErrors(place: Place): string[] {
  const factIds = place.facts.map((f) => f.id);
  return [
    ...repeated(factIds).map((id) => `fact id "${id}" is used twice`),
    ...place.oddDetails.flatMap((o) => o.basedOn.filter((id) => !factIds.includes(id)).map((id) => `an odd detail rests on "${id}", which is not a fact here`)),
    ...place.visibleThings
      .filter((v) => !v.needsWalk && new Set(v.sources).size < 2)
      .map((v) => `"${v.text}" needs two sources, or needsWalk: true`),
  ];
}

function futureDates(pack: PlacePack, today: string): string[] {
  const dates = [
    pack.updated,
    ...pack.doNotUse.map((d) => d.checked),
    ...pack.places.flatMap((p) => [
      p.pin.walkedOn ?? "",
      p.access.hours?.checked ?? "",
      p.hold?.since ?? "",
      ...p.facts.map((f) => f.checked),
      ...p.visibleThings.map((v) => v.checked),
    ]),
  ];
  return [...new Set(dates.filter((d) => d > today))].map((d) => `the date ${d} is in the future`);
}

function findWarnings({ places }: PlacePack): string[] {
  const tooClose = places.flatMap((a, i) =>
    places
      .slice(i + 1)
      .map((b) => ({ b, metres: distanceM(a.pin, b.pin) }))
      .filter(({ metres }) => metres < MIN_PIN_SPACING_M)
      .map(({ b, metres }) => `${a.id} and ${b.id} are ${Math.round(metres)} m apart: use only one per hunt`)
  );
  const farOff = places.flatMap((p) =>
    p.pin.crossChecks
      .filter((c) => (c.disagreementM ?? 0) > p.pin.radiusM)
      .map((c) => `${p.id}: "${c.source}" puts it ${c.disagreementM} m away. ${c.note ?? ""}`.trim())
  );
  return [...tooClose, ...farOff];
}

/** Checks parsed JSON. `today` (YYYY-MM-DD) is passed in, so the same input always gets the same report. */
export function checkPlacePack(input: unknown, today: string): PackReport {
  const parsed = placePackSchema.safeParse(input);
  if (!parsed.success) {
    return { pack: null, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "pack"}: ${i.message}`), warnings: [] };
  }
  const pack = parsed.data;
  const errors = [
    ...repeated(pack.places.map((p) => p.id)).map((id) => `place id "${id}" is used twice`),
    ...futureDates(pack, today),
    ...pack.places.flatMap((p) => [...pinErrors(p, pack), ...contentErrors(p)].map((e) => `${p.id}: ${e}`)),
  ];
  return { pack, errors, warnings: findWarnings(pack) };
}
